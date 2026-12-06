import { z } from 'zod';

/** Record types that can have a configurable workflow (doc 02 § 0). */
export const WORKFLOW_ENTITY_TYPES = ['request', 'work_order'] as const;
export type WorkflowEntityType = (typeof WORKFLOW_ENTITY_TYPES)[number];

/** The broad meaning of a state, so reports and SLA clocks work whatever a tenant calls its states. */
export const STATE_CATEGORIES = ['open', 'active', 'paused', 'done', 'cancelled'] as const;
export type StateCategory = (typeof STATE_CATEGORIES)[number];

const key = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[a-z][a-z0-9_]*$/, 'Use lower-case letters, numbers and underscores, starting with a letter.');

export const workflowStateInput = z.object({
  key,
  label: z.string().trim().min(1).max(60),
  category: z.enum(STATE_CATEGORIES),
  initial: z.boolean().default(false),
  position: z.number().int().min(0).max(1000).default(0),
});

export const workflowTransitionInput = z.object({
  from: key,
  to: key,
  label: z.string().trim().min(1).max(60),
  /** Permission keys, any one of which allows the move. Empty means anyone who can edit the record. */
  permissions: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  /** Field keys that must have a value before the move. */
  requiredFields: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  requireReason: z.boolean().default(false),
});

export const workflowInput = z.object({
  entityType: z.enum(WORKFLOW_ENTITY_TYPES),
  name: z.string().trim().min(1).max(80),
  states: z.array(workflowStateInput).min(2).max(30),
  transitions: z.array(workflowTransitionInput).min(1).max(200),
});
export type WorkflowInput = z.infer<typeof workflowInput>;

/**
 * Checks that a workflow can actually run: unique state keys, exactly one initial state, transitions between
 * known states with no duplicates, every state reachable from the initial one, and a way to finish.
 * Returns plain-English problems; an empty list means the workflow is valid.
 */
export function validateWorkflow(w: WorkflowInput): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const s of w.states) {
    if (keys.has(s.key)) problems.push(`The state key "${s.key}" is used twice.`);
    keys.add(s.key);
  }
  const initial = w.states.filter((s) => s.initial);
  if (initial.length !== 1) problems.push('Mark exactly one state as the starting state.');
  else if (initial[0]!.category === 'done' || initial[0]!.category === 'cancelled')
    problems.push('The starting state cannot be a finished state.');
  if (!w.states.some((s) => s.category === 'done')) problems.push('Add at least one state that counts as done.');

  const seen = new Set<string>();
  for (const t of w.transitions) {
    if (!keys.has(t.from)) problems.push(`A move starts from "${t.from}", which is not a state.`);
    if (!keys.has(t.to)) problems.push(`A move goes to "${t.to}", which is not a state.`);
    if (t.from === t.to) problems.push(`A move from "${t.from}" to itself does nothing.`);
    const id = `${t.from}>${t.to}`;
    if (seen.has(id)) problems.push(`There are two moves from "${t.from}" to "${t.to}".`);
    seen.add(id);
  }
  if (problems.length > 0) return problems;

  const reached = new Set<string>([initial[0]!.key]);
  const queue = [initial[0]!.key];
  while (queue.length > 0) {
    const from = queue.shift()!;
    for (const t of w.transitions)
      if (t.from === from && !reached.has(t.to)) {
        reached.add(t.to);
        queue.push(t.to);
      }
  }
  for (const s of w.states) if (!reached.has(s.key)) problems.push(`The state "${s.label}" cannot be reached.`);
  if (!w.states.some((s) => s.category === 'done' && reached.has(s.key)))
    problems.push('No done state can be reached from the starting state.');
  for (const s of w.states) {
    const finished = s.category === 'done' || s.category === 'cancelled';
    if (!finished && reached.has(s.key) && !w.transitions.some((t) => t.from === s.key))
      problems.push(`The state "${s.label}" has no way out.`);
  }
  return problems;
}

/** Moves allowed from a state, for the record's action buttons. */
export function nextTransitions(w: Pick<WorkflowInput, 'transitions'>, from: string) {
  return w.transitions.filter((t) => t.from === from);
}
