import { REQUEST_STATUS_LABELS, REQUEST_TRANSITIONS, type RequestStatus } from './helpdesk';
import {
  WORK_ORDER_STATUSES,
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_TRANSITIONS,
  type WorkOrderStatus,
} from './work-orders';

/** Record types whose statuses an organisation can change. */
export type BuiltInWorkflowType = 'request' | 'work_order';
export type BuiltInStateCategory = 'open' | 'active' | 'paused' | 'done' | 'cancelled';

/** A workflow as the builder screen edits it. The same shape the workflow API saves. */
export interface BuiltInWorkflow {
  entityType: BuiltInWorkflowType;
  name: string;
  states: { key: string; label: string; category: BuiltInStateCategory; initial: boolean; position: number }[];
  transitions: {
    from: string;
    to: string;
    label: string;
    permissions: string[];
    requiredFields: string[];
    requireReason: boolean;
  }[];
}

const WORK_ORDER_CATEGORIES: Record<WorkOrderStatus, BuiltInStateCategory> = {
  logged: 'open',
  assigned: 'open',
  accepted: 'active',
  travelling: 'active',
  on_site: 'active',
  paused: 'paused',
  completed: 'done',
  verified: 'done',
  closed: 'done',
  cancelled: 'cancelled',
};

const REQUEST_CATEGORIES: Partial<Record<RequestStatus, BuiltInStateCategory>> = {
  new: 'open',
  assigned: 'open',
  in_progress: 'active',
  completed: 'done',
  closed: 'done',
  rejected: 'cancelled',
};

/**
 * The built-in moves, plus the steps of doing the work from "logged". Under a saved workflow, assigning someone leaves
 * the job where it is, so the person doing the job must be able to start it from there.
 */
const WORK_ORDER_TRANSITIONS_WITH_FIELD_START = WORK_ORDER_STATUSES.map(
  (from) =>
    [
      from,
      from === 'logged'
        ? [...WORK_ORDER_TRANSITIONS.logged, 'accepted', 'travelling', 'on_site', 'paused']
        : WORK_ORDER_TRANSITIONS[from],
    ] as [WorkOrderStatus, readonly WorkOrderStatus[]],
);

/** Who may make a built-in work order move: supervisors for what follows the work, anyone doing the job otherwise. */
function workOrderMovePermissions(from: WorkOrderStatus, to: WorkOrderStatus): string[] {
  const supervisor =
    to === 'logged' ||
    to === 'assigned' ||
    to === 'verified' ||
    to === 'closed' ||
    to === 'cancelled' ||
    from === 'completed' ||
    from === 'verified';
  return supervisor ? ['work_orders.edit'] : ['work_orders.edit', 'work_orders.close'];
}

/**
 * The statuses an organisation has until it saves its own workflow, written as a workflow so the builder can start
 * from them. Saving it unchanged keeps today's behaviour.
 */
export function builtInWorkflow(entityType: BuiltInWorkflowType): BuiltInWorkflow {
  if (entityType === 'work_order') {
    return {
      entityType,
      name: 'Work order statuses',
      states: WORK_ORDER_STATUSES.map((key, position) => ({
        key,
        label: WORK_ORDER_STATUS_LABELS[key],
        category: WORK_ORDER_CATEGORIES[key],
        initial: key === 'logged',
        position,
      })),
      transitions: [...WORK_ORDER_TRANSITIONS_WITH_FIELD_START].flatMap(([from, targets]) =>
        targets.map((to) => ({
          from,
          to,
          label: WORK_ORDER_STATUS_LABELS[to],
          permissions: workOrderMovePermissions(from, to),
          requiredFields: [],
          requireReason: false,
        })),
      ),
    };
  }
  const keys = (Object.keys(REQUEST_CATEGORIES) as RequestStatus[]).filter((key) => key in REQUEST_CATEGORIES);
  return {
    entityType,
    name: 'Request statuses',
    states: keys.map((key, position) => ({
      key,
      label: REQUEST_STATUS_LABELS[key],
      category: REQUEST_CATEGORIES[key]!,
      initial: key === 'new',
      position,
    })),
    transitions: keys.flatMap((from) =>
      (REQUEST_TRANSITIONS[from] ?? []).map((to) => ({
        from,
        to,
        label: REQUEST_STATUS_LABELS[to],
        permissions: [],
        requiredFields: [],
        requireReason: to === 'rejected',
      })),
    ),
  };
}
