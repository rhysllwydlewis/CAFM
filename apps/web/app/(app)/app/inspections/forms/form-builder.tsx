'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import { type InspectionItem, type InspectionSection } from '@fmstead/shared';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import styles from '../inspections.module.css';

// The kinds this form offers. The other kinds the API accepts come with the three-pane builder.
const KIND_LABELS = { pass_fail: 'Pass or fail', yes_no: 'Yes or no', number: 'A number', text: 'A note' } as const;
const KINDS = Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[];

type Template = {
  id: string;
  name: string;
  description: string | null;
  discipline: string | null;
  scoring: 'none' | 'pass_fail' | 'score';
  passMarkPercent: number;
  sections: InspectionSection[];
  version: number;
  inspectionCount: number;
};

const blankItem = (): InspectionItem => ({
  key: '',
  label: '',
  kind: 'pass_fail',
  required: true,
  weight: 1,
  allowNa: true,
  evidenceOnFail: false,
});

/** A question's key is made from its wording once, and then never changes, so answers keep pointing at it. */
function keyFor(label: string, taken: Set<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30) || 'question';
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** Designing an inspection form: sections of questions, and how the result is marked. */
export function FormBuilder({ template }: { template?: Template }) {
  const router = useRouter();
  const [sections, setSections] = useState<InspectionSection[]>(
    template?.sections ?? [{ title: 'General', items: [blankItem()] }],
  );
  const [scoring, setScoring] = useState(template?.scoring ?? 'pass_fail');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const editItem = (s: number, i: number, change: Partial<InspectionItem>) =>
    setSections((all) =>
      all.map((section, a) =>
        a !== s
          ? section
          : { ...section, items: section.items.map((item, b) => (b === i ? { ...item, ...change } : item)) },
      ),
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const taken = new Set(sections.flatMap((section) => section.items.map((item) => item.key).filter(Boolean)));
    const named = sections.map((section) => ({
      ...section,
      items: section.items.map((item) => {
        if (item.key) return item;
        const key = keyFor(item.label, taken);
        taken.add(key);
        return { ...item, key };
      }),
    }));
    const payload = {
      name: text('name'),
      ...(text('description') ? { description: text('description') } : {}),
      ...(text('discipline') ? { discipline: text('discipline') } : {}),
      scoring,
      passMarkPercent: Number(text('passMark') || 80),
      sections: named,
      ...(template ? { version: template.version } : {}),
    };
    setBusy(true);
    setError('');
    try {
      await helpdeskWrite(
        template ? `/inspections/templates/${template.id}` : '/inspections/templates',
        payload,
        template ? 'PUT' : 'POST',
      );
      router.push('/app/inspections/forms');
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save the form. Try again.');
      setBusy(false);
    }
  }

  async function retire() {
    if (!template) return;
    if (!window.confirm('Retire this form? It will no longer be offered for new inspections.')) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/inspections/templates/${template.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not retire the form. Try again.');
      router.push('/app/inspections/forms');
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not retire the form.');
      setBusy(false);
    }
  }

  return (
    <form className="stack g4" onSubmit={submit} aria-label={template ? 'Edit inspection form' : 'New inspection form'}>
      <div className="card card-b stack g3">
        <Field label="Name" htmlFor="form-name">
          <TextInput id="form-name" name="name" required maxLength={120} defaultValue={template?.name} />
        </Field>
        <Field label="Description" htmlFor="form-description">
          <TextInput
            id="form-description"
            name="description"
            maxLength={500}
            defaultValue={template?.description ?? ''}
          />
        </Field>
        <div className={styles.filters}>
          <Field label="Discipline" htmlFor="form-discipline">
            <TextInput
              id="form-discipline"
              name="discipline"
              maxLength={60}
              defaultValue={template?.discipline ?? ''}
            />
          </Field>
          <Field label="How it is marked" htmlFor="form-scoring">
            <select
              id="form-scoring"
              className={styles.control}
              value={scoring}
              onChange={(event) => setScoring(event.target.value as typeof scoring)}
            >
              <option value="none">Not marked</option>
              <option value="pass_fail">Fails if any question fails</option>
              <option value="score">Scored against a pass mark</option>
            </select>
          </Field>
          {scoring === 'score' && (
            <Field label="Pass mark (%)" htmlFor="form-pass-mark">
              <TextInput
                id="form-pass-mark"
                name="passMark"
                inputMode="numeric"
                defaultValue={String(template?.passMarkPercent ?? 80)}
              />
            </Field>
          )}
        </div>
      </div>

      {sections.map((section, s) => (
        <fieldset key={s} className={'card ' + styles.section}>
          <legend className="label">Section {s + 1}</legend>
          <Field label="Section title" htmlFor={`section-${s}`}>
            <TextInput
              id={`section-${s}`}
              value={section.title}
              maxLength={120}
              onChange={(event) =>
                setSections((all) => all.map((one, a) => (a === s ? { ...one, title: event.target.value } : one)))
              }
            />
          </Field>
          {section.items.map((item, i) => (
            <div key={i} className={styles.question + ' stack g2'}>
              <Field label={`Question ${i + 1} in section ${s + 1}`} htmlFor={`q-${s}-${i}`}>
                <TextInput
                  id={`q-${s}-${i}`}
                  value={item.label}
                  maxLength={300}
                  onChange={(event) => editItem(s, i, { label: event.target.value })}
                />
              </Field>
              <div className={styles.answers}>
                <select
                  aria-label={`Answer type for question ${i + 1} in section ${s + 1}`}
                  className={styles.control}
                  value={item.kind}
                  onChange={(event) => editItem(s, i, { kind: event.target.value as InspectionItem['kind'] })}
                >
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
                <label className="row g2">
                  <input
                    type="checkbox"
                    checked={item.required}
                    onChange={(e) => editItem(s, i, { required: e.target.checked })}
                  />{' '}
                  Required
                </label>
                {(item.kind === 'pass_fail' || item.kind === 'yes_no') && (
                  <>
                    <label className="row g2">
                      <input
                        type="checkbox"
                        checked={item.allowNa}
                        onChange={(e) => editItem(s, i, { allowNa: e.target.checked })}
                      />{' '}
                      Allow not applicable
                    </label>
                    <label className="row g2">
                      <input
                        type="checkbox"
                        checked={item.evidenceOnFail}
                        onChange={(e) => editItem(s, i, { evidenceOnFail: e.target.checked })}
                      />{' '}
                      Note needed on a fail
                    </label>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={section.items.length === 1}
                  onClick={() =>
                    setSections((all) =>
                      all.map((one, a) => (a === s ? { ...one, items: one.items.filter((_, b) => b !== i) } : one)),
                    )
                  }
                >
                  Remove question
                </Button>
              </div>
            </div>
          ))}
          <div className="row wrap g2">
            <Button
              size="sm"
              onClick={() =>
                setSections((all) =>
                  all.map((one, a) => (a === s ? { ...one, items: [...one.items, blankItem()] } : one)),
                )
              }
            >
              Add a question
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={sections.length === 1}
              onClick={() => setSections((all) => all.filter((_, a) => a !== s))}
            >
              Remove section
            </Button>
          </div>
        </fieldset>
      ))}
      <div>
        <Button onClick={() => setSections((all) => [...all, { title: '', items: [blankItem()] }])}>
          Add a section
        </Button>
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="row wrap g2">
        <Button type="submit" variant="primary" disabled={busy}>
          Save form
        </Button>
        {template && (
          <Button variant="ghost" disabled={busy} onClick={retire}>
            Retire form
          </Button>
        )}
      </div>
    </form>
  );
}
