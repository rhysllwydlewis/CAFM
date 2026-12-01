'use client';

import { useState, type FormEvent } from 'react';
import { Button, Field, TextInput } from '@fmstead/ui';
import { formatMinor, parseQuantityMilli, type SorItemView, type WorkOrderCosts } from '@fmstead/shared';
import styles from './work-orders.module.css';

interface Found {
  items: SorItemView[];
  contractLibraryId: string | null;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Prices work from a schedule of rates: find a rate by code or words, say how many, and the cost is added. */
export function PriceFromRates({ jobId, onPriced }: { jobId: string; onPriced: (costs: WorkOrderCosts) => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [chosen, setChosen] = useState<SorItemView | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  const [needReason, setNeedReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setChosen(null);
    if (!query.trim()) return setMessage('Type a code or some words, such as tap or A101.');
    setBusy(true);
    try {
      const response = await fetch(`/api/sor/items?q=${encodeURIComponent(query.trim())}&jobId=${jobId}&limit=10`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setFound(null);
        return setMessage(typeof body?.message === 'string' ? body.message : 'Could not look the rates up.');
      }
      setFound((await response.json()) as Found);
    } catch {
      setMessage('Could not look the rates up. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen) return;
    const quantityMilli = parseQuantityMilli(quantity);
    if (quantityMilli === null) return setMessage('Enter how many, like 2 or 0.5.');
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/work-orders/${jobId}/costs/from-sor`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sorItemId: chosen.id,
          quantityMilli,
          incurredOn: date,
          ...(reason.trim() ? { overNteReason: reason.trim() } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNeedReason(data.code === 'over_nte');
        const text = Array.isArray(data.message) ? data.message.join(' ') : data.message;
        return setMessage(typeof text === 'string' ? text : 'Could not add it. Try again.');
      }
      onPriced(data as WorkOrderCosts);
      setChosen(null);
      setFound(null);
      setQuery('');
      setQuantity('1');
      setReason('');
      setNeedReason(false);
    } catch {
      setMessage('Could not add it. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const money = (minor: number, currency: string) => formatMinor(minor, currency);

  return (
    <div className="stack g3">
      <h3 className="card-t">Price from the schedule of rates</h3>
      <form className="row g2" role="search" aria-label="Find a rate" onSubmit={(event) => void search(event)}>
        <label className="field grow">
          <span className="label">Code or words</span>
          <input
            className={styles.control}
            value={query}
            maxLength={120}
            placeholder="A101 or tap"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={busy}>
          Find rates
        </Button>
      </form>
      {found && found.items.length === 0 && <p className="muted">No rates match.</p>}
      {found && found.items.length > 0 && (
        <ul className="stack g2" aria-label="Rates found">
          {found.items.map((item) => (
            <li key={item.id}>
              <label className="row g2">
                <input type="radio" name="sor-item" checked={chosen?.id === item.id} onChange={() => setChosen(item)} />
                <span>
                  <strong>{item.code}</strong> {item.description}
                  <span className="sm muted">
                    {' '}
                    · {money(item.contractRateMinor ?? item.rateMinor, item.currency)} per {item.unit}
                    {item.contractRateMinor !== undefined && item.contractRateMinor !== item.rateMinor
                      ? ` (contract rate, schedule ${money(item.rateMinor, item.currency)})`
                      : ''}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <form className="stack g3" aria-label="Add the priced cost" onSubmit={(event) => void add(event)}>
          <div className={styles.columns}>
            <Field label={`How many (${chosen.unit})`} htmlFor="sor-quantity">
              <TextInput
                id="sor-quantity"
                inputMode="decimal"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </Field>
            <Field label="Date" htmlFor="sor-date">
              <TextInput
                id="sor-date"
                type="date"
                required
                value={date}
                max={today()}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          </div>
          {needReason && (
            <Field label="Why does this go over the limit?" htmlFor="sor-reason">
              <TextInput
                id="sor-reason"
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          )}
          <div>
            <Button type="submit" variant="primary" disabled={busy}>
              {needReason ? 'Add it over the limit' : `Add ${chosen.code}`}
            </Button>
          </div>
        </form>
      )}
      {message && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {message}
        </p>
      )}
    </div>
  );
}
