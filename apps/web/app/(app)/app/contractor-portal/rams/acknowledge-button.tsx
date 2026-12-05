'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../../contractors/send';

/** Confirms the signed-in person has read an approved RAMS. */
export function AcknowledgeButton({ id, number }: { id: string; number: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function acknowledge() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractor-portal/rams/${id}/acknowledge`, 'POST');
    setBusy(false);
    if (failed) setProblem(failed);
    else router.refresh();
  }

  return (
    <div className="stack g2">
      <Button type="button" variant="primary" disabled={busy} onClick={acknowledge}>
        I have read {number}
      </Button>
      {problem && (
        <p role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
