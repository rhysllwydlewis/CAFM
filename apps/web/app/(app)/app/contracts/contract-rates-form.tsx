'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './contracts.module.css';

/** Which schedule of rates a contract prices jobs from, and the uplift or discount it agreed on it. */
export function ContractRatesForm({
  id,
  version,
  libraryId,
  adjustmentBps,
  libraries,
}: {
  id: string;
  version: number;
  libraryId: string | null;
  adjustmentBps: number;
  libraries: { id: string; name: string; currency: string }[];
}) {
  const router = useRouter();
  const [library, setLibrary] = useState(libraryId ?? '');
  const [adjustment, setAdjustment] = useState(String(adjustmentBps / 100));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const bps = Math.round(Number(adjustment || '0') * 100);
    if (!Number.isFinite(bps) || bps < -5000 || bps > 5000) {
      return setProblem('Enter the adjustment as a percentage from -50 to 50, such as 5 or -2.5.');
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/contracts/${id}/rates`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, libraryId: library || null, adjustmentBps: library ? bps : 0 }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
      return setProblem(typeof message === 'string' ? message : 'Could not save. Try again.');
    }
    router.push(`/app/contracts/${id}`);
    router.refresh();
  }

  return (
    <form
      className="card-b stack g4"
      onSubmit={(event) => void submit(event)}
      aria-label="Schedule of rates for this contract"
    >
      <div className={styles.form}>
        <label className="field">
          <span className="label">Schedule of rates</span>
          <select className={styles.control} value={library} onChange={(e) => setLibrary(e.target.value)}>
            <option value="">None</option>
            {libraries.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name} ({one.currency})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Uplift or discount (%)</span>
          <input
            className={styles.control}
            inputMode="decimal"
            disabled={!library}
            value={adjustment}
            onChange={(e) => setAdjustment(e.target.value)}
          />
        </label>
      </div>
      <p className="sm muted">
        Jobs under this contract are priced from this schedule, with the uplift added (or the discount taken off when
        negative). A job keeps the rate it was priced at.
      </p>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save rates'}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
