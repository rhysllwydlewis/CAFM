'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  WORK_ORDER_PAUSE_LABELS,
  WORK_ORDER_PAUSE_REASONS,
  WORK_ORDER_STATUS_LABELS,
  type WorkOrderPauseReason,
  type WorkOrderStatus,
} from '@fmstead/shared';
import { send } from '../contractors/send';
import styles from '../contracts/contracts.module.css';

const NEXT_LABELS: Record<string, string> = {
  accepted: 'Accept',
  travelling: 'On my way',
  on_site: 'Start work',
  completed: 'Mark complete',
};

/** What a contractor can do to a job from where it is: answer a new one, or move an accepted one on. */
export function JobActions({
  id,
  number,
  canRespond,
  moves,
}: {
  id: string;
  number: string;
  canRespond: boolean;
  moves: { status: string; label: string; requireReason: boolean }[];
}) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [pauseReason, setPauseReason] = useState<WorkOrderPauseReason>(WORK_ORDER_PAUSE_REASONS[0]);
  const [reason, setReason] = useState('');
  // A move the organisation's workflow wants a note for, and the note.
  const [noting, setNoting] = useState<{ status: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  /** Sends a move to the API and shows what went wrong in words (such as unanswered checklist steps), if anything did. */
  async function run(path: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractor-portal/jobs/${id}/${path}`, 'POST', body);
    setBusy(false);
    if (failed) {
      // Checklist steps are answered on the job's emailed link, which the portal does not replace yet.
      setProblem(/checklist/i.test(failed) ? `${failed} They are answered from the link in the job’s email.` : failed);
      return false;
    }
    router.refresh();
    return true;
  }

  async function act(path: string, body?: unknown) {
    await run(path, body);
  }

  async function decline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractor-portal/jobs/${id}/decline`, 'POST', { reason: reason.trim() });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  async function moveWithNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (noting && (await run('status', { status: noting.status, note: note.trim() }))) {
      setNoting(null);
      setNote('');
    }
  }

  async function pause(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run('status', { status: 'paused', pauseReason })) setPausing(false);
  }

  // The organisation's own name for a move, or the short built-in wording while it is still the default name.
  const nameOf = (move: { status: string; label: string }) =>
    move.label === WORK_ORDER_STATUS_LABELS[move.status as WorkOrderStatus]
      ? (NEXT_LABELS[move.status] ?? move.label)
      : move.label;
  // Accepting has its own button, and pausing for a reason has its own form (built-in paused only).
  // Before answering, only a state the organisation added is offered beside Accept and Decline: the built-in steps
  // wait for the acceptance.
  const steps = moves.filter(
    (move) =>
      move.status !== 'accepted' &&
      move.status !== 'paused' &&
      (!canRespond || !(move.status in WORK_ORDER_STATUS_LABELS)),
  );
  // Waiting for parts, access or approval stops the clock, so it is offered whenever the job can be paused.
  const canPause = !canRespond && moves.some((move) => move.status === 'paused');
  return (
    <div className="stack g2">
      <div className="row g2 wrap">
        {canRespond && (
          <>
            <Button size="sm" disabled={busy} onClick={() => setDeclining(!declining)}>
              Decline
            </Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void act('accept')}>
              Accept
            </Button>
          </>
        )}
        {steps.map((move) => (
          <Button
            key={move.status}
            size="sm"
            variant={move.status === 'completed' ? 'primary' : undefined}
            disabled={busy}
            onClick={() =>
              move.requireReason
                ? setNoting({ status: move.status, label: nameOf(move) })
                : void act('status', { status: move.status })
            }
          >
            {nameOf(move)}
          </Button>
        ))}
        {canPause && (
          <Button size="sm" disabled={busy} aria-expanded={pausing} onClick={() => setPausing(!pausing)}>
            Pause
          </Button>
        )}
      </div>
      {pausing && canPause && (
        <form className="stack g2" onSubmit={(event) => void pause(event)} aria-label={`Pause ${number}`}>
          <label className="field">
            <span className="label">Why is {number} waiting?</span>
            <select
              className={styles.control}
              value={pauseReason}
              onChange={(event) => setPauseReason(event.target.value as WorkOrderPauseReason)}
            >
              {WORK_ORDER_PAUSE_REASONS.map((value) => (
                <option key={value} value={value}>
                  {WORK_ORDER_PAUSE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <div>
            <Button type="submit" variant="primary" size="sm" disabled={busy}>
              Pause job
            </Button>
          </div>
        </form>
      )}
      {noting && (
        <form
          className="stack g2"
          onSubmit={(event) => void moveWithNote(event)}
          aria-label={`${noting.label} ${number}`}
        >
          <label className="field">
            <span className="label">Add a note saying why</span>
            <input
              className={styles.control}
              required
              maxLength={1200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div>
            <Button type="submit" variant="primary" size="sm" disabled={busy || !note.trim()}>
              {noting.label}
            </Button>
          </div>
        </form>
      )}
      {declining && (
        <form className="stack g2" onSubmit={(event) => void decline(event)} aria-label={`Decline ${number}`}>
          <label className="field">
            <span className="label">Why can’t you take {number}?</span>
            <input
              className={styles.control}
              required
              maxLength={600}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div>
            <Button type="submit" variant="primary" size="sm" disabled={busy || !reason.trim()}>
              Decline job
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
