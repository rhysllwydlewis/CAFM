'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../send';

export function RemoveInduction({ id, person }: { id: string; person: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function run() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/site-visits/inductions/${id}`, 'DELETE');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }
  return (
    <div className="stack g1">
      <Button type="button" size="sm" disabled={busy} onClick={() => void run()}>
        Remove<span className="sr-only"> induction for {person}</span>
      </Button>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
