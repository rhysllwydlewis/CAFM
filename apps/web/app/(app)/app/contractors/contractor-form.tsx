'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { CONTRACTOR_DOCUMENT_TYPES, CONTRACTOR_MAX_RATE_MINOR, type ContractorDocumentType } from '@fmstead/shared';
import { currencyDigits, moneyToMinor } from '@/lib/money';
import type { ContractorFormValues } from './contractor-form-values';
import styles from '../contracts/contracts.module.css';

const orNull = (value: string) => value.trim() || null;
/** "Electrical, EICR" as a list. */
const words = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** The details of a contractor company, to add one or to change one. */
export function ContractorForm({
  id,
  version,
  initial,
}: {
  id?: string;
  version?: number;
  initial: ContractorFormValues;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = <K extends keyof ContractorFormValues>(key: K, value: ContractorFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const toggleRequired = (key: string, on: boolean) =>
    set(
      'requiredDocuments',
      on ? [...values.requiredDocuments, key] : values.requiredDocuments.filter((k) => k !== key),
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const digits = currencyDigits(values.currency || 'GBP');
    const rate = (text: string) => (text.trim() ? moneyToMinor(text, digits) : null);
    const day = rate(values.rateDay);
    const out = rate(values.rateOutOfHours);
    for (const [text, minor] of [
      [values.rateDay, day],
      [values.rateOutOfHours, out],
    ] as const) {
      if (text.trim() && (minor === null || minor > CONTRACTOR_MAX_RATE_MINOR)) {
        return setProblem('Enter each rate as an amount such as 68 or 68.50.');
      }
    }
    const terms = values.paymentTermsDays.trim() ? Number(values.paymentTermsDays) : null;
    if (terms !== null && (!Number.isInteger(terms) || terms < 0 || terms > 365)) {
      return setProblem('Enter the payment terms as a whole number of days, up to 365.');
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(id ? `/api/contractors/${id}` : '/api/contractors', {
        method: id ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(id ? { version } : {}),
          name: values.name.trim(),
          trades: words(values.trades),
          coverage: words(values.coverage),
          contactName: orNull(values.contactName),
          contactEmail: orNull(values.contactEmail),
          contactPhone: orNull(values.contactPhone),
          address: orNull(values.address),
          companyNumber: orNull(values.companyNumber),
          vatNumber: orNull(values.vatNumber),
          rateDayMinor: day,
          rateOutOfHoursMinor: out,
          currency: values.currency.trim().toUpperCase(),
          paymentTermsDays: terms,
          preferred: values.preferred,
          requiredDocuments: values.requiredDocuments,
          notes: orNull(values.notes),
        }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
      return setProblem(typeof message === 'string' ? message : 'Could not save. Try again.');
    }
    router.push(`/app/contractors/${body.id}`);
    router.refresh();
  }

  const text = (
    key: keyof ContractorFormValues,
    label: string,
    options: { required?: boolean; max?: number; type?: string; hint?: string } = {},
  ) => (
    <label className="field">
      <span className="label">{label}</span>
      <input
        className={styles.control}
        type={options.type ?? 'text'}
        required={options.required}
        maxLength={options.max ?? 160}
        value={String(values[key])}
        onChange={(event) => set(key, event.target.value as never)}
      />
      {options.hint && <span className="sm muted">{options.hint}</span>}
    </label>
  );

  return (
    <form className="card-b stack g4" onSubmit={(event) => void submit(event)} aria-label="Contractor details">
      <div className={styles.form}>
        {text('name', 'Company name', { required: true })}
        {text('trades', 'Trades', { hint: 'Separate with commas, such as Electrical, EICR.' })}
        {text('coverage', 'Areas covered', { hint: 'Separate with commas, such as South Wales, Bristol.' })}
      </div>
      <div className={styles.form}>
        {text('contactName', 'Contact name', { max: 120 })}
        {text('contactEmail', 'Contact email', { type: 'email', max: 254 })}
        {text('contactPhone', 'Contact phone', { max: 40 })}
        {text('companyNumber', 'Company number', { max: 20 })}
        {text('vatNumber', 'VAT number', { max: 20 })}
      </div>
      <label className="field">
        <span className="label">Address</span>
        <textarea
          className={styles.control}
          rows={2}
          maxLength={500}
          value={values.address}
          onChange={(event) => set('address', event.target.value)}
        />
      </label>
      <div className={styles.form}>
        {text('rateDay', 'Hourly rate', { max: 20 })}
        {text('rateOutOfHours', 'Out-of-hours hourly rate', { max: 20 })}
        {text('currency', 'Currency', { max: 3 })}
        {text('paymentTermsDays', 'Payment terms (days)', { max: 3 })}
      </div>
      <fieldset className="stack g2">
        <legend className="label">Documents it must hold, in date, to be approved and stay approved</legend>
        <div className={styles.form}>
          {(Object.entries(CONTRACTOR_DOCUMENT_TYPES) as [ContractorDocumentType, { label: string }][])
            .filter(([key]) => key !== 'other')
            .map(([key, type]) => (
              <label className="row g2" key={key}>
                <input
                  type="checkbox"
                  checked={values.requiredDocuments.includes(key)}
                  onChange={(event) => toggleRequired(key, event.target.checked)}
                />
                <span>{type.label}</span>
              </label>
            ))}
        </div>
        <p className="sm muted">
          If one of these runs out, the contractor is suspended and can’t be given new jobs until a new one is added.
        </p>
      </fieldset>
      <label className="row g2">
        <input
          type="checkbox"
          checked={values.preferred}
          onChange={(event) => set('preferred', event.target.checked)}
        />
        <span>On the preferred supplier list</span>
      </label>
      <label className="field">
        <span className="label">Notes</span>
        <textarea
          className={styles.control}
          rows={3}
          maxLength={2000}
          value={values.notes}
          onChange={(event) => set('notes', event.target.value)}
        />
      </label>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : id ? 'Save contractor' : 'Add contractor'}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
