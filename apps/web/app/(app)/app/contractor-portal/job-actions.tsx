'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import type { WorkOrderStatus } from '@fmstead/shared';
import { send } from '../contractors/send';
import styles from '../contracts/contracts.module.css';

const NEXT_LABELS: Partial<Record<WorkOrderStatus, string>> = {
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
  nextStatuses,
}: {
  id: string;
  number: string;
  canRespond: boolean;
  nextStatuses: WorkOrderStatus[];
}) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run(path: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractor-portal/jobs/${id}/${path}`, 'POST', body);
    setBusy(false);
    if (failed) return false;
    router.refresh();
    return true;
  }

  async function act(path: string, body?: unknown) {
    if (!(await run(path, body))) setProblem('That didn’t work. Refresh the page and try again.');
  }

  async function decline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failed = await send(`/contractor-portal/jobs/${id}/decline`, 'POST', { reason: reason.trim() });
    if (failed) return setProblem(failed);
    router.refresh();
  }

  const moves = nextStatuses.filter((status) => status in NEXT_LABELS && status !== 'accepted');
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
        {!canRespond &&
          moves.map((status) => (
            <Button
              key={status}
              size="sm"
              variant={status === 'completed' ? 'primary' : undefined}
              disabled={busy}
              onClick={() => void act('status', { status })}
            >
              {NEXT_LABELS[status]}
            </Button>
          ))}
      </div>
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
