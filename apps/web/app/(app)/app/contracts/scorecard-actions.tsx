'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import type { DeductionView } from '@fmstead/shared';
import { currencyDigits, minorToMoney, moneyToMinor } from '@/lib/money';
import { contractMoney } from '@/lib/contracts-format';
import styles from './contracts.module.css';

async function send(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch('/api' + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (response.ok) return null;
    const data = await response.json().catch(() => null);
    const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
    return typeof message === 'string' ? message : 'Could not save. Try again.';
  } catch {
    return 'Could not save. Check your connection and try again.';
  }
}

const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
      {text}
    </p>
  ) : null;

/** Types in a month's figure for a KPI that is not worked out from the jobs. */
export function ManualValue({
  contractId,
  period,
  kpiId,
  name,
  value,
  unit,
  disabled,
}: {
  contractId: string;
  period: string;
  kpiId: string;
  name: string;
  value: number | null;
  unit: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState(value === null ? '' : String(value));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const number = Number(text);
    if (text.trim() === '' || !Number.isFinite(number)) return setProblem('Enter a number.');
    setBusy(true);
    setProblem('');
    const failed = await send(`/contracts/${contractId}/scorecards/${period}/kpis/${kpiId}`, 'PUT', { value: number });
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }
  return (
    <form className="row g2" onSubmit={(event) => void save(event)} aria-label={`Figure for ${name}`}>
      <input
        className={styles.control}
        style={{ maxWidth: 90 }}
        inputMode="decimal"
        aria-label={`${name}, this month's figure`}
        value={text}
        disabled={disabled || busy}
        onChange={(event) => setText(event.target.value)}
      />
      {unit === 'percent' && <span className="sm muted">%</span>}
      {!disabled && (
        <Button size="sm" type="submit" disabled={busy}>
          Save<span className="sr-only"> {name}</span>
        </Button>
      )}
      <Problem text={problem} />
    </form>
  );
}

/** Finalises a month that has ended, keeping its results and proposing the credits. */
export function FinaliseButton({ contractId, period }: { contractId: string; period: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function go() {
    setBusy(true);
    setProblem('');
    const failed = await send(`/contracts/${contractId}/scorecards/${period}/finalise`, 'POST');
    setBusy(false);
    if (failed) return setProblem(failed);
    router.refresh();
  }
  return (
    <div className="stack g2">
      <Button variant="primary" disabled={busy} onClick={() => void go()}>
        {busy ? 'Finalising…' : 'Finalise this month'}
      </Button>
      <Problem text={problem} />
    </div>
  );
}

/** What can be done with a credit: agree it, dispute it within its window, or settle a dispute. */
export function DeductionActions({
  contractId,
  deduction,
  currency,
  canManage,
}: {
  contractId: string;
  deduction: DeductionView;
  currency: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'dispute' | 'resolve' | null>(null);
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<'upheld' | 'waived' | 'reduced'>('upheld');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!canManage) return null;
  const base = `/contracts/${contractId}/deductions/${deduction.id}`;

  async function run(action: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    const failed = await send(`${base}/${action}`, 'POST', body);
    setBusy(false);
    if (failed) return setProblem(failed);
    setMode(null);
    setNote('');
    router.refresh();
  }

  function resolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (outcome === 'reduced') {
      const digits = currencyDigits(currency);
      const minor = moneyToMinor(amount, digits);
      if (minor === null || minor >= deduction.amountMinor) {
        return setProblem(`Enter an amount below ${minorToMoney(deduction.amountMinor, digits)}.`);
      }
      return void run('resolve', { outcome, amountMinor: minor, note });
    }
    void run('resolve', { outcome, note });
  }

  if (deduction.status === 'proposed') {
    return (
      <div className="stack g2">
        <div className="row g2">
          <Button size="sm" disabled={busy} onClick={() => void run('agree')}>
            Agree<span className="sr-only"> {deduction.kpiName}</span>
          </Button>
          {deduction.canDispute && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setMode(mode === 'dispute' ? null : 'dispute')}
            >
              Dispute<span className="sr-only"> {deduction.kpiName}</span>
            </Button>
          )}
        </div>
        {mode === 'dispute' && (
          <form
            className="stack g2"
            aria-label={`Dispute ${deduction.kpiName}`}
            onSubmit={(event) => {
              event.preventDefault();
              if (!note.trim()) return setProblem('Say why it is disputed.');
              void run('dispute', { note });
            }}
          >
            <label className="field">
              <span className="label">Why is it disputed?</span>
              <textarea
                className={styles.textarea}
                maxLength={1000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <div>
              <Button size="sm" type="submit" disabled={busy}>
                Record the dispute
              </Button>
            </div>
          </form>
        )}
        <Problem text={problem} />
      </div>
    );
  }
  if (deduction.status !== 'disputed') return null;
  return (
    <div className="stack g2">
      <Button size="sm" disabled={busy} onClick={() => setMode(mode === 'resolve' ? null : 'resolve')}>
        Resolve<span className="sr-only"> {deduction.kpiName}</span>
      </Button>
      {mode === 'resolve' && (
        <form className="stack g2" aria-label={`Resolve ${deduction.kpiName}`} onSubmit={resolve}>
          <label className="field">
            <span className="label">Outcome</span>
            <select
              className={styles.control}
              value={outcome}
              onChange={(event) => setOutcome(event.target.value as typeof outcome)}
            >
              <option value="upheld">The credit stands</option>
              <option value="waived">Waive the credit</option>
              <option value="reduced">Reduce it to an amount</option>
            </select>
          </label>
          {outcome === 'reduced' && (
            <label className="field">
              <span className="label">Credit that stands (below {contractMoney(deduction.amountMinor, currency)})</span>
              <input
                className={styles.control}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
          )}
          <label className="field">
            <span className="label">How was it settled?</span>
            <textarea
              className={styles.textarea}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div>
            <Button size="sm" type="submit" disabled={busy}>
              Record the outcome
            </Button>
          </div>
        </form>
      )}
      <Problem text={problem} />
    </div>
  );
}
