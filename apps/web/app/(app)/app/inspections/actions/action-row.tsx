'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { INSPECTION_ACTION_STATUSES } from '@fmstead/shared';
import { helpdeskWrite } from '@/lib/helpdesk-client';
import type { InspectionActionRow } from '@/lib/inspections';
import { ACTION_STATUS_LABELS, PRIORITY_LABELS, priorityBadge } from '@/lib/inspections-format';
import { longDay } from '@/lib/ppm-format';
import styles from '../inspections.module.css';

/** One action. Closing it (done or cancelled) asks for an optional note, then saves. */
export function ActionRow({ item, canWork }: { item: InspectionActionRow; canWork: boolean }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const closed = item.status === 'done' || item.status === 'cancelled';

  async function change(status: string) {
    setBusy(true);
    setError('');
    try {
      let closedNote: string | null = null;
      if (status === 'done' || status === 'cancelled') {
        const answer = window.prompt('Add a closing note (optional)', item.closedNote ?? '');
        if (answer === null) {
          // Cancelling the prompt means "don't close it".
          setBusy(false);
          return;
        }
        closedNote = answer.trim() || null;
      }
      await helpdeskWrite(
        `/inspections/actions/${item.id}`,
        { version: item.version, status, ...(closedNote !== null ? { closedNote } : {}) },
        'PUT',
      );
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save. Try again.');
    }
    setBusy(false);
  }

  return (
    <tr>
      <td>
        {item.title}
        {item.closedNote && <div className="muted">{item.closedNote}</div>}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
      </td>
      <td>
        <Link href={`/app/inspections/${item.inspectionId}`}>{item.inspectionNumber}</Link>
        <div className="muted">{item.locationName}</div>
      </td>
      <td>
        <span className={'badge ' + priorityBadge(item.priority)}>{PRIORITY_LABELS[item.priority]}</span>
      </td>
      <td>{longDay(item.dueOn)}</td>
      <td>{item.assigneeName ?? 'Unassigned'}</td>
      <td>
        {canWork && !closed ? (
          <select
            aria-label={`Status of ${item.title}`}
            className={styles.control}
            value={item.status}
            disabled={busy}
            onChange={(event) => void change(event.target.value)}
          >
            {INSPECTION_ACTION_STATUSES.map((key) => (
              <option key={key} value={key}>
                {ACTION_STATUS_LABELS[key]}
              </option>
            ))}
          </select>
        ) : (
          ACTION_STATUS_LABELS[item.status]
        )}
      </td>
    </tr>
  );
}
