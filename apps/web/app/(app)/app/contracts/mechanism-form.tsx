'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './contracts.module.css';

const percent = (bps: number | null) => (bps === null ? '' : String(bps / 100));

/** The credit for each missed KPI, the most a month can carry and how long a credit can be disputed for. */
export function MechanismForm({
  id,
  version,
  creditBps,
  capBps,
  disputeDays,
  exclusionsNote,
}: {
  id: string;
  version: number;
  creditBps: number | null;
  capBps: number;
  disputeDays: number;
  exclusionsNote: string | null;
}) {
  const router = useRouter();
  const [credit, setCredit] = useState(percent(creditBps));
  const [cap, setCap] = useState(percent(capBps));
  const [days, setDays] = useState(String(disputeDays));
  const [note, setNote] = useState(exclusionsNote ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const creditBpsValue = credit.trim() === '' ? null : Math.round(Number(credit) * 100);
    const capBpsValue = Math.round(Number(cap) * 100);
    const daysValue = Number(days);
    if (
      creditBpsValue !== null &&
      (!Number.isFinite(creditBpsValue) || creditBpsValue < 0 || creditBpsValue > 10_000)
    ) {
      return setProblem('Enter the credit as a percentage of the monthly fee, from 0 to 100.');
    }
    if (!Number.isFinite(capBpsValue) || capBpsValue < 0 || capBpsValue > 10_000) {
      return setProblem('Enter the cap as a percentage of the monthly fee, from 0 to 100.');
    }
    if (!Number.isInteger(daysValue) || daysValue < 0 || daysValue > 60) {
      return setProblem('Enter the dispute window as a whole number of working days, up to 60.');
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/contracts/${id}/mechanism`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          version,
          creditBps: creditBpsValue,
          capBps: capBpsValue,
          disputeDays: daysValue,
          exclusionsNote: note.trim() || null,
        }),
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
    <form className="card-b stack g4" onSubmit={(event) => void submit(event)} aria-label="Performance mechanism">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Credit for each missed KPI (% of the monthly fee)</span>
          <input
            className={styles.control}
            inputMode="decimal"
            placeholder="None"
            value={credit}
            onChange={(e) => setCredit(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Most credit in a month (% of the monthly fee)</span>
          <input className={styles.control} inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} />
        </label>
        <label className="field">
          <span className="label">Dispute window (working days)</span>
          <input
            className={styles.control}
            inputMode="numeric"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="label">What is left out of the measures</span>
        <textarea className={styles.textarea} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="sm muted">
        Leave the credit empty for a contract with no service credits. A KPI can have a credit of its own. Credits
        already proposed are not changed by this.
      </p>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save mechanism'}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
