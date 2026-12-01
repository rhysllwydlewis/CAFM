'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import type { BankingView } from '@fmstead/shared';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

/**
 * Where to pay the contractor. The details are only fetched when someone asks to see them, so every look is recorded
 * as one deliberate act in the audit log and not each time the page is drawn.
 */
export function BankingPanel({ contractorId, hasBanking }: { contractorId: string; hasBanking: boolean }) {
  const router = useRouter();
  const [details, setDetails] = useState<BankingView | null>(null);
  const [editing, setEditing] = useState(!hasBanking);
  const [accountName, setAccountName] = useState('');
  const [sortCode, setSortCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function reveal() {
    setBusy(true);
    setProblem('');
    try {
      const response = await fetch(`/api/contractors/${contractorId}/banking`);
      const text = await response.text();
      const body = text ? (JSON.parse(text) as Partial<BankingView> & { message?: string }) : null;
      if (!response.ok) setProblem(body?.message ?? 'Could not load the bank details.');
      else setDetails(body?.accountNumber ? (body as BankingView) : null);
    } catch {
      setProblem('Could not load the bank details. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractors/${contractorId}/banking`, 'PUT', {
      accountName: accountName.trim(),
      sortCode: sortCode.trim() || null,
      accountNumber: accountNumber.trim(),
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    setEditing(false);
    setDetails(null);
    setAccountName('');
    setSortCode('');
    setAccountNumber('');
    router.refresh();
  }

  if (!editing) {
    return (
      <div className="card-b stack g3">
        {details ? (
          <dl className={styles.facts}>
            <dt>Account name</dt>
            <dd>{details.accountName}</dd>
            {details.sortCode && (
              <>
                <dt>Sort code</dt>
                <dd>{details.sortCode.replace(/(\d{2})(?=\d)/g, '$1-')}</dd>
              </>
            )}
            <dt>Account number</dt>
            <dd>{details.accountNumber}</dd>
          </dl>
        ) : (
          <p className="muted">Bank details are held. Showing them is recorded in the audit log.</p>
        )}
        <div className="row g2">
          {details ? (
            <Button onClick={() => setDetails(null)}>Hide bank details</Button>
          ) : (
            <Button disabled={busy} onClick={() => void reveal()}>
              Show bank details
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => {
              setEditing(true);
              setDetails(null);
            }}
          >
            Replace bank details
          </Button>
        </div>
        {problem && (
          <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
            {problem}
          </p>
        )}
      </div>
    );
  }
  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Bank details">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Account name</span>
          <input
            className={styles.control}
            required
            maxLength={120}
            value={accountName}
            onChange={(event) => setAccountName(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Sort code</span>
          <input
            className={styles.control}
            inputMode="numeric"
            maxLength={8}
            value={sortCode}
            onChange={(event) => setSortCode(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Account number</span>
          <input
            className={styles.control}
            required
            maxLength={34}
            value={accountNumber}
            onChange={(event) => setAccountNumber(event.target.value)}
          />
        </label>
      </div>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          Save bank details
        </Button>
        {hasBanking && (
          <Button variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
