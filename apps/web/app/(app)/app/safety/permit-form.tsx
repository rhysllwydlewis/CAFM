'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { PERMIT_TYPE_LABELS, PERMIT_TYPES } from '@fmstead/shared';
import { Button } from '@fmstead/ui';
import styles from './safety.module.css';

type Choice = { id: string; name: string };

export function PermitForm({ places, ramsChoices }: { places: Choice[]; ramsChoices: Choice[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [type, setType] = useState<string>(PERMIT_TYPES[0]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    // The date inputs give local time; the API wants an instant.
    const instant = (key: string) => {
      const value = new Date(text(key));
      return Number.isNaN(value.getTime()) ? '' : value.toISOString();
    };
    setBusy(true);
    setProblem('');
    let response: Response;
    try {
      response = await fetch('/api/permits', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type,
          title: text('title'),
          scope: text('scope'),
          locationId: text('locationId'),
          ramsId: text('ramsId') || null,
          receiverName: text('receiverName'),
          controls: text('controls').split('\n'),
          validFrom: instant('validFrom'),
          validUntil: instant('validUntil'),
          fireWatchMinutes: type === 'hot_works' && text('fireWatch') ? Number(text('fireWatch')) : null,
        }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = body?.message;
      return setProblem(Array.isArray(message) ? message.join(' ') : (message ?? 'Could not save. Try again.'));
    }
    router.push(`/app/safety/permits/${body.id}`);
  }

  return (
    <form className="card card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Request a permit">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Type of work</span>
          <select className={styles.control} value={type} onChange={(e) => setType(e.target.value)}>
            {PERMIT_TYPES.map((key) => (
              <option key={key} value={key}>
                {PERMIT_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Title</span>
          <input className={styles.control} name="title" required maxLength={200} />
        </label>
        <label className="field">
          <span className="label">Place</span>
          <select className={styles.control} name="locationId" required defaultValue="">
            <option value="" disabled>
              Choose a place
            </option>
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Receiver (who does the work)</span>
          <input className={styles.control} name="receiverName" required maxLength={200} />
        </label>
        <label className="field">
          <span className="label">Starts</span>
          <input className={styles.control} type="datetime-local" name="validFrom" required />
        </label>
        <label className="field">
          <span className="label">Ends (24 hours at most)</span>
          <input className={styles.control} type="datetime-local" name="validUntil" required />
        </label>
        <label className="field">
          <span className="label">RAMS</span>
          <select className={styles.control} name="ramsId" defaultValue="">
            <option value="">None</option>
            {ramsChoices.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        {type === 'hot_works' && (
          <label className="field">
            <span className="label">Fire watch after the work (minutes)</span>
            <input className={styles.control} name="fireWatch" type="number" min={0} max={480} placeholder="60" />
          </label>
        )}
      </div>
      <label className="field">
        <span className="label">The work</span>
        <textarea className={styles.control} name="scope" required maxLength={2000} rows={3} />
      </label>
      <label className="field">
        <span className="label">Controls that must be in place (one per line)</span>
        <textarea className={styles.control} name="controls" required rows={4} />
      </label>
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Request permit
        </Button>
      </div>
      {problem && (
        <p role="alert" className="sm" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
    </form>
  );
}
