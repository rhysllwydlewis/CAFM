'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import {
  CONTRACT_KIND_LABELS,
  CONTRACT_KINDS,
  CONTRACT_MAX_VALUE_MINOR,
  type ContractContact,
  type ContractKind,
  type ContractStatus,
} from '@fmstead/shared';
import { currencyDigits, minorToMoney, moneyToMinor } from '@/lib/money';
import styles from './contracts.module.css';

export interface ContractFormValues {
  name: string;
  kind: ContractKind;
  counterparty: string;
  reference: string;
  status: ContractStatus;
  startsOn: string;
  endsOn: string;
  autoRenews: boolean;
  noticeDays: string;
  breakOn: string;
  annualValue: string;
  currency: string;
  scope: string;
  ownerId: string;
  escalation: ContractContact[];
}

export const BLANK_CONTRACT: ContractFormValues = {
  name: '',
  kind: 'client',
  counterparty: '',
  reference: '',
  status: 'draft',
  startsOn: '',
  endsOn: '',
  autoRenews: false,
  noticeDays: '90',
  breakOn: '',
  annualValue: '',
  currency: 'GBP',
  scope: '',
  ownerId: '',
  escalation: [],
};

const orNull = (value: string) => value.trim() || null;

/** The details of a contract, to add one or to change one. Service levels and places are set on their own pages. */
export function ContractForm({
  id,
  version,
  initial,
  owners,
  statuses,
}: {
  id?: string;
  version?: number;
  initial: ContractFormValues;
  owners: { id: string; name: string; role: string }[];
  /** The statuses this contract can move to from where it is. */
  statuses: ContractStatus[];
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = <K extends keyof ContractFormValues>(key: K, value: ContractFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const editing = id !== undefined;
  const locked = editing && initial.status !== 'draft';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const digits = currencyDigits(values.currency || 'GBP');
    const annual = values.annualValue.trim() ? moneyToMinor(values.annualValue, digits) : null;
    if (values.annualValue.trim() && (annual === null || annual > CONTRACT_MAX_VALUE_MINOR)) {
      return setProblem('Enter the yearly value as an amount such as 684000 or 684000.50, up to 20 million.');
    }
    const notice = Number(values.noticeDays);
    if (!Number.isInteger(notice) || notice < 0 || notice > 730) {
      return setProblem('Enter the notice period as a whole number of days, up to 730.');
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(id ? `/api/contracts/${id}` : '/api/contracts', {
        method: id ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(id ? { version } : {}),
          name: values.name.trim(),
          kind: values.kind,
          counterparty: values.counterparty.trim(),
          reference: orNull(values.reference),
          status: values.status,
          startsOn: values.startsOn,
          endsOn: orNull(values.endsOn),
          autoRenews: values.autoRenews,
          noticeDays: notice,
          breakOn: orNull(values.breakOn),
          annualValueMinor: annual,
          currency: values.currency.trim().toUpperCase(),
          scope: orNull(values.scope),
          ownerId: orNull(values.ownerId),
          escalation: values.escalation
            .filter((contact) => contact.name.trim())
            .map((contact) => ({
              name: contact.name.trim(),
              ...(contact.role?.trim() ? { role: contact.role.trim() } : {}),
              ...(contact.email?.trim() ? { email: contact.email.trim() } : {}),
              ...(contact.phone?.trim() ? { phone: contact.phone.trim() } : {}),
            })),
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
    router.push(`/app/contracts/${body.id}`);
    router.refresh();
  }

  const setContact = (index: number, change: Partial<ContractContact>) =>
    set(
      'escalation',
      values.escalation.map((contact, i) => (i === index ? { ...contact, ...change } : contact)),
    );

  return (
    <form className="card-b stack g4" onSubmit={(event) => void submit(event)} aria-label="Contract details">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Name</span>
          <input
            className={styles.control}
            required
            maxLength={160}
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Kind</span>
          <select
            className={styles.control}
            value={values.kind}
            disabled={locked}
            onChange={(e) => set('kind', e.target.value as ContractKind)}
          >
            {CONTRACT_KINDS.map((key) => (
              <option key={key} value={key}>
                {CONTRACT_KIND_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">{values.kind === 'client' ? 'Client' : 'Supplier'}</span>
          <input
            className={styles.control}
            required
            maxLength={160}
            value={values.counterparty}
            onChange={(e) => set('counterparty', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Reference</span>
          <input
            className={styles.control}
            maxLength={80}
            value={values.reference}
            onChange={(e) => set('reference', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Status</span>
          <select
            className={styles.control}
            value={values.status}
            onChange={(e) => set('status', e.target.value as ContractStatus)}
          >
            {statuses.map((key) => (
              <option key={key} value={key}>
                {key === 'draft' ? 'Draft' : key === 'active' ? 'Active' : 'Terminated'}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Looked after by</span>
          <select className={styles.control} value={values.ownerId} onChange={(e) => set('ownerId', e.target.value)}>
            <option value="">Nobody yet</option>
            {owners.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name} ({person.role})
              </option>
            ))}
            {values.ownerId && !owners.some((person) => person.id === values.ownerId) && (
              <option value={values.ownerId}>Current person (no longer able to see contracts)</option>
            )}
          </select>
        </label>
      </div>

      <div className={styles.form}>
        <label className="field">
          <span className="label">Starts on</span>
          <input
            className={styles.control}
            type="date"
            required
            value={values.startsOn}
            onChange={(e) => set('startsOn', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Ends on</span>
          <input
            className={styles.control}
            type="date"
            value={values.endsOn}
            onChange={(e) => set('endsOn', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Break date</span>
          <input
            className={styles.control}
            type="date"
            value={values.breakOn}
            onChange={(e) => set('breakOn', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Notice period (days)</span>
          <input
            className={styles.control}
            inputMode="numeric"
            value={values.noticeDays}
            onChange={(e) => set('noticeDays', e.target.value)}
          />
        </label>
      </div>
      <label className="row g2">
        <input type="checkbox" checked={values.autoRenews} onChange={(e) => set('autoRenews', e.target.checked)} />
        <span>Renews by itself unless notice is given (needs an end date)</span>
      </label>

      <div className={styles.form}>
        <label className="field">
          <span className="label">Value a year</span>
          <input
            className={styles.control}
            inputMode="decimal"
            placeholder="684000"
            value={values.annualValue}
            onChange={(e) => set('annualValue', e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Currency</span>
          <input
            className={styles.control}
            maxLength={3}
            value={values.currency}
            onChange={(e) => set('currency', e.target.value.toUpperCase())}
          />
        </label>
      </div>

      <label className="field">
        <span className="label">Scope</span>
        <textarea
          className={styles.textarea}
          maxLength={4000}
          value={values.scope}
          onChange={(e) => set('scope', e.target.value)}
        />
      </label>

      <fieldset className="stack g2">
        <legend className="label">Who to call when a service level is missed</legend>
        {values.escalation.map((contact, index) => (
          <div className={styles.contact} key={index}>
            <label className="field">
              <span className="label">Name</span>
              <input
                className={styles.control}
                maxLength={120}
                value={contact.name}
                onChange={(e) => setContact(index, { name: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Role</span>
              <input
                className={styles.control}
                maxLength={120}
                value={contact.role ?? ''}
                onChange={(e) => setContact(index, { role: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Email</span>
              <input
                className={styles.control}
                type="email"
                maxLength={254}
                value={contact.email ?? ''}
                onChange={(e) => setContact(index, { email: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Phone</span>
              <input
                className={styles.control}
                maxLength={40}
                value={contact.phone ?? ''}
                onChange={(e) => setContact(index, { phone: e.target.value })}
              />
            </label>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                set(
                  'escalation',
                  values.escalation.filter((_, i) => i !== index),
                )
              }
            >
              Remove contact {index + 1}
            </Button>
          </div>
        ))}
        <div>
          <Button
            size="sm"
            disabled={values.escalation.length >= 10}
            onClick={() => set('escalation', [...values.escalation, { name: '' }])}
          >
            Add a contact
          </Button>
        </div>
      </fieldset>

      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save contract' : 'Add contract'}
        </Button>
        <Button onClick={() => router.back()} variant="ghost">
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The form's starting values from a saved contract. */
export const formValues = (contract: {
  name: string;
  kind: ContractKind;
  counterparty: string;
  reference: string | null;
  status: ContractStatus;
  startsOn: string;
  endsOn: string | null;
  autoRenews: boolean;
  noticeDays: number;
  breakOn: string | null;
  annualValueMinor: number | null;
  currency: string;
  scope: string | null;
  ownerId: string | null;
  escalation: ContractContact[];
}): ContractFormValues => ({
  name: contract.name,
  kind: contract.kind,
  counterparty: contract.counterparty,
  reference: contract.reference ?? '',
  status: contract.status,
  startsOn: contract.startsOn,
  endsOn: contract.endsOn ?? '',
  autoRenews: contract.autoRenews,
  noticeDays: String(contract.noticeDays),
  breakOn: contract.breakOn ?? '',
  annualValue:
    contract.annualValueMinor === null
      ? ''
      : minorToMoney(contract.annualValueMinor, currencyDigits(contract.currency)),
  currency: contract.currency,
  scope: contract.scope ?? '',
  ownerId: contract.ownerId ?? '',
  escalation: contract.escalation,
});
