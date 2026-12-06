import { z } from 'zod';

/** Record types an automation rule can watch (doc 02 § 0). */
export const AUTOMATION_ENTITY_TYPES = ['request', 'work_order'] as const;
export type AutomationEntityType = (typeof AUTOMATION_ENTITY_TYPES)[number];

/** What starts a rule. Scheduled and date-based triggers come with the scheduler. */
export const AUTOMATION_TRIGGERS = ['created', 'updated', 'status_changed', 'sla_breached'] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const CONDITION_OPERATORS = [
  'equals',
  'not_equals',
  'in',
  'not_in',
  'contains',
  'greater_than',
  'less_than',
  'is_empty',
  'is_not_empty',
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

/** Fields an action may set, per record type. Anything else goes through its own action or the workflow. */
export const SETTABLE_FIELDS: Record<AutomationEntityType, readonly string[]> = {
  request: ['priority'],
  work_order: ['priority', 'assigneeId'],
};

export const ACTION_TYPES = ['set_field', 'notify', 'add_note'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

/** A rule may not run more than this many steps deep (a rule's change starting another rule). */
export const MAX_CHAIN_DEPTH = 3;
/** A rule may not run more than this often on one record in an hour. */
export const MAX_RUNS_PER_RECORD_PER_HOUR = 5;
export const MAX_RULES_PER_ORGANISATION = 100;

const fieldPath = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-zA-Z0-9_]*(\.[a-z][a-zA-Z0-9_]*)?$/, 'Use a field name such as "priority" or "custom.floor".');

const scalar = z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]);

export const conditionInput = z.object({
  field: fieldPath,
  operator: z.enum(CONDITION_OPERATORS),
  value: z.union([scalar, z.array(z.union([z.string().max(200), z.number().finite()])).max(50)]).default(null),
});
export type Condition = z.infer<typeof conditionInput>;

export const actionInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_field'), field: fieldPath, value: scalar }),
  z.object({
    type: z.literal('notify'),
    /** Membership ids to tell, or empty to tell the person the record is assigned to. */
    recipients: z.array(z.string().uuid()).max(20).default([]),
    message: z.string().trim().min(1).max(500),
  }),
  z.object({ type: z.literal('add_note'), text: z.string().trim().min(1).max(1000) }),
]);
export type Action = z.infer<typeof actionInput>;

export const automationRuleInput = z.object({
  name: z.string().trim().min(1).max(80),
  entityType: z.enum(AUTOMATION_ENTITY_TYPES),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  /** `all` means every condition must hold; `any` means one is enough. */
  match: z.enum(['all', 'any']).default('all'),
  conditions: z.array(conditionInput).max(20).default([]),
  actions: z.array(actionInput).min(1).max(10),
  enabled: z.boolean().default(false),
});
export type AutomationRuleInput = z.infer<typeof automationRuleInput>;

/** Plain-English problems that stop a rule being saved; empty means it can run. */
export function validateAutomationRule(rule: AutomationRuleInput): string[] {
  const problems: string[] = [];
  rule.conditions.forEach((c, i) => {
    const n = i + 1;
    const needsList = c.operator === 'in' || c.operator === 'not_in';
    const needsNone = c.operator === 'is_empty' || c.operator === 'is_not_empty';
    if (needsList && !Array.isArray(c.value)) problems.push(`Condition ${n}: "${c.operator}" needs a list of values.`);
    if (!needsList && !needsNone && Array.isArray(c.value))
      problems.push(`Condition ${n}: "${c.operator}" takes one value, not a list.`);
    if ((c.operator === 'greater_than' || c.operator === 'less_than') && typeof c.value !== 'number')
      problems.push(`Condition ${n}: "${c.operator}" needs a number.`);
    if (c.operator === 'contains' && typeof c.value !== 'string')
      problems.push(`Condition ${n}: "contains" needs text.`);
  });
  rule.actions.forEach((a, i) => {
    if (a.type === 'set_field' && !SETTABLE_FIELDS[rule.entityType].includes(a.field))
      problems.push(
        `Action ${i + 1}: "${a.field}" can't be set by a rule on this record type. You can set ${SETTABLE_FIELDS[rule.entityType].join(', ')}.`,
      );
  });
  return problems;
}

/** What happened on a record, as the rule runner sees it. */
export type AutomationEvent = {
  entityType: AutomationEntityType;
  entityId: string;
  trigger: AutomationTrigger;
  /** The record's fields after the change. Custom fields sit under `custom`. */
  record: Record<string, unknown>;
  /** Rules that already ran in this chain, oldest first (loop protection). */
  chain?: string[];
};

function lookup(record: Record<string, unknown>, path: string): unknown {
  let cur: unknown = record;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export function conditionHolds(c: Condition, record: Record<string, unknown>): boolean {
  const actual = lookup(record, c.field);
  // Numbers compare with numbers and numeric text only, so null, '' and false never equal 0.
  const numeric = (v: unknown) =>
    typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  const same = (a: unknown, b: unknown) =>
    typeof a === 'number' || typeof b === 'number' ? numeric(a) === numeric(b) : a === b;
  switch (c.operator) {
    case 'equals':
      return same(actual, c.value);
    case 'not_equals':
      return !same(actual, c.value);
    case 'in':
      return Array.isArray(c.value) && c.value.some((v) => same(actual, v));
    case 'not_in':
      return Array.isArray(c.value) && !c.value.some((v) => same(actual, v));
    case 'contains':
      return (
        typeof actual === 'string' &&
        typeof c.value === 'string' &&
        actual.toLowerCase().includes(c.value.toLowerCase())
      );
    case 'greater_than':
      return typeof c.value === 'number' && numeric(actual) > c.value;
    case 'less_than':
      return typeof c.value === 'number' && numeric(actual) < c.value;
    case 'is_empty':
      return empty(actual);
    case 'is_not_empty':
      return !empty(actual);
  }
}

export type RuleOutcome = 'matched' | 'no_match' | 'loop_blocked' | 'rate_limited' | 'not_applicable';

export type Evaluation = {
  outcome: RuleOutcome;
  /** Each condition with whether it held, for the test run and the run history. */
  conditions: { field: string; operator: ConditionOperator; held: boolean }[];
  /** The actions that would run. Empty unless the rule matched. */
  actions: Action[];
  reason?: string;
};

export type RuleForEvaluation = { id: string; entityType: AutomationEntityType; trigger: AutomationTrigger } & Pick<
  AutomationRuleInput,
  'match' | 'conditions' | 'actions'
>;

/**
 * Decides what a rule does for one event, without doing it. Loop protection comes first: a rule never runs
 * twice in one chain and never deeper than `MAX_CHAIN_DEPTH`; `recentRuns` is how many times it ran on this
 * record in the last hour.
 */
export function evaluateRule(rule: RuleForEvaluation, event: AutomationEvent, recentRuns = 0): Evaluation {
  const none = { conditions: [], actions: [] };
  if (rule.entityType !== event.entityType || rule.trigger !== event.trigger)
    return { outcome: 'not_applicable', ...none, reason: 'The rule is for a different record type or trigger.' };
  const chain = event.chain ?? [];
  if (chain.includes(rule.id))
    return { outcome: 'loop_blocked', ...none, reason: 'This rule already ran earlier in the same chain.' };
  if (chain.length >= MAX_CHAIN_DEPTH)
    return { outcome: 'loop_blocked', ...none, reason: `Rules started by rules stop after ${MAX_CHAIN_DEPTH} steps.` };
  if (recentRuns >= MAX_RUNS_PER_RECORD_PER_HOUR)
    return {
      outcome: 'rate_limited',
      ...none,
      reason: `This rule has already run ${MAX_RUNS_PER_RECORD_PER_HOUR} times on this record in the last hour.`,
    };
  const conditions = rule.conditions.map((c) => ({
    field: c.field,
    operator: c.operator,
    held: conditionHolds(c, event.record),
  }));
  const ok =
    conditions.length === 0 ||
    (rule.match === 'all' ? conditions.every((c) => c.held) : conditions.some((c) => c.held));
  return ok
    ? { outcome: 'matched', conditions, actions: rule.actions }
    : { outcome: 'no_match', conditions, actions: [] };
}
