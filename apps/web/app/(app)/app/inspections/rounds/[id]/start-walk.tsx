'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { helpdeskWrite } from '@/lib/helpdesk-client';

/** Starts a walk, or returns to the one already open. On the phone it opens the phone layout. */
export function StartWalk({ roundId, phone = false }: { roundId: string; phone?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true);
    setError('');
    try {
      const run = await helpdeskWrite<{ id: string }>(`/inspections/rounds/${roundId}/runs`, {});
      router.push(phone ? `/m/rounds/${run.id}` : `/app/inspections/rounds/walks/${run.id}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not start the walk. Try again.');
      setBusy(false);
    }
  }
  return (
    <div className="stack g2">
      <Button type="button" variant="primary" onClick={() => void start()} disabled={busy}>
        Start walk
      </Button>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
