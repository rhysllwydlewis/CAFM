import type { Tx } from '@fmstead/db';
import {
  WORK_ORDER_FIELD_STATUSES,
  WORK_ORDER_FINISHED,
  WORK_ORDER_STATUS_LABELS,
  workOrderNextStatuses,
  type WorkOrderStatus,
} from '@fmstead/shared';
import type { StateCategory } from '@fmstead/config-engine';

/** One move a person can make from the job's current state. */
export interface WorkOrderMove {
  status: string;
  label: string;
  requireReason: boolean;
  requiredFields: string[];
}

/** The states a tenant's saved work order workflow defines, or null when it still uses the built-in statuses. */
export interface WorkOrderWorkflow {
  labels: Record<string, string>;
  categories: Record<string, StateCategory>;
  transitions: {
    from: string;
    to: string;
    label: string;
    permissions: string[];
    requireReason: boolean;
    requiredFields: string[];
  }[];
}

export async function loadWorkOrderWorkflow(tx: Tx, tenantId: string): Promise<WorkOrderWorkflow | null> {
  const row = await tx.workflowDefinition.findUnique({
    where: { tenantId_entityType: { tenantId, entityType: 'work_order' } },
    include: { states: true, transitions: true },
  });
  if (!row) return null;
  return {
    labels: Object.fromEntries(row.states.map((s) => [s.key, s.label])),
    categories: Object.fromEntries(row.states.map((s) => [s.key, s.category as StateCategory])),
    transitions: row.transitions.map((t) => ({
      from: t.fromKey,
      to: t.toKey,
      label: t.label,
      permissions: t.permissions,
      requireReason: t.requireReason,
      requiredFields: t.requiredFields,
    })),
  };
}

/** The built-in status whose behaviour (clocks, dates, request sync) a state follows, by its category. */
const CATEGORY_BEHAVIOUR: Record<StateCategory, WorkOrderStatus> = {
  open: 'logged',
  active: 'on_site',
  paused: 'paused',
  done: 'completed',
  cancelled: 'cancelled',
};

/** Built-in keys behave as themselves; a key the tenant added behaves as its category says. */
export function behaviourOf(workflow: WorkOrderWorkflow | null, key: string): WorkOrderStatus {
  if (key in WORK_ORDER_STATUS_LABELS) return key as WorkOrderStatus;
  const category = workflow?.categories[key];
  return category ? CATEGORY_BEHAVIOUR[category] : 'logged';
}

export function workOrderStatusLabel(workflow: WorkOrderWorkflow | null, key: string): string {
  return workflow?.labels[key] ?? WORK_ORDER_STATUS_LABELS[key as WorkOrderStatus] ?? key;
}

/** Where this person can move a job from `current`: the saved workflow's moves, or the built-in ones. */
export function workOrderMoves(
  workflow: WorkOrderWorkflow | null,
  current: string,
  permissions: ReadonlySet<string>,
): WorkOrderMove[] {
  // Jobs saved before the workflow, or in a state it has since dropped, keep the built-in moves so they are never stuck.
  if (!workflow || !(current in workflow.labels)) {
    return workOrderNextStatuses(current as WorkOrderStatus, permissions).map((status) => ({
      status,
      label: WORK_ORDER_STATUS_LABELS[status],
      requireReason: false,
      requiredFields: [],
    }));
  }
  const edit = permissions.has('work_orders.edit');
  const field = edit || permissions.has('work_orders.close');
  return workflow.transitions
    .filter((t) => t.from === current)
    .filter((t) => (t.permissions.length > 0 ? t.permissions.some((key) => permissions.has(key)) : field))
    .map((t) => ({ status: t.to, label: t.label, requireReason: t.requireReason, requiredFields: t.requiredFields }));
}

/**
 * The moves someone doing the job (a contractor, with only the permission to close jobs) may make: the steps of
 * doing the work. A move to a state the organisation added counts by that state's category, so an added "on site"
 * state is a step and an added "verified" state is not.
 */
export function fieldMoves(
  workflow: WorkOrderWorkflow | null,
  current: string,
  permissions: ReadonlySet<string>,
): WorkOrderMove[] {
  return workOrderMoves(workflow, current, permissions).filter((m) =>
    WORK_ORDER_FIELD_STATUSES.includes(behaviourOf(workflow, m.status)),
  );
}

/** The state a new job starts in under the saved workflow. */
export async function initialWorkOrderState(tx: Tx, tenantId: string): Promise<string | null> {
  const state = await tx.workflowState.findFirst({
    where: { tenantId, initial: true, workflow: { entityType: 'work_order' } },
    select: { key: true },
  });
  return state?.key ?? null;
}

/** What the web needs to name statuses and draw the board: null while the built-in statuses are in use. */
export function workOrderWorkflowView(
  workflow: WorkOrderWorkflow | null,
): { labels: Record<string, string>; lanes: { key: string; label: string; category: StateCategory }[] } | null {
  if (!workflow) return null;
  const order: StateCategory[] = ['open', 'active', 'paused', 'done', 'cancelled'];
  const lanes = Object.keys(workflow.labels)
    .map((key) => ({ key, label: workflow.labels[key]!, category: workflow.categories[key]! }))
    .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.label.localeCompare(b.label, 'en-GB'));
  return { labels: workflow.labels, lanes };
}

/**
 * Status keys added by the saved workflow (not built-in ones) whose category is one of `categories`. The built-in
 * statuses keep their own meaning, so only states the organisation added are looked up here.
 */
export function addedStatusKeys(workflow: WorkOrderWorkflow | null, categories: StateCategory[]): string[] {
  if (!workflow) return [];
  return Object.entries(workflow.categories)
    .filter(([key, category]) => !(key in WORK_ORDER_STATUS_LABELS) && categories.includes(category))
    .map(([key]) => key);
}

/**
 * What a phone keeps to follow the saved workflow offline: the names, the categories and every move this person
 * may make, including the built-in moves for jobs still in a state the workflow lacks. Null with no saved workflow.
 */
export function mobileWorkflowView(
  workflow: WorkOrderWorkflow | null,
  permissions: ReadonlySet<string>,
): {
  labels: Record<string, string>;
  categories: Record<string, StateCategory>;
  moves: { from: string; to: string; label: string; requireReason: boolean }[];
} | null {
  if (!workflow) return null;
  const keys = [...new Set([...Object.keys(workflow.labels), ...Object.keys(WORK_ORDER_STATUS_LABELS)])];
  const moves = keys.flatMap((from) =>
    workOrderMoves(workflow, from, permissions).map((m) => ({
      from,
      to: m.status,
      label: m.label,
      requireReason: m.requireReason,
    })),
  );
  return { labels: workflow.labels, categories: workflow.categories, moves };
}

/**
 * Status keys that mean a job is finished: the built-in finished ones plus any done or cancelled state the saved
 * workflow adds. Use it wherever open jobs are counted so added states are treated by their category.
 */
export async function finishedStatusKeys(tx: Tx, tenantId: string): Promise<string[]> {
  const workflow = await loadWorkOrderWorkflow(tx, tenantId);
  return [...WORK_ORDER_FINISHED, ...addedStatusKeys(workflow, ['done', 'cancelled'])];
}
