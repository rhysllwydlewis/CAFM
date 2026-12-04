'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from './send';

/** Accepts a certificate the contractor sent from the portal, once the scan and dates have been checked. */
export function AcceptDocument({ contractorId, documentId }: { contractorId: string; documentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function accept() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractors/${contractorId}/documents/${documentId}/accept`, 'POST');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <div className="stack g2">
      <Button variant="primary" disabled={busy} onClick={() => void accept()}>
        {busy ? 'Accepting…' : 'Accept document'}
      </Button>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
