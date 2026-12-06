import type { Tx } from '@fmstead/db';
import {
  acceptsRequestComments,
  REQUEST_STATUS_LABELS,
  REQUEST_TRANSITIONS,
  type RequestStatus,
} from '@fmstead/shared';
import type { StateCategory } from '@fmstead/config-engine';

/** One move a person can make from the request's current state. */
export interface RequestMove {
  status: string;
  label: string;
  requireReason: boolean;
  requiredFields: string[];
}

/** The states a tenant's saved request workflow defines, or null when it still uses the built-in statuses. */
export interface RequestWorkflow {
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

export async function loadRequestWorkflow(tx: Tx, tenantId: string): Promise<RequestWorkflow | null> {
  const row = await tx.workflowDefinition.findUnique({
    where: { tenantId_entityType: { tenantId, entityType: 'request' } },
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

/** The built-in status whose behaviour (rating, notices, closed or open) a state follows, by its category. */
const CATEGORY_BEHAVIOUR: Record<StateCategory, RequestStatus> = {
  open: 'new',
  active: 'in_progress',
  paused: 'in_progress',
  done: 'completed',
  cancelled: 'rejected',
};

/** Built-in keys behave as themselves; a key the tenant added behaves as its category says. */
export function requestBehaviourOf(workflow: RequestWorkflow | null, key: string): RequestStatus {
  if (key in REQUEST_STATUS_LABELS) return key as RequestStatus;
  const category = workflow?.categories[key];
  return category ? CATEGORY_BEHAVIOUR[category] : 'new';
}

export function requestStatusLabel(workflow: RequestWorkflow | null, key: string): string {
  return workflow?.labels[key] ?? REQUEST_STATUS_LABELS[key as RequestStatus] ?? key;
}

/** Where this person can move a request from `current`: the saved workflow's moves, or the built-in ones. */
export function requestMoves(
  workflow: RequestWorkflow | null,
  current: string,
  permissions: ReadonlySet<string>,
): RequestMove[] {
  // Requests saved before the workflow, or in a state it has since dropped, keep the built-in moves so they are never stuck.
  if (!workflow || !(current in workflow.labels)) {
    if (!permissions.has('requests.manage')) return [];
    // A custom state the workflow has since dropped gets the moves of a new request, so it can be recovered.
    const builtIn =
      REQUEST_TRANSITIONS[current as RequestStatus] ??
      (current in REQUEST_STATUS_LABELS ? [] : REQUEST_TRANSITIONS.new);
    return (builtIn ?? []).map((status) => ({
      status,
      label: REQUEST_STATUS_LABELS[status],
      requireReason: status === 'rejected',
      requiredFields: [],
    }));
  }
  const manage = permissions.has('requests.manage');
  return workflow.transitions
    .filter((t) => t.from === current)
    .filter((t) => (t.permissions.length > 0 ? t.permissions.some((key) => permissions.has(key)) : manage))
    .map((t) => ({ status: t.to, label: t.label, requireReason: t.requireReason, requiredFields: t.requiredFields }));
}

/** The statuses a bulk change can choose from: every state a move leads to, or the four built-in ones. */
export function bulkRequestStatuses(workflow: RequestWorkflow | null): Omit<RequestMove, 'requiredFields'>[] {
  if (!workflow) {
    return (['in_progress', 'completed', 'closed', 'rejected'] as const).map((status) => ({
      status,
      label: REQUEST_STATUS_LABELS[status],
      requireReason: status === 'rejected',
    }));
  }
  const seen = new Map<string, Omit<RequestMove, 'requiredFields'>>();
  for (const t of workflow.transitions) {
    const known = seen.get(t.to);
    seen.set(t.to, {
      status: t.to,
      label: workflow.labels[t.to] ?? t.label,
      requireReason: (known?.requireReason ?? false) || t.requireReason,
    });
  }
  // Requests in a state the workflow does not have keep the built-in moves, so those destinations stay on offer.
  for (const status of ['in_progress', 'completed', 'closed', 'rejected'] as const) {
    if (!seen.has(status))
      seen.set(status, { status, label: REQUEST_STATUS_LABELS[status], requireReason: status === 'rejected' });
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, 'en-GB'));
}

/** What the web needs to draw the board and name statuses: null while the built-in statuses are in use. */
export function requestWorkflowView(
  workflow: RequestWorkflow | null,
): { labels: Record<string, string>; lanes: { key: string; label: string; category: StateCategory }[] } | null {
  if (!workflow) return null;
  const order: StateCategory[] = ['open', 'active', 'paused', 'done', 'cancelled'];
  const lanes = Object.keys(workflow.labels)
    .map((key) => ({ key, label: workflow.labels[key]!, category: workflow.categories[key]! }))
    .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.label.localeCompare(b.label, 'en-GB'));
  return { labels: workflow.labels, lanes };
}

/** Status keys that count as finished: the built-in ones plus any state the workflow puts in done or cancelled. */
export function finishedRequestKeys(workflow: RequestWorkflow | null, builtIn: readonly string[]): string[] {
  if (!workflow) return [...builtIn];
  const extra = Object.entries(workflow.categories)
    .filter(([key, category]) => !(key in REQUEST_STATUS_LABELS) && (category === 'done' || category === 'cancelled'))
    .map(([key]) => key);
  return [...builtIn, ...extra];
}

/** The state a new request starts in under the saved workflow. */
export async function initialRequestState(tx: Tx, tenantId: string): Promise<string | null> {
  const state = await tx.workflowState.findFirst({
    where: { tenantId, initial: true, workflow: { entityType: 'request' } },
    select: { key: true },
  });
  return state?.key ?? null;
}

/**
 * The state a request moves to when its jobs finish ('completed') or one is reopened ('in_progress'), under the
 * saved workflow: the built-in key if the workflow has it, else the first state of that kind.
 */
export function stateForSync(workflow: RequestWorkflow | null, want: 'completed' | 'in_progress'): string {
  if (!workflow || want in workflow.labels) return want;
  const category: StateCategory = want === 'completed' ? 'done' : 'active';
  return Object.entries(workflow.categories).find(([, c]) => c === category)?.[0] ?? want;
}

/** Whether comments, photos and email replies can still be added to a request in this status, by the behaviour its state follows. */
export async function requestAcceptsComments(tx: Tx, tenantId: string, status: string): Promise<boolean> {
  const workflow = await loadRequestWorkflow(tx, tenantId);
  return acceptsRequestComments(requestBehaviourOf(workflow, status));
}
