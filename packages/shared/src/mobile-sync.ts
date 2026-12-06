import { WORK_ORDER_STATUS_LABELS, type WorkOrderSummary } from './work-orders';

/** A job as the work pack sends it (the work order summary, plus what is needed to do the job offline). */
export type MobilePackJob = WorkOrderSummary & {
  version: number;
  description: string | null;
  scheduledFor: string | null;
  accessNotes: string | null;
  assetDetail: {
    make: string | null;
    model: string | null;
    serial: string | null;
    /** The asset's active label tags: a printed QR holds the tag id, a barcode its code. */
    tags?: { id: string; code: string }[];
    /** Empty when the person may not record readings. `rolloverAt` is the value the meter wraps at. */
    meters?: { id: string; name: string; unit: string; rolloverAt: string | null }[];
  } | null;
  checklists: unknown[];
};

/** The organisation's saved work order workflow as a phone keeps it: names, categories and the moves this person may make. */
export type MobileWorkflow = {
  labels: Record<string, string>;
  categories: Record<string, 'open' | 'active' | 'paused' | 'done' | 'cancelled'>;
  moves: { from: string; to: string; label: string; requireReason: boolean }[];
};

/** `workflow` is null while the built-in statuses are in use. */
export type MobileWorkPack = {
  syncToken: string;
  generatedAt: string;
  limit: number;
  workflow?: MobileWorkflow | null;
  jobs: MobilePackJob[];
};
export type MobileChanges = {
  syncToken: string;
  generatedAt: string;
  workflow?: MobileWorkflow | null;
  jobs: MobilePackJob[];
  jobIds: string[];
};

/** The name of a status: the workflow's own, else the built-in one. */
export function mobileStatusLabel(workflow: MobileWorkflow | null | undefined, status: string): string {
  return (
    workflow?.labels[status] ?? WORK_ORDER_STATUS_LABELS[status as keyof typeof WORK_ORDER_STATUS_LABELS] ?? status
  );
}

/**
 * Whether the saved workflow adds this status as a done or cancelled state, so the job has no fix countdown.
 * Built-in statuses keep their own meaning whatever category the workflow gives them.
 */
export function isEndedState(workflow: MobileWorkflow | null | undefined, status: string): boolean {
  if (status in WORK_ORDER_STATUS_LABELS) return false;
  const category = workflow?.categories[status];
  return category === 'done' || category === 'cancelled';
}

/** The moves available from a status under the saved workflow. Empty without one: the phone then uses its built-in buttons. */
export function mobileMovesFrom(workflow: MobileWorkflow | null | undefined, status: string): MobileWorkflow['moves'] {
  return workflow ? workflow.moves.filter((move) => move.from === status) : [];
}

/**
 * Applies a changes response to the jobs held on the phone. Changed jobs replace (or add to) the held ones,
 * and any held job that is not in `jobIds` is dropped: it was closed, cancelled or reassigned.
 * Returns the jobs in the order the server listed them in `jobIds`, so the phone shows priority order.
 */
export function applyMobileChanges(held: MobilePackJob[], changes: MobileChanges): MobilePackJob[] {
  const byId = new Map(held.map((job) => [job.id, job]));
  for (const job of changes.jobs) byId.set(job.id, job);
  return changes.jobIds.flatMap((id) => {
    const job = byId.get(id);
    return job ? [job] : [];
  });
}

/**
 * Job ids the server says the person holds that the phone has no job for after a merge. This happens when a
 * capped list moves an unchanged job into it. The phone then fetches the whole work pack instead of
 * saving a sync token that would hide the job.
 */
export function missingMobileJobIds(held: MobilePackJob[], changes: MobileChanges): string[] {
  const known = new Set([...held.map((job) => job.id), ...changes.jobs.map((job) => job.id)]);
  return changes.jobIds.filter((id) => !known.has(id));
}
