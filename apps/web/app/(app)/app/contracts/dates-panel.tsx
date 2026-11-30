'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './contracts.module.css';

interface Row {
  id: string;
  label: string;
  on: string;
  note: string | null;
  done: boolean;
  text: string;
}

/** Dates people added by hand: a price review, an insurance renewal. They can be added, marked done and removed. */
export function DatesPanel({ id, dates, canManage }: { id: string; dates: Row[]; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function send(path: string, method: string, body?: unknown) {
    setBusy(true);
    setProblem('');
    try {
      const response = await fetch(`/api/contracts/${id}/dates${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
        setProblem(typeof message === 'string' ? message : 'Could not save. Try again.');
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setProblem('Could not save. Check your connection and try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await send('', 'POST', {
      label: String(data.get('label') ?? '').trim(),
      on: String(data.get('on') ?? ''),
    });
    if (ok) form.reset();
  }

  return (
    <div className="card-b stack g3">
      {dates.length === 0 ? (
        <p className="muted">No dates of your own yet.</p>
      ) : (
        <ul className="stack g2" aria-label="Your dates">
          {dates.map((date) => (
            <li className="row g2" key={date.id} style={{ justifyContent: 'space-between' }}>
              <span style={date.done ? { textDecoration: 'line-through' } : undefined}>
                {date.label}
                <span className="sm muted"> · {date.text}</span>
              </span>
              {canManage && (
                <span className="row g2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void send('/' + date.id, 'PUT', {
                        label: date.label,
                        on: date.on,
                        note: date.note,
                        done: !date.done,
                      })
                    }
                  >
                    {date.done ? 'Not done' : 'Done'}
                    <span className="sr-only"> {date.label}</span>
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send('/' + date.id, 'DELETE')}>
                    Remove<span className="sr-only"> {date.label}</span>
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form className={styles.form} onSubmit={(event) => void add(event)} aria-label="Add a date">
          <label className="field">
            <span className="label">What is it</span>
            <input className={styles.control} name="label" required maxLength={120} />
          </label>
          <label className="field">
            <span className="label">Date</span>
            <input className={styles.control} name="on" type="date" required />
          </label>
          <div>
            <Button type="submit" disabled={busy}>
              Add date
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </div>
  );
}
