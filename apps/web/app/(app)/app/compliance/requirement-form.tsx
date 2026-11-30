'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './compliance.module.css';

interface Props {
  types: { id: string; name: string; appliesTo: string }[];
  places: { id: string; name: string }[];
  assets: { id: string; name: string; locationId: string }[];
  people: { id: string; name: string; role: string }[];
}

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim() || null;

/** Adds a check to the register: which type, where, and optionally which asset. */
export function RequirementForm({ types, places, assets, people }: Props) {
  const router = useRouter();
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [locationId, setLocationId] = useState('');
  const [na, setNa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const forAsset = types.find((t) => t.id === typeId)?.appliesTo === 'asset';
  const here = assets.filter((a) => a.locationId === locationId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    let response: Response;
    try {
      response = await fetch('/api/compliance/requirements', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          typeId,
          locationId,
          assetId: forAsset ? text(data, 'assetId') : null,
          responsibleId: text(data, 'responsibleId'),
          contractorName: text(data, 'contractorName'),
          firstDueOn: text(data, 'firstDueOn'),
          notes: text(data, 'notes'),
          notApplicable: na,
          notApplicableWhy: na ? text(data, 'why') : null,
        }),
      });
    } catch {
      setBusy(false);
      return setProblem('Could not save. Check your connection and try again.');
    }
    setBusy(false);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      return setProblem(typeof body?.message === 'string' ? body.message : 'Could not save. Try again.');
    }
    const created = (await response.json()) as { id: string };
    router.push(`/app/compliance/${created.id}`);
  }

  return (
    <form className="card-b stack g3" onSubmit={(event) => void submit(event)} aria-label="Add a requirement">
      <div className={styles.form}>
        <label className="field">
          <span className="label">Check</span>
          <select className={styles.control} value={typeId} onChange={(e) => setTypeId(e.target.value)} required>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Place</span>
          <select
            className={styles.control}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            required
          >
            <option value="">Choose a place</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {forAsset && (
          <label className="field" key={locationId}>
            <span className="label">Asset</span>
            <select className={styles.control} name="assetId" required>
              <option value="">Choose an asset</option>
              {here.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="label">Responsible person</span>
          <select className={styles.control} name="responsibleId">
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.role})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Contractor</span>
          <input className={styles.control} name="contractorName" maxLength={120} />
        </label>
        <label className="field">
          <span className="label">First due on</span>
          <input className={styles.control} type="date" name="firstDueOn" />
        </label>
        <label className="field">
          <span className="label">Notes</span>
          <input className={styles.control} name="notes" maxLength={2000} />
        </label>
      </div>
      {places.length === 0 && (
        <p className="sm field-error" role="alert">
          No places to choose from. Adding a requirement needs permission to see places.
        </p>
      )}
      {forAsset && locationId && here.length === 0 && (
        <p className="sm muted">No assets to choose at that place, so this check cannot be added there yet.</p>
      )}
      {(places.length >= 100 || assets.length >= 100) && (
        <p className="sm muted">Only the first 100 places and assets are listed.</p>
      )}
      <label className="row g2">
        <input type="checkbox" checked={na} onChange={(e) => setNa(e.target.checked)} />
        <span>This check does not apply here</span>
      </label>
      {na && (
        <label className="field">
          <span className="label">Why it does not apply</span>
          <input className={styles.control} name="why" maxLength={500} required />
        </label>
      )}
      <div className="row g2">
        <Button type="submit" disabled={busy}>
          Add requirement
        </Button>
        {problem && (
          <span className="sm field-error" role="alert">
            {problem}
          </span>
        )}
      </div>
    </form>
  );
}
