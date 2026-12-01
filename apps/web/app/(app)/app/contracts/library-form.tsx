'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { SOR_SOURCE_LABELS, SOR_SOURCES, type SorSource } from '@fmstead/shared';
import styles from './contracts.module.css';

/** Adds a schedule of rates, or changes one's details. */
export function LibraryForm({
  existing,
}: {
  existing?: {
    id: string;
    version: number;
    name: string;
    source: SorSource;
    edition: string | null;
    currency: string;
    description: string | null;
    active: boolean;
    hasRates: boolean;
  };
}) {
  const router = useRouter();
  const [name, setName] = useState(existing?.name ?? '');
  const [source, setSource] = useState<SorSource>(existing?.source ?? 'custom');
  const [edition, setEdition] = useState(existing?.edition ?? '');
  const [currency, setCurrency] = useState(existing?.currency ?? 'GBP');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(existing ? `/api/sor/libraries/${existing.id}` : '/api/sor/libraries', {
        method: existing ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(existing ? { version: existing.version, active } : {}),
          name: name.trim(),
          source,
          edition: edition.trim() || null,
          currency: currency.trim().toUpperCase(),
          description: description.trim() || null,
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
    router.push(`/app/contracts/rates/${body.id}`);
    router.refresh();
  }

  return (
    <form
      className="card-b stack g3"
      onSubmit={(event) => void submit(event)}
      aria-label={existing ? 'Schedule details' : 'Add a schedule of rates'}
    >
      <div className={styles.form}>
        <label className="field">
          <span className="label">Name</span>
          <input
            className={styles.control}
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Where the rates come from</span>
          <select className={styles.control} value={source} onChange={(e) => setSource(e.target.value as SorSource)}>
            {SOR_SOURCES.map((key) => (
              <option key={key} value={key}>
                {SOR_SOURCE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Edition</span>
          <input
            className={styles.control}
            maxLength={60}
            value={edition}
            onChange={(e) => setEdition(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="label">Currency</span>
          <input
            className={styles.control}
            maxLength={3}
            value={currency}
            disabled={!!existing?.hasRates}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          />
        </label>
      </div>
      <label className="field">
        <span className="label">Notes</span>
        <textarea
          className={styles.textarea}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {existing && (
        <label className="row g2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>In use (clear to retire it)</span>
        </label>
      )}
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : existing ? 'Save schedule' : 'Add schedule'}
        </Button>
      </div>
    </form>
  );
}
