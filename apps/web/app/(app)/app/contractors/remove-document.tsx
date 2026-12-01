'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from './send';

/** Takes a document off the contractor, after asking. Its scans go with it. */
export function RemoveDocument({ contractorId, documentId }: { contractorId: string; documentId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function remove() {
    setBusy(true);
    const failed = await send(`/contractors/${contractorId}/documents/${documentId}`, 'DELETE');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.push(`/app/contractors/${contractorId}`);
    router.refresh();
  }

  return (
    <div className="stack g2">
      {confirming ? (
        <div className="row g2">
          <Button variant="primary" disabled={busy} onClick={() => void remove()}>
            Yes, remove it
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <Button onClick={() => setConfirming(true)}>Remove document</Button>
      )}
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
