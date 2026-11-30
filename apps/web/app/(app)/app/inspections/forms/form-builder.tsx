'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import {
  INSPECTION_ITEM_KIND_LABELS,
  type InspectionItem,
  type InspectionItemKind,
  type InspectionSection,
} from '@fmstead/shared';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import type { InspectionTemplateRecord } from '@/lib/inspections';
import styles from '../inspections.module.css';
import { FormPreview } from './form-preview';
import { blankItem, itemSummary, newKey, tidyShowIfs } from './form-model';
import { QuestionSettings } from './question-settings';

/** The kinds in the palette, in the order of the mockup. */
const PALETTE: InspectionItemKind[] = [
  'pass_fail',
  'yes_no',
  'choice',
  'number',
  'temperature',
  'text',
  'photo',
  'signature',
  'asset_scan',
  'date',
];

type Selection = { s: number; i: number };

/** Designing an inspection form: the question types, the form itself, and the settings of the chosen question. */
export function FormBuilder({ template }: { template?: InspectionTemplateRecord }) {
  const router = useRouter();
  // What is edited is the saved draft when there is one, otherwise the published form.
  const start = template?.draft ?? template;
  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [discipline, setDiscipline] = useState(start?.discipline ?? '');
  const [scoring, setScoring] = useState(start?.scoring ?? 'pass_fail');
  const [passMark, setPassMark] = useState(String(start?.passMarkPercent ?? 80));
  const [sections, setSections] = useState<InspectionSection[]>(
    start?.sections ?? [{ title: 'General', items: [blankItem('pass_fail', 'question')] }],
  );
  const [selected, setSelected] = useState<Selection | null>({ s: 0, i: 0 });
  const [hasDraft, setHasDraft] = useState(!!template?.draft);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Closing or reloading the page with edits that were not saved asks first, so an hour of work isn't lost to a slip.
  const snapshot = () => JSON.stringify({ name, description, discipline, scoring, passMark, sections });
  const saved = useRef(snapshot());
  const dirty = snapshot() !== saved.current;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const allItems = sections.flatMap((section) => section.items);
  const labelOf = (key: string) => allItems.find((item) => item.key === key)?.label || 'Untitled question';
  const taken = () => new Set(allItems.map((item) => item.key));
  const current = selected ? sections[selected.s]?.items[selected.i] : undefined;
  const earlier = selected
    ? sections.flatMap((section, s) =>
        section.items.filter((_, i) => s < selected.s || (s === selected.s && i < selected.i)),
      )
    : [];

  const replaceItem = (s: number, i: number, item: InspectionItem) =>
    setSections((all) =>
      all.map((section, a) =>
        a === s ? { ...section, items: section.items.map((one, b) => (b === i ? item : one)) } : section,
      ),
    );

  /** Adds a question after the chosen one (or at the end of the chosen section, or of the form). */
  function addQuestion(kind: InspectionItemKind, into?: number) {
    const s = into ?? selected?.s ?? sections.length - 1;
    const after = into === undefined && selected?.s === s ? selected.i + 1 : (sections[s]?.items.length ?? 0);
    const item = blankItem(kind, newKey(taken()));
    setSections((all) =>
      all.map((section, a) =>
        a === s
          ? { ...section, items: [...section.items.slice(0, after), item, ...section.items.slice(after)] }
          : section,
      ),
    );
    setSelected({ s, i: after });
  }

  function addSection() {
    setSections((all) => [...all, { title: '', items: [blankItem('pass_fail', newKey(taken()))] }]);
    setSelected({ s: sections.length, i: 0 });
  }

  function move(s: number, i: number, by: -1 | 1) {
    setSections((all) =>
      tidyShowIfs(
        all.map((section, a) => {
          if (a !== s) return section;
          const items = [...section.items];
          [items[i], items[i + by]] = [items[i + by]!, items[i]!];
          return { ...section, items };
        }),
      ),
    );
    setSelected({ s, i: i + by });
  }

  function removeItem(s: number, i: number) {
    setSections((all) =>
      tidyShowIfs(
        all.map((section, a) => (a === s ? { ...section, items: section.items.filter((_, b) => b !== i) } : section)),
      ),
    );
    setSelected({ s, i: Math.max(0, i - 1) });
  }

  function removeSection(s: number) {
    setSections((all) => tidyShowIfs(all.filter((_, a) => a !== s)));
    setSelected({ s: Math.max(0, s - 1), i: 0 });
  }

  /** The form as the API takes it, or why it cannot be saved yet. */
  function form(): { body: Record<string, unknown> } | { problem: string } {
    if (!name.trim()) return { problem: 'Give the form a name.' };
    for (const [s, section] of sections.entries()) {
      if (!section.title.trim()) return { problem: `Give section ${s + 1} a title.` };
      for (const [i, item] of section.items.entries()) {
        if (!item.label.trim()) {
          setSelected({ s, i });
          return { problem: `Give question ${i + 1} in section ${s + 1} some wording.` };
        }
      }
    }
    return {
      body: {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(discipline.trim() ? { discipline: discipline.trim() } : {}),
        scoring,
        passMarkPercent: Number(passMark) || 80,
        sections,
      },
    };
  }

  async function act(job: (body: Record<string, unknown>) => Promise<void>) {
    const made = form();
    if ('problem' in made) {
      setError(made.problem);
      setMessage('');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await job(made.body);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save the form. Try again.');
    }
    setBusy(false);
  }

  const toList = () => {
    saved.current = snapshot();
    router.push('/app/inspections/forms');
    router.refresh();
  };
  // Publishing goes straight to the next version, and replaces any saved draft.
  const publish = () =>
    act(async (body) => {
      await helpdeskWrite(
        template ? `/inspections/templates/${template.id}` : '/inspections/templates',
        template ? { ...body, version: template.version } : body,
        template ? 'PUT' : 'POST',
      );
      toList();
    });
  const saveDraft = () =>
    act(async (body) => {
      await helpdeskWrite(
        `/inspections/templates/${template!.id}/draft`,
        { ...body, version: template!.version },
        'PUT',
      );
      saved.current = snapshot();
      setHasDraft(true);
      setMessage('Draft saved. Inspections keep using the published form until you publish.');
      router.refresh();
    });

  async function discardDraft() {
    if (!template || !window.confirm('Discard this draft? The published form stays as it is.')) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/inspections/templates/${template.id}/draft`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not discard the draft. Try again.');
      window.location.assign(window.location.pathname);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not discard the draft.');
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
      toList();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not retire the form.');
      setBusy(false);
    }
  }

  return (
    <div className="stack g4">
      <div className={styles.toolbar}>
        <p className="sm muted" role="status">
          {hasDraft
            ? `Editing a draft${template?.draft ? `, saved ${new Date(template.draft.savedAt).toLocaleString('en-GB', { timeZone: 'Europe/London' })}` : ''}. Inspections use the published form (v${template?.version}) until you publish.`
            : template
              ? `Editing the published form, v${template.version}.`
              : 'A new form. It is offered for inspections once it is created.'}
        </p>
        <div className="row wrap g2">
          <Button disabled={busy} onClick={() => setPreview(true)}>
            Preview on mobile
          </Button>
          {template && (
            <Button disabled={busy} onClick={saveDraft}>
              Save draft
            </Button>
          )}
          {template && hasDraft && (
            <Button variant="ghost" disabled={busy} onClick={discardDraft}>
              Discard draft
            </Button>
          )}
          <Button variant="primary" disabled={busy} onClick={publish}>
            {template ? `Publish v${template.version + 1}` : 'Create form'}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}

      <section className="card card-b stack g3" aria-label="Form details">
        <Field label="Name" htmlFor="form-name">
          <TextInput id="form-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Description" htmlFor="form-description">
          <TextInput
            id="form-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className={styles.filters}>
          <Field label="Discipline" htmlFor="form-discipline">
            <TextInput
              id="form-discipline"
              maxLength={60}
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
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
                inputMode="numeric"
                value={passMark}
                onChange={(e) => setPassMark(e.target.value)}
              />
            </Field>
          )}
        </div>
      </section>

      <div className={styles.builder}>
        <section className={styles.pane} aria-label="Question types">
          <h2 className={styles.paneTitle}>Question types</h2>
          <ul className={styles.palette}>
            {PALETTE.map((kind) => (
              <li key={kind}>
                <button
                  type="button"
                  className={styles.paletteButton}
                  aria-label={`Add a ${INSPECTION_ITEM_KIND_LABELS[kind]} question`}
                  onClick={() => addQuestion(kind)}
                >
                  {INSPECTION_ITEM_KIND_LABELS[kind]}
                </button>
              </li>
            ))}
            <li>
              <button type="button" className={styles.paletteButton} onClick={addSection}>
                Section
              </button>
            </li>
          </ul>
        </section>

        <section className={styles.pane} aria-label="Form">
          <h2 className={styles.paneTitle}>The form</h2>
          {sections.map((section, s) => (
            <div key={s} className={styles.sectionCard} role="group" aria-label={`Section ${s + 1}`}>
              <div className={styles.sectionHead}>
                <Field label={`Section ${s + 1} title`} htmlFor={`section-${s}`}>
                  <TextInput
                    id={`section-${s}`}
                    maxLength={120}
                    value={section.title}
                    onChange={(event) =>
                      setSections((all) => all.map((one, a) => (a === s ? { ...one, title: event.target.value } : one)))
                    }
                  />
                </Field>
                <Button
                  size="sm"
                  aria-label={`Add question to section ${s + 1}`}
                  onClick={() => addQuestion('pass_fail', s)}
                >
                  Add question
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove section ${s + 1}`}
                  disabled={sections.length === 1}
                  onClick={() => removeSection(s)}
                >
                  Remove section
                </Button>
              </div>
              <ul className={styles.items}>
                {section.items.map((item, i) => {
                  const label = item.label || 'Untitled question';
                  const lines = itemSummary(item, labelOf);
                  const on = selected?.s === s && selected.i === i;
                  return (
                    <li key={item.key} className={styles.item} data-selected={on}>
                      <button
                        type="button"
                        className={styles.itemSelect}
                        aria-current={on ? 'true' : undefined}
                        onClick={() => setSelected({ s, i })}
                      >
                        <span className={styles.itemTop}>
                          <span className="medium">{label}</span>
                          <span className={styles.kindTag}>{INSPECTION_ITEM_KIND_LABELS[item.kind]}</span>
                        </span>
                        {lines.map((line) => (
                          <span key={line} className={styles.itemNote}>
                            {line}
                          </span>
                        ))}
                      </button>
                      <div className={styles.itemTools}>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Move ${label} up`}
                          disabled={i === 0}
                          onClick={() => move(s, i, -1)}
                        >
                          Up
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Move ${label} down`}
                          disabled={i === section.items.length - 1}
                          onClick={() => move(s, i, 1)}
                        >
                          Down
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${label}`}
                          disabled={section.items.length === 1}
                          onClick={() => removeItem(s, i)}
                        >
                          Remove
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div>
            <Button onClick={addSection}>Add a section</Button>
          </div>
        </section>

        <section className={styles.pane + ' ' + styles.sticky} aria-label="Question settings">
          <h2 className={styles.paneTitle}>Question settings</h2>
          {current && selected ? (
            <QuestionSettings
              key={current.key}
              item={current}
              earlier={earlier}
              onChange={(item) => replaceItem(selected.s, selected.i, item)}
            />
          ) : (
            <p className="muted">Choose a question to change how it is asked.</p>
          )}
        </section>
      </div>

      {template && (
        <div>
          <Button variant="ghost" disabled={busy} onClick={retire}>
            Retire form
          </Button>
        </div>
      )}
      <FormPreview name={name} sections={sections} open={preview} onClose={() => setPreview(false)} />
    </div>
  );
}
