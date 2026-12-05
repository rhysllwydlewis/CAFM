'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { RamsDetail } from '@fmstead/shared';
import { Button } from '@fmstead/ui';
import { send } from './send';
import styles from './safety.module.css';

export function RamsActions({
  rams,
  canManage,
  canApprove,
}: {
  rams: RamsDetail;
  canManage: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const latest = rams.versions.find((v) => v.version === rams.latestVersion);
  const retired = rams.status === 'retired';

  async function call(path: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/rams/${rams.id}/${path}`, body);
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const note = String(new FormData(event.currentTarget).get('note') ?? '').trim();
    void call('decision', { decision: submitter?.value === 'reject' ? 'reject' : 'approve', note: note || null });
  }

  if (retired || !latest) return null;
  return (
    <div className="stack g2">
      <div className={styles.actions} role="group" aria-label="RAMS actions">
        {canManage && latest.status === 'draft' && (
          <Link className="btn" href={`/app/safety/rams/${rams.id}/edit`}>
            Edit draft
          </Link>
        )}
        {canManage && latest.status === 'draft' && (
          <Button variant="primary" disabled={busy} onClick={() => void call('submit')}>
            Submit for review
          </Button>
        )}
        {canManage && ['approved', 'rejected'].includes(latest.status) && (
          <Button disabled={busy} onClick={() => void call('versions')}>
            Start a new version
          </Button>
        )}
        {canApprove && (
          <Button disabled={busy} onClick={() => void call('retire')}>
            Retire
          </Button>
        )}
      </div>
      {canApprove && latest.status === 'submitted' && (
        <form className="stack g2" onSubmit={decide} aria-label="Review this version">
          <label className="field">
            <span className="label">Note (needed if you send it back)</span>
            <textarea className={styles.control} name="note" maxLength={2000} rows={3} />
          </label>
          <div className={styles.actions}>
            <Button type="submit" variant="primary" name="decision" value="approve" disabled={busy}>
              Approve
            </Button>
            <Button type="submit" name="decision" value="reject" disabled={busy}>
              Send back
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
