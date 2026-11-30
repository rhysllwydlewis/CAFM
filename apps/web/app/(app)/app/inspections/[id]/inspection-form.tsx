'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { visibleInspectionKeys, type AttachmentItem, type InspectionSection } from '@fmstead/shared';
import { helpdeskWrite, HelpdeskError } from '@/lib/helpdesk-client';
import { QuestionField, type AnswerState as Answer } from '../question-field';
import styles from '../inspections.module.css';

/** The questions of one inspection. Answers are saved together, and completing saves first. */
export function InspectionForm({
  id,
  version: initialVersion,
  sections,
  answers: saved,
  files,
  editable,
  canCancel,
}: {
  id: string;
  version: number;
  sections: InspectionSection[];
  answers: Answer[];
  files: Record<string, AttachmentItem[]>;
  editable: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(initialVersion);
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(saved.map((answer) => [answer.key, answer])),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // A question with a show-if appears only while the earlier answer it depends on is given.
  const visible = visibleInspectionKeys(sections, Object.values(answers));
  // Own keys only, so a question keyed `constructor` starts blank like any other.
  const get = (key: string): Answer =>
    (Object.hasOwn(answers, key) ? answers[key] : undefined) ?? { key, value: null, number: null, note: null };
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
      // A refused completion says which questions are still missing something, by their wording.
      const missing =
        problem instanceof HelpdeskError && Array.isArray(problem.data?.missing) ? problem.data.missing : [];
      const names = sections
        .flatMap((section) => section.items)
        .filter((item) => missing.includes(item.key))
        .map((item) => item.label);
      setError(
        problem instanceof Error
          ? problem.message + (names.length ? ` Still needed: ${names.join('; ')}.` : '')
          : 'Could not save. Try again.',
      );
    }
    setBusy(false);
  }

  return (
    <div className="stack g4">
      {sections.map((section, s) => {
        const shown = section.items.filter((item) => visible.has(item.key));
        if (!shown.length) return null;
        return (
          <section key={s} className={'card ' + styles.section} aria-label={section.title}>
            <h2>{section.title}</h2>
            {shown.map((item) => (
              <QuestionField
                key={item.key}
                item={item}
                answer={get(item.key)}
                // Own keys only: a question keyed `constructor` has no files, not an inherited function.
                files={Object.hasOwn(files, item.key) ? files[item.key] : undefined}
                filesPath={`/inspections/${id}/items/${item.key}/attachments`}
                editable={editable}
                onChange={(change) => set(item.key, change)}
                onFilesChanged={() => router.refresh()}
              />
            ))}
          </section>
        );
      })}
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
