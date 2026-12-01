'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import type { BankingView } from '@fmstead/shared';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

/** Where to pay the contractor. Only for people allowed to see bank details; every view and change is recorded. */
export function BankingPanel({ contractorId, banking }: { contractorId: string; banking: BankingView | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(banking === null);
  const [accountName, setAccountName] = useState(banking?.accountName ?? '');
  const [sortCode, setSortCode] = useState(banking?.sortCode ?? '');
  const [accountNumber, setAccountNumber] = useState(banking?.accountNumber ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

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
    router.refresh();
  }

  if (!editing && banking) {
    return (
      <div className="card-b stack g2">
        <dl className={styles.facts}>
          <dt>Account name</dt>
          <dd>{banking.accountName}</dd>
          {banking.sortCode && (
            <>
              <dt>Sort code</dt>
              <dd>{banking.sortCode.replace(/(\d{2})(?=\d)/g, '$1-')}</dd>
            </>
          )}
          <dt>Account number</dt>
          <dd>{banking.accountNumber}</dd>
        </dl>
        <div>
          <Button onClick={() => setEditing(true)}>Change bank details</Button>
        </div>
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
        {banking && (
          <Button variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
