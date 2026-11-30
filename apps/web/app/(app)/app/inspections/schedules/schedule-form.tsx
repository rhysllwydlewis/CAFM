'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, TextInput } from '@fmstead/ui';
import { INSPECTION_SCHEDULE_UNITS } from '@fmstead/shared';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import styles from '../inspections.module.css';
import { AssigneeField, PlaceAssetFields } from '../place-pickers';

export function ScheduleForm({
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
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    setBusy(true);
    setError('');
    try {
      await helpdeskWrite('/inspections/schedules', {
        name: text('name'),
        templateId: text('templateId'),
        locationId: text('locationId'),
        ...(text('assetId') ? { assetId: text('assetId') } : {}),
        ...(text('assigneeId') ? { assigneeId: text('assigneeId') } : {}),
        unit: text('unit'),
        interval: Number(text('interval')),
        startOn: text('startOn'),
        ...(text('endsOn') ? { endsOn: text('endsOn') } : {}),
        leadDays: Number(text('leadDays')),
      });
      form.reset();
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not add the schedule. Try again.');
    }
    setBusy(false);
  }

  if (!templates.length) return <p className="card card-b muted">Design an inspection form before scheduling one.</p>;
  return (
    <form className="card card-b stack g3" onSubmit={submit} aria-label="Add a schedule">
      <h2>Add a schedule</h2>
      <Field label="Name" htmlFor="sch-name">
        <TextInput id="sch-name" name="name" required maxLength={120} />
      </Field>
      <Field label="Form" htmlFor="sch-template">
        <select id="sch-template" name="templateId" className={styles.control} required>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </select>
      </Field>
      <PlaceAssetFields idPrefix="sch" places={places} />
      <AssigneeField id="sch-assignee" assignees={assignees} />
      <div className={styles.answers}>
        <Field label="Repeat every" htmlFor="sch-interval">
          <TextInput id="sch-interval" name="interval" type="number" min={1} max={365} defaultValue={1} required />
        </Field>
        <Field label="Unit" htmlFor="sch-unit">
          <select id="sch-unit" name="unit" className={styles.control} defaultValue="month">
            {INSPECTION_SCHEDULE_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}s
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="First due day" htmlFor="sch-start">
        <TextInput id="sch-start" name="startOn" type="date" min={today} defaultValue={today} required />
      </Field>
      <Field label="Last due day (optional)" htmlFor="sch-end">
        <TextInput id="sch-end" name="endsOn" type="date" />
      </Field>
      <Field label="Raise it this many days ahead" htmlFor="sch-lead">
        <TextInput id="sch-lead" name="leadDays" type="number" min={0} max={90} defaultValue={7} required />
      </Field>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          Add schedule
        </Button>
      </div>
    </form>
  );
}
