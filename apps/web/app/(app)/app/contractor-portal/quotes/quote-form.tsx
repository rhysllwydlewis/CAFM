'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  parseMoneyMinor,
  quoteTotalMinor,
  RFQ_MAX_LINES,
  RFQ_MAX_LINE_MINOR,
  RFQ_MAX_TOTAL_MINOR,
  contractMoney,
} from '@fmstead/shared';
import { send } from '../../contractors/send';
import styles from '../../contracts/contracts.module.css';

interface Initial {
  leadTimeDays: number;
  warrantyMonths: number;
  validUntil: string | null;
  note: string | null;
  lines: { description: string; quantity: number; unitMinor: number }[];
}

interface Row {
  description: string;
  quantity: string;
  price: string;
}

const priceText = (minor: number) => (minor / 100).toFixed(2);
const emptyRow = (): Row => ({ description: '', quantity: '1', price: '' });

/** Sends the company's quote by line, or replaces the one it sent. The total is worked out here and again by the API. */
export function QuoteForm({
  id,
  currency,
  initial,
  canDecline,
}: {
  id: string;
  currency: string;
  initial: Initial | null;
  canDecline: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(
    initial
      ? initial.lines.map((line) => ({
          description: line.description,
          quantity: String(line.quantity),
          price: priceText(line.unitMinor),
        }))
      : [emptyRow()],
  );
  const [lead, setLead] = useState(initial ? String(initial.leadTimeDays) : '');
  const [warranty, setWarranty] = useState(initial ? String(initial.warrantyMonths) : '0');
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const parsed = rows.map((row) => ({
    description: row.description.trim(),
    quantity: /^\d{1,6}$/.test(row.quantity.trim()) && Number(row.quantity) <= 100_000 ? Number(row.quantity) : null,
    unitMinor: parseMoneyMinor(row.price, RFQ_MAX_LINE_MINOR),
  }));
  const complete = parsed.every((line) => line.description && line.quantity && line.unitMinor !== null);
  const total = complete ? quoteTotalMinor(parsed as { quantity: number; unitMinor: number }[]) : null;

  function change(index: number, patch: Partial<Row>) {
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    if (!complete)
      return setProblem('Give every line a description, a whole quantity (up to 100,000) and a price, such as 48.90.');
    if (total !== null && total > RFQ_MAX_TOTAL_MINOR)
      return setProblem(`A quote can’t come to more than ${contractMoney(RFQ_MAX_TOTAL_MINOR, currency)}.`);
    if (!/^\d{1,4}$/.test(lead.trim())) return setProblem('Say how many days you need to start, using whole days.');
    if (!/^\d{1,3}$/.test(warranty.trim())) return setProblem('Give the warranty in whole months, or 0 for none.');
    setBusy(true);
    const failed = await send(`/contractor-portal/rfqs/${id}/quote`, 'PUT', {
      leadTimeDays: Number(lead),
      warrantyMonths: Number(warranty),
      validUntil: validUntil || null,
      note: note.trim() || null,
      lines: parsed,
    });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  async function decline() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contractor-portal/rfqs/${id}/decline`, 'POST', { note: reason.trim() || null });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }

  return (
    <form className={'card card-b stack g4 ' + styles.form} onSubmit={(event) => void submit(event)}>
      <h2 className="h3">{initial ? 'Change your quote' : 'Send a quote'}</h2>
      <fieldset className="stack g2">
        <legend className="label">Lines (up to {RFQ_MAX_LINES})</legend>
        {rows.map((row, index) => (
          <div className="row g2 wrap" key={index} role="group" aria-label={`Line ${index + 1}`}>
            <label className="field grow">
              <span className="label">Description</span>
              <input
                className={styles.control}
                required
                maxLength={300}
                value={row.description}
                onChange={(e) => change(index, { description: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Quantity</span>
              <input
                className={styles.control}
                required
                inputMode="numeric"
                value={row.quantity}
                onChange={(e) => change(index, { quantity: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Price each</span>
              <input
                className={styles.control}
                required
                inputMode="decimal"
                placeholder="0.00"
                value={row.price}
                onChange={(e) => change(index, { price: e.target.value })}
              />
            </label>
            {rows.length > 1 && (
              <Button type="button" onClick={() => setRows(rows.filter((_, at) => at !== index))}>
                Remove line {index + 1}
              </Button>
            )}
          </div>
        ))}
        {rows.length < RFQ_MAX_LINES && (
          <div>
            <Button type="button" onClick={() => setRows([...rows, emptyRow()])}>
              Add a line
            </Button>
          </div>
        )}
        <p aria-live="polite">
          Total: <strong>{total === null ? '—' : contractMoney(total, currency)}</strong>
        </p>
      </fieldset>
      <div className="row g2 wrap">
        <label className="field">
          <span className="label">Days until you can start</span>
          <input
            className={styles.control}
            required
            inputMode="numeric"
            value={lead}
            onChange={(e) => setLead(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Warranty in months</span>
          <input
            className={styles.control}
            required
            inputMode="numeric"
            value={warranty}
            onChange={(e) => setWarranty(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Price held until (optional)</span>
          <input
            className={styles.control}
            type="date"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="label">Note (optional)</span>
        <textarea
          className={styles.textarea}
          rows={3}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2 wrap">
        <Button type="submit" variant="primary" disabled={busy}>
          {initial ? 'Replace my quote' : 'Send my quote'}
        </Button>
        {canDecline && !declining && (
          <Button type="button" onClick={() => setDeclining(true)}>
            Turn this request down
          </Button>
        )}
      </div>
      {declining && (
        <div className="stack g2">
          <label className="field">
            <span className="label">Why? (optional)</span>
            <input
              className={styles.control}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="row g2">
            <Button type="button" disabled={busy} onClick={() => void decline()}>
              Confirm turning it down
            </Button>
            <Button type="button" onClick={() => setDeclining(false)}>
              Keep it open
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
