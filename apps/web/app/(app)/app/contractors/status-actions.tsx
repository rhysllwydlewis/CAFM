'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { documentProblemText, type ContractorStatus, type DocumentProblem } from '@fmstead/shared';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

type Action = 'approve' | 'suspend' | 'reinstate' | 'deactivate';

const LABELS: Record<Action, { button: string; ask: string; done: string }> = {
  approve: { button: 'Approve', ask: 'Why is it approved? (checks made, who vouched)', done: 'Approve' },
  suspend: { button: 'Suspend', ask: 'Why is it suspended?', done: 'Suspend' },
  reinstate: { button: 'Reinstate', ask: 'Why is it reinstated?', done: 'Reinstate' },
  deactivate: { button: 'Retire', ask: 'Why is it no longer used?', done: 'Retire' },
};

/** What can be done to a contractor from where it is now. Each asks for a reason, which goes in the audit log. */
export function StatusActions({
  id,
  version,
  status,
  problems,
  openJobs,
}: {
  id: string;
  version: number;
  status: ContractorStatus;
  problems: DocumentProblem[];
  /** Open jobs it has now, which carry on if it is suspended or retired. */
  openJobs: number;
}) {
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const available: Action[] =
    status === 'onboarding'
      ? ['approve', 'deactivate']
      : status === 'approved'
        ? ['suspend', 'deactivate']
        : status === 'suspended'
          ? ['reinstate', 'deactivate']
          : ['approve'];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractors/${id}/${action}`, 'POST', { version, note: note.trim() });
    setBusy(false);
    if (failed) return setProblem(failed);
    setAction(null);
    setNote('');
    router.refresh();
  }

  const blocked = (key: Action) => (key === 'approve' || key === 'reinstate') && problems.length > 0;

  return (
    <div className="stack g2">
      <div className="row g2 wrap">
        {available.map((key) => (
          <Button
            key={key}
            variant={key === 'approve' || key === 'reinstate' ? 'primary' : undefined}
            disabled={busy}
            onClick={() => {
              setAction(action === key ? null : key);
              setProblem('');
            }}
          >
            {LABELS[key].button}
          </Button>
        ))}
      </div>
      {action && (
        <form className="stack g2" onSubmit={(event) => void submit(event)} aria-label={LABELS[action].button}>
          {blocked(action) && <p className="sm">{documentProblemText(problems)}</p>}
          {(action === 'suspend' || action === 'deactivate') && openJobs > 0 && (
            <p className="sm muted">
              It has {openJobs} open {openJobs === 1 ? 'job' : 'jobs'}, which carry on. No new jobs can be sent to it.
            </p>
          )}
          <label className="field">
            <span className="label">{LABELS[action].ask}</span>
            <input
              className={styles.control}
              required
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div>
            <Button type="submit" variant="primary" disabled={busy || !note.trim()}>
              {LABELS[action].done}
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
