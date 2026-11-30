'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import styles from '../inspections.module.css';
import { AssigneeField, PlaceAssetFields } from '../place-pickers';

export function StartForm({
  templates,
  places,
  assignees,
  today,
}: {
  templates: { id: string; name: string }[];
  places: { id: string; name: string }[];
  assignees: { id: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const saved = await helpdeskWrite<{ id: string }>('/inspections', {
        templateId: text('templateId'),
        locationId: text('locationId'),
        ...(text('assetId') ? { assetId: text('assetId') } : {}),
        ...(text('assigneeId') ? { assigneeId: text('assigneeId') } : {}),
        ...(text('scheduledOn') ? { scheduledOn: text('scheduledOn') } : {}),
      });
      router.push(`/app/inspections/${saved.id}`);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not start the inspection. Try again.');
      setBusy(false);
    }
  }

  if (!templates.length) {
    return (
      <p className="card card-b muted">
        There are no inspection forms yet. <Link href="/app/inspections/forms/new">Design one first.</Link>
      </p>
    );
  }
  return (
    <form className="card card-b stack g3" onSubmit={submit} aria-label="Start an inspection">
      <Field label="Form" htmlFor="insp-template">
        <select id="insp-template" name="templateId" className={styles.control} required>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </select>
      </Field>
      <PlaceAssetFields idPrefix="insp" places={places} />
      <AssigneeField id="insp-assignee" assignees={assignees} />
      <Field label="Date (optional)" htmlFor="insp-date">
        <TextInput id="insp-date" name="scheduledOn" type="date" min={today} />
      </Field>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Start inspection
        </Button>
      </div>
    </form>
  );
}
