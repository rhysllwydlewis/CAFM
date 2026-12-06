'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@fmstead/ui';
import type { RequestSummary } from '@fmstead/shared';
import { PriorityBadge } from '../work-orders/work-order-parts';
import { RequestSla, statusName } from './request-table';
import styles from './helpdesk.module.css';

type Lane = { title: string; statuses: string[] };

/** The organisation's saved workflow, as the queue-filters call describes it. */
export type WorkflowView = {
  labels: Record<string, string>;
  lanes: { key: string; label: string; category: string }[];
};

const BUILT_IN_LANES: Lane[] = [
  { title: 'New', statuses: ['new'] },
  { title: 'Assigned', statuses: ['assigned'] },
  { title: 'In progress', statuses: ['in_progress'] },
  { title: 'Completed', statuses: ['completed'] },
  { title: 'Closed or rejected', statuses: ['closed', 'rejected', 'merged'] },
];

/** One lane for each state of the saved workflow, or the built-in lanes. A status outside both gets an "Other" lane. */
function lanesFor(workflow: WorkflowView | null, items: RequestSummary[]): Lane[] {
  const lanes = workflow ? workflow.lanes.map(({ key, label }) => ({ title: label, statuses: [key] })) : BUILT_IN_LANES;
  const known = new Set(lanes.flatMap((lane) => lane.statuses));
  const other = [...new Set(items.map((item) => item.status as string).filter((status) => !known.has(status)))];
  return other.length ? [...lanes, { title: 'Other', statuses: other }] : lanes;
}

/**
 * The requests board: one lane for each stage of a request. It is for reading the queue at a glance. A request
 * changes stage on its own page, where a rejection can be explained, or through the bulk actions on the list.
 */
export function RequestBoard({
  items,
  now,
  workflow = null,
}: {
  items: RequestSummary[];
  now: number;
  workflow?: WorkflowView | null;
}) {
  // Response deadlines keep counting while the board stays open, as they do on the list.
  const [clock, setClock] = useState(now);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className={styles.board} role="group" aria-label="Request board">
      {lanesFor(workflow, items).map(({ title, statuses }) => {
        const cards = items.filter(({ status }) => statuses.includes(status));
        return (
          <section key={title} className={styles.lane} aria-label={title}>
            <h2 className={'card-t ' + styles.laneHead}>
              {title}
              <span className="badge">{cards.length}</span>
            </h2>
            {cards.length ? (
              <ul className={styles.cards}>
                {cards.map((item) => (
                  <li key={item.id} className={styles.card}>
                    <div className="row between g2">
                      <Link className="ref" href={'/app/helpdesk/' + item.id}>
                        {item.number}
                      </Link>
                      <PriorityBadge priority={item.priority} />
                    </div>
                    <Link className="medium" href={'/app/helpdesk/' + item.id}>
                      {item.title}
                    </Link>
                    <div className="sm muted">{item.location.name}</div>
                    <div className="row between g2">
                      <RequestSla item={item} now={clock} />
                      <span className="sm">{item.assigneeName ?? 'Unassigned'}</span>
                    </div>
                    {statuses.length > 1 && (
                      <span className="sm muted">{statusName(item.status, workflow?.labels)}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sm muted">
                <Icon name="helpdesk" size={14} /> Nothing here.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
