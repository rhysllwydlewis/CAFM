'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import styles from '../../inspections.module.css';

export function RoundForm({
  places,
  assignees,
}: {
  places: { id: string; name: string }[];
  assignees: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const stops = text('stops')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (!stops.length) {
      setError('Add at least one stop.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const saved = await helpdeskWrite<{ id: string }>('/inspections/rounds', {
        name: text('name'),
        locationId: text('locationId'),
        ...(text('description') ? { description: text('description') } : {}),
        ...(text('assigneeId') ? { assigneeId: text('assigneeId') } : {}),
        checkpoints: stops.map((label) => ({ label, required: true })),
      });
      router.push(`/app/inspections/rounds/${saved.id}`);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not add the round. Try again.');
      setBusy(false);
    }
  }

  return (
    <form className="card card-b stack g3" onSubmit={submit} aria-label="Add a building round">
      <Field label="Name" htmlFor="round-name">
        <TextInput id="round-name" name="name" required maxLength={120} />
      </Field>
      <Field label="Place" htmlFor="round-place">
        <select id="round-place" name="locationId" className={styles.control} required>
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Given to (optional)" htmlFor="round-assignee">
        <select id="round-assignee" name="assigneeId" className={styles.control} defaultValue="">
          <option value="">Anyone who can walk rounds</option>
          {assignees.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Description (optional)" htmlFor="round-description">
        <TextInput id="round-description" name="description" maxLength={500} />
      </Field>
      <Field label="Stops, one per line" htmlFor="round-stops">
        <textarea id="round-stops" name="stops" className={styles.textarea} required />
      </Field>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Add round
        </Button>
      </div>
    </form>
  );
}
