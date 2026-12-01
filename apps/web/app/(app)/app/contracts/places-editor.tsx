'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import styles from './contracts.module.css';

/** The places a contract covers. Each covers everything inside it. */
export function PlacesEditor({
  id,
  version,
  places,
  chosen,
}: {
  id: string;
  version: number;
  places: { id: string; name: string; kind: string }[];
  chosen: { id: string; name: string; kind: string }[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(new Set(chosen.map((place) => place.id)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // A place already on the contract stays in the list even when it is past the first page of places.
  const shown = [...places, ...chosen.filter((place) => !places.some((one) => one.id === place.id))];

  function toggle(placeId: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(placeId);
      else next.delete(placeId);
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    let response: Response;
    try {
      response = await fetch(`/api/contracts/${id}/locations`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, locationIds: [...selected] }),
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
    router.push(`/app/contracts/${id}`);
    router.refresh();
  }

  return (
    <form className="card-b stack g4" onSubmit={(event) => void submit(event)} aria-label="Places covered">
      {shown.length === 0 ? (
        <p className="muted">There are no places to choose from.</p>
      ) : (
        <div className={styles.places} role="group" aria-label="Places">
          {shown.map((place) => (
            <label className="row g2" key={place.id}>
              <input
                type="checkbox"
                checked={selected.has(place.id)}
                onChange={(e) => toggle(place.id, e.target.checked)}
              />
              <span>
                {place.name} <span className="sm muted">({place.kind})</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <p className="sm muted">
        {selected.size} {selected.size === 1 ? 'place' : 'places'} chosen. A client contract’s service levels apply to
        jobs at these places and everything inside them.
      </p>
      {problem && (
        <p className="sm" role="alert" style={{ color: 'var(--danger-text)' }}>
          {problem}
        </p>
      )}
      <div className="row g2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save places'}
        </Button>
        <Button variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
