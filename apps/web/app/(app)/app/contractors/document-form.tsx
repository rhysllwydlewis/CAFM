'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { CONTRACTOR_DOCUMENT_TYPES, type ContractorDocumentType, type ContractorDocumentView } from '@fmstead/shared';
import { currencyDigits, minorToMoney, moneyToMinor } from '@/lib/money';
import { send } from './send';
import styles from '../contracts/contracts.module.css';

const orNull = (value: string) => value.trim() || null;

/** Adds an insurance or accreditation, or (with `existing`) changes one. */
export function DocumentForm({
  contractorId,
  currency,
  existing,
  onDone,
}: {
  contractorId: string;
  currency: string;
  existing?: ContractorDocumentView;
  /** Where to go after saving. Stays on the page, refreshed, when left out. */
  onDone?: string;
}) {
  const router = useRouter();
  const digits = currencyDigits(currency);
  const [typeKey, setTypeKey] = useState(existing?.typeKey ?? 'public_liability');
  const [label, setLabel] = useState(existing?.typeKey === 'other' ? existing.label : '');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [cover, setCover] = useState(existing?.coverMinor == null ? '' : minorToMoney(existing.coverMinor, digits));
  const [issuedOn, setIssuedOn] = useState(existing?.issuedOn ?? '');
  const [expiresOn, setExpiresOn] = useState(existing?.expiresOn ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const insurance = CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType]?.group === 'insurance';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const coverMinor = insurance && cover.trim() ? moneyToMinor(cover, digits) : null;
    if (insurance && cover.trim() && coverMinor === null) {
      return setProblem('Enter the cover as an amount such as 10000000.');
    }
    setBusy(true);
    const failed = await send(
      `/contractors/${contractorId}/documents${existing ? '/' + existing.id : ''}`,
      existing ? 'PUT' : 'POST',
      {
        typeKey,
        label: typeKey === 'other' ? orNull(label) : null,
        reference: orNull(reference),
        coverMinor,
        issuedOn: orNull(issuedOn),
        expiresOn: orNull(expiresOn),
        notes: orNull(notes),
      },
    );
    setBusy(false);
    if (failed) return setProblem(failed);
    if (!existing) {
      setReference('');
      setCover('');
      setIssuedOn('');
      setExpiresOn('');
      setNotes('');
      setLabel('');
    }
    if (onDone) router.push(onDone);
    router.refresh();
  }

  return (
    <form
      className="card-b stack g3"
      onSubmit={(event) => void submit(event)}
      aria-label={existing ? 'Change document' : 'Add a document'}
    >
      <div className={styles.form}>
        <label className="field">
          <span className="label">Kind</span>
          <select className={styles.control} value={typeKey} onChange={(event) => setTypeKey(event.target.value)}>
            {Object.entries(CONTRACTOR_DOCUMENT_TYPES).map(([key, type]) => (
              <option key={key} value={key}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        {typeKey === 'other' && (
          <label className="field">
            <span className="label">What is it</span>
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
          <span className="label">Reference or number</span>
          <input
            className={styles.control}
            maxLength={80}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        {insurance && (
          <label className="field">
            <span className="label">Cover ({currency})</span>
            <input
              className={styles.control}
              maxLength={20}
              value={cover}
              onChange={(event) => setCover(event.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span className="label">Issued on</span>
          <input
            className={styles.control}
            type="date"
            value={issuedOn}
            onChange={(event) => setIssuedOn(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Runs out on</span>
          <input
            className={styles.control}
            type="date"
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
          />
          <span className="sm muted">Leave empty for one that doesn’t run out.</span>
        </label>
      </div>
      <label className="field">
        <span className="label">Notes</span>
        <input
          className={styles.control}
          maxLength={500}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : existing ? 'Save document' : 'Add document'}
        </Button>
      </div>
    </form>
  );
}
