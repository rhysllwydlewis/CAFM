'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../send';

/** Emails the contractor again about an open request. The API allows it once a day. */
export function ChaseButton({ id, label, company }: { id: string; label: string; company: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/document-requests/${id}/remind`, 'POST');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <div className="stack g1">
      <Button type="button" size="sm" disabled={busy} onClick={run}>
        Chase
        <span className="sr-only">
          {' '}
          {company} for {label.toLowerCase()}
        </span>
      </Button>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
