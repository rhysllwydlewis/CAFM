'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { CONTRACT_PRIORITIES, type ContractSlaRow } from '@fmstead/shared';
import { usePriorityName } from '@/components/priority-names';
import styles from './contracts.module.css';

type Unit = 'min' | 'h' | 'd';
const UNIT_MINUTES: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
const UNIT_LABELS: Record<Unit, string> = { min: 'minutes', h: 'hours', d: 'days' };

/** A time as the biggest unit that divides it evenly, so 240 reads as 4 hours and 90 as 90 minutes. */
function parts(minutes: number): { amount: string; unit: Unit } {
  if (minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'd' };
  if (minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'h' };
  return { amount: String(minutes), unit: 'min' };
}

interface RowState {
  set: boolean;
  respond: { amount: string; unit: Unit };
  attend: { amount: string; unit: Unit };
  fix: { amount: string; unit: Unit };
  businessHours: boolean;
}

const FIELDS = [
  ['respond', 'Respond within'],
  ['attend', 'Attend within'],
  ['fix', 'Fix within'],
] as const;

const blank = (): RowState => ({
  set: false,
  respond: { amount: '1', unit: 'h' },
  attend: { amount: '4', unit: 'h' },
  fix: { amount: '1', unit: 'd' },
  businessHours: true,
});

const minutes = (value: { amount: string; unit: Unit }) => {
  const amount = Number(value.amount);
  return Number.isFinite(amount) && amount > 0 && Number.isInteger(amount * UNIT_MINUTES[value.unit])
    ? amount * UNIT_MINUTES[value.unit]
    : null;
};

/** The times a contract promises for each priority. A priority left unset keeps the organisation's own times. */
export function ServiceLevelsEditor({ id, version, rows }: { id: string; version: number; rows: ContractSlaRow[] }) {
  const router = useRouter();
  const priorityName = usePriorityName();
  const [state, setState] = useState<Record<number, RowState>>(() =>
    Object.fromEntries(
      CONTRACT_PRIORITIES.map((priority) => {
        const row = rows.find((item) => item.priority === priority);
        return [
          priority,
          row
            ? {
                set: true,
                respond: parts(row.respondMinutes),
                attend: parts(row.attendMinutes),
                fix: parts(row.fixMinutes),
                businessHours: row.businessHours,
              }
            : blank(),
        ];
      }),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const change = (priority: number, update: Partial<RowState>) =>
    setState((current) => ({ ...current, [priority]: { ...current[priority]!, ...update } }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    const payload: Omit<ContractSlaRow, never>[] = [];
    for (const priority of CONTRACT_PRIORITIES) {
      const row = state[priority]!;
      if (!row.set) continue;
      const [respondMinutes, attendMinutes, fixMinutes] = [minutes(row.respond), minutes(row.attend), minutes(row.fix)];
      if (respondMinutes === null || attendMinutes === null || fixMinutes === null) {
        return setProblem(`${priorityName(priority)}: enter each time as a number above zero.`);
      }
      if (attendMinutes < respondMinutes) {
        return setProblem(`${priorityName(priority)}: attending can’t be due before responding.`);
      }
      if (fixMinutes < attendMinutes) {
        return setProblem(`${priorityName(priority)}: a fix can’t be due before attending.`);
      }
      payload.push({ priority, respondMinutes, attendMinutes, fixMinutes, businessHours: row.businessHours });
    }
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/contracts/${id}/service-levels`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, rows: payload }),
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
    <form className="card-b stack g4" onSubmit={(event) => void submit(event)} aria-label="Service levels">
      <div className={styles.levels}>
        {CONTRACT_PRIORITIES.map((priority) => {
          const row = state[priority]!;
          const name = priorityName(priority);
          return (
            <fieldset className={styles.level} key={priority}>
              <legend className="sr-only">{name}</legend>
              <div className="stack g2">
                <span className={styles.priority}>{name}</span>
                <label className="row g2">
                  <input
                    type="checkbox"
                    checked={row.set}
                    onChange={(e) => change(priority, { set: e.target.checked })}
                  />
                  <span>Set for this contract</span>
                </label>
              </div>
              {FIELDS.map(([key, label]) => (
                <div className="field" key={key}>
                  <label className="label" htmlFor={`${priority}-${key}`}>
                    {label}
                    <span className="sr-only"> for {name}</span>
                  </label>
                  <div className={styles.amount}>
                    <input
                      id={`${priority}-${key}`}
                      className={styles.control}
                      inputMode="decimal"
                      disabled={!row.set}
                      value={row[key].amount}
                      onChange={(e) => change(priority, { [key]: { ...row[key], amount: e.target.value } })}
                    />
                    <select
                      className={styles.control}
                      aria-label={`Unit for ${label.toLowerCase()} for ${name}`}
                      disabled={!row.set}
                      value={row[key].unit}
                      onChange={(e) => change(priority, { [key]: { ...row[key], unit: e.target.value as Unit } })}
                    >
                      {(Object.keys(UNIT_LABELS) as Unit[]).map((unit) => (
                        <option key={unit} value={unit}>
                          {UNIT_LABELS[unit]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
              <label className="row g2" style={{ gridColumn: '1 / -1' }}>
                <input
                  type="checkbox"
                  disabled={!row.set}
                  checked={row.businessHours}
                  onChange={(e) => change(priority, { businessHours: e.target.checked })}
                />
                <span>The clock runs in each site’s opening hours (clear for round the clock)</span>
              </label>
            </fieldset>
          );
        })}
      </div>
      <p className="sm muted">
        These times replace the organisation’s own for jobs the contract covers. A priority that is not set keeps the
        organisation’s times. Jobs already raised keep the times they were given.
      </p>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save service levels'}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
