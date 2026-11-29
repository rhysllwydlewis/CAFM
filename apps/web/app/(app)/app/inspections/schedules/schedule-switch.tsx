'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@fmstead/ui';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import type { InspectionScheduleRow } from '@/lib/inspections';

/** Switches a schedule on or off. Schedules are never deleted, so the inspections they raised keep their link. */
export function ScheduleSwitch({ item }: { item: InspectionScheduleRow }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    setBusy(true);
    setError('');
    try {
      await helpdeskWrite(
        `/inspections/schedules/${item.id}`,
        {
          version: item.version,
          name: item.name,
          templateId: item.templateId,
          locationId: item.locationId,
          // The update replaces every field, so what is not sent is cleared.
          ...(item.assetId ? { assetId: item.assetId } : {}),
          ...(item.assigneeId ? { assigneeId: item.assigneeId } : {}),
          unit: item.unit,
          interval: item.interval,
          startOn: item.startOn,
          ...(item.endsOn ? { endsOn: item.endsOn } : {}),
          leadDays: item.leadDays,
          active: !item.active,
        },
        'PUT',
      );
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save. Try again.');
    }
    setBusy(false);
  }
  return (
    <div className="stack g2">
      <Button type="button" onClick={() => void toggle()} disabled={busy}>
        {item.active ? 'Switch off' : 'Switch on'}
      </Button>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
