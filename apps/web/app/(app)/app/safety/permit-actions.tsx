'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ISOLATION_STATE_LABELS, type PermitDetail } from '@fmstead/shared';
import { Button } from '@fmstead/ui';
import { send } from './send';
import styles from './safety.module.css';

export type Step = { label: string; path: string; primary?: boolean; needsNote?: boolean };

/** What each status allows next, in the order the permit moves. */
export function stepsFor(permit: PermitDetail, canManage: boolean, canApprove: boolean): Step[] {
  const steps: Step[] = [];
  const s = permit.status;
  if (s === 'requested' && canApprove) steps.push({ label: 'Approve', path: 'approve', primary: true });
  if (!canManage) return steps;
  if (s === 'approved') steps.push({ label: 'Issue', path: 'issue', primary: true });
  if (s === 'issued') steps.push({ label: 'Record acceptance', path: 'accept', primary: true });
  if (s === 'accepted') steps.push({ label: 'Work complete', path: 'complete', primary: true });
  if (s === 'suspended') steps.push({ label: 'Resume', path: 'resume', primary: true });
  if (s === 'completed') steps.push({ label: 'Close permit', path: 'close', primary: true });
  if (s === 'issued' || s === 'accepted') steps.push({ label: 'Suspend', path: 'suspend', needsNote: true });
  if (['requested', 'approved', 'issued', 'suspended'].includes(s)) {
    steps.push({ label: 'Cancel permit', path: 'cancel', needsNote: true });
  }
  return steps;
}

export function PermitActions({
  permit,
  canManage,
  canApprove,
}: {
  permit: PermitDetail;
  canManage: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [noteFor, setNoteFor] = useState<Step | null>(null);
  const steps = stepsFor(permit, canManage, canApprove);

  async function run(step: Step, note?: string) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/permits/${permit.id}/${step.path}`, step.needsNote ? { note } : undefined);
    setBusy(false);
    if (failed) return setProblem(failed);
    setNoteFor(null);
    router.refresh();
  }

  function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();
    if (noteFor) void run(noteFor, note);
  }

  if (steps.length === 0 && !problem) return null;
  return (
    <div className="stack g2">
      <div className={styles.actions} role="group" aria-label="Permit actions">
        {steps.map((step) => (
          <Button
            key={step.path}
            variant={step.primary ? 'primary' : undefined}
            disabled={busy}
            onClick={() => (step.needsNote ? setNoteFor(step) : void run(step))}
          >
            {step.label}
          </Button>
        ))}
      </div>
      {noteFor && (
        <form className="stack g2" onSubmit={submitNote} aria-label={noteFor.label}>
          <label className="field">
            <span className="label">Reason (needed to {noteFor.label.toLowerCase()})</span>
            <textarea className={styles.control} name="note" required maxLength={2000} rows={3} />
          </label>
          <div className={styles.actions}>
            <Button type="submit" variant="primary" disabled={busy}>
              {noteFor.label}
            </Button>
            <Button type="button" onClick={() => setNoteFor(null)}>
              Keep the permit as it is
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <p role="alert" className="sm" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}

export function IsolationTools({ permit, canManage }: { permit: PermitDetail; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const open = !['closed', 'cancelled'].includes(permit.status);

  async function call(path: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(path, body);
    setBusy(false);
    if (failed) {
      setProblem(failed);
      return false;
    }
    router.refresh();
    return true;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? '').trim() || null;
    const saved = await call(`/permits/${permit.id}/isolations`, {
      ref: value('ref'),
      description: value('description'),
      lockNumber: value('lockNumber'),
      tagNumber: value('tagNumber'),
    });
    if (saved) form.reset();
  }

  return (
    <>
      {permit.isolations.length > 0 && canManage && open && (
        <ul className="card-b stack g2" aria-label="Change an isolation">
          {permit.isolations.map((iso) => (
            <li key={iso.id} className="row g2" aria-label={iso.ref}>
              <span className="sm medium">
                {iso.ref}: {ISOLATION_STATE_LABELS[iso.state]}
              </span>
              {iso.state === 'planned' && permit.status !== 'requested' && permit.status !== 'approved' && (
                <Button disabled={busy} onClick={() => void call(`/permits/${permit.id}/isolations/${iso.id}/apply`)}>
                  Record as isolated
                </Button>
              )}
              {iso.state === 'isolated' && (
                <Button disabled={busy} onClick={() => void call(`/permits/${permit.id}/isolations/${iso.id}/restore`)}>
                  Record as restored
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && open && (
        <form className="card-b stack g3" onSubmit={(event) => void add(event)} aria-label="Add an isolation">
          <div className={styles.form}>
            <label className="field">
              <span className="label">Reference</span>
              <input className={styles.control} name="ref" required maxLength={50} />
            </label>
            <label className="field">
              <span className="label">What is isolated</span>
              <input className={styles.control} name="description" required maxLength={300} />
            </label>
            <label className="field">
              <span className="label">Lock number</span>
              <input className={styles.control} name="lockNumber" maxLength={50} />
            </label>
            <label className="field">
              <span className="label">Tag number</span>
              <input className={styles.control} name="tagNumber" maxLength={50} />
            </label>
          </div>
          <div>
            <Button type="submit" disabled={busy}>
              Add isolation
            </Button>
          </div>
          {problem && (
            <p role="alert" className="sm" style={{ color: 'var(--danger-text)' }}>
              {problem}
            </p>
          )}
        </form>
      )}
      {!canManage && problem && <p role="alert">{problem}</p>}
    </>
  );
}
