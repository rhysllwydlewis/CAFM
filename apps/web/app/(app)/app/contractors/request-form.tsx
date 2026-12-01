'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { CONTRACTOR_DOCUMENT_TYPES } from '@fmstead/shared';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

/** Asks the contractor for a document by email, and keeps the request until one is added. */
export function RequestForm({ contractorId, hasEmail }: { contractorId: string; hasEmail: boolean }) {
  const router = useRouter();
  const [typeKey, setTypeKey] = useState('public_liability');
  const [label, setLabel] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setSent(false);
    setBusy(true);
    const failed = await send(`/contractors/${contractorId}/requests`, 'POST', {
      typeKey,
      label: typeKey === 'other' ? label.trim() || null : null,
      dueOn: dueOn || null,
      note: note.trim() || null,
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    setSent(true);
    setNote('');
    setLabel('');
    router.refresh();
  }

  if (!hasEmail) {
    return <p className="card-b muted">Add a contact email to this contractor to ask it for documents.</p>;
  }
  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Ask for a document">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Document</span>
          <select
            className={styles.control}
            name="request-kind"
            value={typeKey}
            onChange={(event) => setTypeKey(event.target.value)}
          >
            {Object.entries(CONTRACTOR_DOCUMENT_TYPES).map(([key, type]) => (
              <option key={key} value={key}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        {typeKey === 'other' && (
          <label className="field">
            <span className="label">What do you need</span>
            <input
              className={styles.control}
              required
              maxLength={120}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span className="label">Needed by</span>
          <input
            className={styles.control}
            type="date"
            value={dueOn}
            onChange={(event) => setDueOn(event.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="label">Message</span>
        <input
          className={styles.control}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      {sent && <p className="sm">Request sent.</p>}
      <div>
        <Button type="submit" disabled={busy}>
          Send request
        </Button>
      </div>
    </form>
  );
}
