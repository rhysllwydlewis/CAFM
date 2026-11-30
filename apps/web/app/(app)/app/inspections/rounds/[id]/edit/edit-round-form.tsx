'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import type { RoundSummary } from '@/lib/inspections';
import styles from '../../../inspections.module.css';

type Stop = NonNullable<RoundSummary['checkpoints']>[number];

type Option = { id: string; name: string };

export function EditRoundForm({
  round,
  places,
  assignees,
  assets,
}: {
  round: RoundSummary;
  places: Option[];
  assignees: Option[];
  assets: Option[];
}) {
  const router = useRouter();
  const [stops, setStops] = useState<Stop[]>((round.checkpoints ?? []).filter((s) => s.active));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const change = (index: number, patch: Partial<Stop>) =>
    setStops((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const move = (index: number, by: -1 | 1) =>
    setStops((rows) => {
      const to = index + by;
      if (to < 0 || to >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[to]] = [next[to]!, next[index]!];
      return next;
    });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    if (stops.some((s) => !s.id.startsWith('new-') && !s.label.trim())) {
      setError('Give every stop a label, or remove it. Clearing a label would retire the stop and its printed label.');
      return;
    }
    const kept = stops.filter((s) => s.label.trim());
    if (!kept.length) {
      setError('Keep at least one stop.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await helpdeskWrite(
        `/inspections/rounds/${round.id}`,
        {
          version: round.version,
          name: text('name'),
          locationId: text('locationId'),
          active: data.get('active') === 'on',
          ...(text('description') ? { description: text('description') } : {}),
          ...(text('assigneeId') ? { assigneeId: text('assigneeId') } : {}),
          checkpoints: kept.map((s) => ({
            ...(s.id.startsWith('new-') ? {} : { id: s.id }),
            label: s.label.trim(),
            ...(s.instructions?.trim() ? { instructions: s.instructions.trim() } : {}),
            ...(s.locationId ? { locationId: s.locationId } : {}),
            ...(s.assetId ? { assetId: s.assetId } : {}),
            required: s.required,
          })),
        },
        'PUT',
      );
      router.push(`/app/inspections/rounds/${round.id}`);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save the round. Try again.');
      setBusy(false);
    }
  }

  return (
    <form className="card card-b stack g3" onSubmit={submit} aria-label="Edit building round">
      <Field label="Name" htmlFor="round-name">
        <TextInput id="round-name" name="name" required maxLength={120} defaultValue={round.name} />
      </Field>
      <Field label="Place" htmlFor="round-place">
        <select id="round-place" name="locationId" className={styles.control} required defaultValue={round.locationId}>
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Given to (optional)" htmlFor="round-assignee">
        <select id="round-assignee" name="assigneeId" className={styles.control} defaultValue={round.assigneeId ?? ''}>
          <option value="">Anyone who can walk rounds</option>
          {round.assigneeId && !assignees.some((person) => person.id === round.assigneeId) && (
            <option value={round.assigneeId}>Current assignee (not in this list)</option>
          )}
          {assignees.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Description (optional)" htmlFor="round-description">
        <TextInput id="round-description" name="description" maxLength={500} defaultValue={round.description ?? ''} />
      </Field>
      <label className="row g2">
        <input type="checkbox" name="active" defaultChecked={round.active} /> Round is switched on
      </label>
      <fieldset className="stack g2">
        <legend>Stops, in walking order</legend>
        {stops.map((stop, index) => (
          <div key={stop.id} className="row g2">
            <TextInput
              aria-label={`Stop ${index + 1} label`}
              value={stop.label}
              maxLength={120}
              onChange={(e) => change(index, { label: e.target.value })}
            />
            <label className="row g2">
              <input
                type="checkbox"
                checked={stop.required}
                onChange={(e) => change(index, { required: e.target.checked })}
              />
              Required
            </label>
            <select
              aria-label={`Stop ${index + 1} place`}
              className={styles.control}
              value={stop.locationId ?? ''}
              onChange={(e) => change(index, { locationId: e.target.value || null })}
            >
              <option value="">Round's place</option>
              {places.map((place) => (
                <option key={place.id} value={place.id}>
                  {place.name}
                </option>
              ))}
            </select>
            <select
              aria-label={`Stop ${index + 1} asset`}
              className={styles.control}
              value={stop.assetId ?? ''}
              onChange={(e) => change(index, { assetId: e.target.value || null })}
            >
              <option value="">No asset</option>
              {stop.assetId && !assets.some((asset) => asset.id === stop.assetId) && (
                <option value={stop.assetId}>Current asset (not in this place)</option>
              )}
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                </option>
              ))}
            </select>
            <Button type="button" onClick={() => move(index, -1)} disabled={index === 0}>
              Move stop {index + 1} up
            </Button>
            <Button type="button" onClick={() => move(index, 1)} disabled={index === stops.length - 1}>
              Move stop {index + 1} down
            </Button>
            <Button type="button" onClick={() => setStops((rows) => rows.filter((_, i) => i !== index))}>
              Remove stop {index + 1}
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            onClick={() =>
              setStops((rows) => [
                ...rows,
                {
                  id: `new-${rows.length}-${Date.now()}`,
                  label: '',
                  instructions: null,
                  required: true,
                  active: true,
                },
              ])
            }
          >
            Add a stop
          </Button>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Save round
        </Button>
      </div>
    </form>
  );
}
