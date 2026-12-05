'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { PermitDetail } from '@fmstead/shared';
import { send } from '@/app/(app)/app/safety/send';
import { stepsFor, type Step } from '@/app/(app)/app/safety/permit-actions';

/**
 * Permit steps on the phone. They need signal on purpose: a permit step is never queued to send later, because
 * the API checks the permit's state, its conflicts and the fire watch at the moment of the step.
 */
export function MobilePermitActions({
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
    if (!navigator.onLine) {
      setProblem('You need signal for this. Permit steps are not saved to send later.');
      return;
    }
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
    <div className="m-card" role="group" aria-label="Permit actions">
      <div className="medium sm">Permit steps</div>
      <div className="xs faint">You need signal. These steps are not saved to send later.</div>
      {steps.map((step) => (
        <button
          key={step.path}
          type="button"
          className={'m-btn ' + (step.primary ? 'primary' : 'secondary')}
          disabled={busy}
          onClick={() => (step.needsNote ? setNoteFor(step) : void run(step))}
        >
          {step.label}
        </button>
      ))}
      {noteFor && (
        <form className="stack g2" onSubmit={submitNote} aria-label={noteFor.label}>
          <label className="medium sm" htmlFor="permit-note">
            Reason (needed to {noteFor.label.toLowerCase()})
          </label>
          <div className="input lg">
            <textarea id="permit-note" name="note" required maxLength={2000} rows={3} />
          </div>
          <button type="submit" className="m-btn primary" disabled={busy}>
            {noteFor.label}
          </button>
          <button type="button" className="m-btn secondary" onClick={() => setNoteFor(null)}>
            Keep the permit as it is
          </button>
        </form>
      )}
      {problem && (
        <div className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </div>
      )}
    </div>
  );
}
