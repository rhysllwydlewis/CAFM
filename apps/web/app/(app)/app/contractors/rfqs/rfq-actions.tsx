'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { send } from '../send';
import styles from '../../contracts/contracts.module.css';

/** Send, cancel or award a request. Each carries the version the person saw, so a stale page can't overwrite a newer one. */
export function RfqActions({
  id,
  version,
  status,
  award,
}: {
  id: string;
  version: number;
  status: string;
  award: { quoteId: string; name: string } | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [awarding, setAwarding] = useState(false);

  async function run(path: string, body: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(`/rfqs/${id}/${path}`, 'POST', body);
    setBusy(false);
    if (failed) return setProblem(failed);
    setAwarding(false);
    router.refresh();
  }

  return (
    <div className="stack g2">
      <div className="row g2 wrap">
        {status === 'draft' && (
          <Button variant="primary" disabled={busy} onClick={() => void run('open', { version })}>
            Send to the companies
          </Button>
        )}
        {status === 'open' && award && (
          <Button variant="primary" disabled={busy} onClick={() => setAwarding(!awarding)}>
            Award to {award.name}
          </Button>
        )}
        {(status === 'draft' || status === 'open') && (
          <Button disabled={busy} onClick={() => void run('cancel', { version })}>
            Cancel request
          </Button>
        )}
      </div>
      {awarding && award && (
        <form
          className="stack g2"
          aria-label="Award"
          onSubmit={(event) => {
            event.preventDefault();
            void run('award', { version, quoteId: award.quoteId, note: note.trim() || null });
          }}
        >
          <label className="field">
            <span className="label">Why this quote? (optional)</span>
            <input className={styles.control} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div>
            <Button type="submit" variant="primary" disabled={busy}>
              Confirm award to {award.name}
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
