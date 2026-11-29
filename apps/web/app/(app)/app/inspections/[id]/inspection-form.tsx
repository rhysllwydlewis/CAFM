'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import type { InspectionSection } from '@fmstead/shared';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import styles from '../inspections.module.css';

type Answer = { key: string; value: string | null; number: number | null; note: string | null };

const CHOICES: Record<string, { value: string; label: string }[]> = {
  pass_fail: [
    { value: 'pass', label: 'Pass' },
    { value: 'fail', label: 'Fail' },
    { value: 'na', label: 'Not applicable' },
  ],
  yes_no: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
    { value: 'na', label: 'Not applicable' },
  ],
};

/** The questions of one inspection. Answers are saved together, and completing saves first. */
export function InspectionForm({
  id,
  version: initialVersion,
  sections,
  answers: saved,
  editable,
  canCancel,
}: {
  id: string;
  version: number;
  sections: InspectionSection[];
  answers: Answer[];
  editable: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(initialVersion);
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(saved.map((answer) => [answer.key, answer])),
  );
  // What is typed in each number box, so "1." and "-" survive until the number is finished.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const get = (key: string): Answer => answers[key] ?? { key, value: null, number: null, note: null };
  const set = (key: string, change: Partial<Answer>) =>
    setAnswers((all) => ({ ...all, [key]: { ...get(key), ...change } }));

  async function save(): Promise<number> {
    const body = {
      version,
      // Every answer in state was either saved before or touched, so a blank one is sent too: the API replaces
      // an answer with what it is given, and leaving it out would keep the old value after the person cleared it.
      answers: Object.values(answers).map((a) => ({
        key: a.key,
        ...(a.value ? { value: a.value } : {}),
        ...(a.number !== null ? { number: a.number } : {}),
        ...((a.note ?? '').trim() ? { note: (a.note ?? '').trim() } : {}),
      })),
    };
    const next = await helpdeskWrite<{ version: number }>(`/inspections/${id}/answers`, body, 'PUT');
    setVersion(next.version);
    return next.version;
  }

  async function run(action: 'save' | 'complete' | 'cancel') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'cancel') {
        if (!window.confirm('Cancel this inspection? It cannot be reopened.')) {
          setBusy(false);
          return;
        }
        await helpdeskWrite(`/inspections/${id}/cancel`, { version });
      } else {
        const next = await save();
        if (action === 'complete') await helpdeskWrite(`/inspections/${id}/complete`, { version: next });
        else setMessage('Answers saved.');
      }
      if (action !== 'save') router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save. Try again.');
    }
    setBusy(false);
  }

  return (
    <div className="stack g4">
      {sections.map((section, s) => (
        <section key={s} className={'card ' + styles.section} aria-label={section.title}>
          <h2>{section.title}</h2>
          {section.items.map((item) => {
            const answer = get(item.key);
            const name = `q-${item.key}`;
            return (
              <fieldset key={item.key} className={styles.question + ' ' + styles.plain}>
                <legend className="label">
                  {item.label}
                  {item.required ? '' : ' (optional)'}
                </legend>
                {item.guidance && <small className="muted">{item.guidance}</small>}
                {(item.kind === 'pass_fail' || item.kind === 'yes_no') && (
                  <div className={styles.answers}>
                    {CHOICES[item.kind]!.filter((choice) => choice.value !== 'na' || item.allowNa).map((choice) => (
                      <label key={choice.value} className="row g2">
                        <input
                          type="radio"
                          name={name}
                          value={choice.value}
                          checked={answer.value === choice.value}
                          disabled={!editable}
                          onChange={() => set(item.key, { value: choice.value })}
                        />{' '}
                        {choice.label}
                      </label>
                    ))}
                  </div>
                )}
                {item.kind === 'number' && (
                  <input
                    aria-label={item.label}
                    className={styles.control}
                    inputMode="decimal"
                    disabled={!editable}
                    value={typed[item.key] ?? answer.number ?? ''}
                    onChange={(event) => {
                      const text = event.target.value.trim();
                      setTyped((all) => ({ ...all, [item.key]: event.target.value }));
                      set(item.key, { number: text === '' || Number.isNaN(Number(text)) ? null : Number(text) });
                    }}
                  />
                )}
                {(item.kind === 'text' || item.kind === 'pass_fail' || item.kind === 'yes_no') && (
                  <textarea
                    aria-label={item.kind === 'text' ? item.label : `Note for ${item.label}`}
                    placeholder={item.kind === 'text' ? '' : item.evidenceOnFail ? 'Note (needed if it fails)' : 'Note'}
                    className={styles.textarea}
                    maxLength={1000}
                    disabled={!editable}
                    value={answer.note ?? ''}
                    onChange={(event) => set(item.key, { note: event.target.value })}
                  />
                )}
              </fieldset>
            );
          })}
        </section>
      ))}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {editable && (
        <div className="row wrap g2">
          <Button disabled={busy} onClick={() => run('save')}>
            Save answers
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => run('complete')}>
            Complete inspection
          </Button>
          {canCancel && (
            <Button variant="ghost" disabled={busy} onClick={() => run('cancel')}>
              Cancel inspection
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
