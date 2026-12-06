import { describe, expect, it } from 'vitest';
import {
  MAX_CHAIN_DEPTH,
  MAX_RUNS_PER_RECORD_PER_HOUR,
  automationRuleInput,
  evaluateRule,
  validateAutomationRule,
} from '../src';

const rule = (extra: object = {}) =>
  automationRuleInput.parse({
    name: 'Urgent leaks',
    entityType: 'work_order',
    trigger: 'created',
    conditions: [{ field: 'priority', operator: 'less_than', value: 3 }],
    actions: [{ type: 'add_note', text: 'Urgent' }],
    ...extra,
  });
const withId = (r: ReturnType<typeof rule>) => ({ id: 'r1', ...r });
const event = (record: Record<string, unknown>, chain: string[] = []) => ({
  entityType: 'work_order' as const,
  entityId: 'w1',
  trigger: 'created' as const,
  record,
  chain,
});

describe('validateAutomationRule', () => {
  it('accepts a sensible rule and defaults it to off', () => {
    const r = rule();
    expect(validateAutomationRule(r)).toEqual([]);
    expect(r.enabled).toBe(false);
  });
  it('explains operator and value mismatches', () => {
    const r = rule({
      conditions: [
        { field: 'priority', operator: 'in', value: 2 },
        { field: 'title', operator: 'contains', value: 4 },
        { field: 'priority', operator: 'greater_than', value: 'x' },
        { field: 'priority', operator: 'equals', value: [1] },
      ],
    });
    expect(validateAutomationRule(r)).toHaveLength(4);
  });
  it('only lets a rule set fields that are safe to set', () => {
    const r = rule({ actions: [{ type: 'set_field', field: 'status', value: 'closed' }] });
    expect(validateAutomationRule(r)[0]).toContain('"status" can\'t be set');
    expect(
      validateAutomationRule(rule({ actions: [{ type: 'set_field', field: 'assigneeId', value: null }] })),
    ).toEqual([]);
    const req = rule({ entityType: 'request', actions: [{ type: 'set_field', field: 'assigneeId', value: null }] });
    expect(validateAutomationRule(req)).toHaveLength(1);
  });
  it('needs at least one action', () => {
    expect(() => rule({ actions: [] })).toThrow();
  });
});

describe('evaluateRule', () => {
  it('matches when every condition holds, and says which did', () => {
    const r = withId(
      rule({
        conditions: [
          { field: 'priority', operator: 'less_than', value: 3 },
          { field: 'custom.floor', operator: 'equals', value: 2 },
        ],
      }),
    );
    const hit = evaluateRule(r, event({ priority: 1, custom: { floor: 2 } }));
    expect(hit.outcome).toBe('matched');
    expect(hit.actions).toHaveLength(1);
    const miss = evaluateRule(r, event({ priority: 1, custom: { floor: 3 } }));
    expect(miss.outcome).toBe('no_match');
    expect(miss.conditions.map((c) => c.held)).toEqual([true, false]);
    expect(miss.actions).toEqual([]);
  });
  it('matches on any condition when asked, and always with none', () => {
    const r = withId(
      rule({
        match: 'any',
        conditions: [
          { field: 'type', operator: 'equals', value: 'ppm' },
          { field: 'priority', operator: 'equals', value: 1 },
        ],
      }),
    );
    expect(evaluateRule(r, event({ type: 'reactive', priority: 1 })).outcome).toBe('matched');
    expect(evaluateRule(withId(rule({ conditions: [] })), event({})).outcome).toBe('matched');
  });
  it('handles text, lists and empty values', () => {
    const run = (c: object, record: Record<string, unknown>) =>
      evaluateRule(withId(rule({ conditions: [c] })), event(record)).outcome === 'matched';
    expect(run({ field: 'title', operator: 'contains', value: 'LEAK' }, { title: 'Roof leak' })).toBe(true);
    expect(run({ field: 'type', operator: 'in', value: ['a', 'b'] }, { type: 'b' })).toBe(true);
    expect(run({ field: 'type', operator: 'not_in', value: ['a', 'b'] }, { type: 'c' })).toBe(true);
    expect(run({ field: 'assigneeId', operator: 'is_empty' }, { assigneeId: null })).toBe(true);
    expect(run({ field: 'assigneeId', operator: 'is_not_empty' }, { assigneeId: 'x' })).toBe(true);
    expect(run({ field: 'priority', operator: 'greater_than', value: 1 }, {})).toBe(false);
  });
  it('does not treat empty or boolean values as the number 0', () => {
    const run = (c: object, record: Record<string, unknown>) =>
      evaluateRule(withId(rule({ conditions: [c] })), event(record)).outcome === 'matched';
    const zero = { field: 'custom.floor', operator: 'equals', value: 0 };
    expect(run(zero, { custom: { floor: null } })).toBe(false);
    expect(run(zero, { custom: { floor: '' } })).toBe(false);
    expect(run(zero, { custom: { floor: false } })).toBe(false);
    expect(run(zero, { custom: { floor: 0 } })).toBe(true);
    expect(run(zero, { custom: { floor: '0' } })).toBe(true);
    expect(run({ ...zero, operator: 'not_equals' }, { custom: { floor: null } })).toBe(true);
  });
  it('ignores events for another trigger or record type', () => {
    const r = withId(rule());
    expect(evaluateRule(r, { ...event({}), trigger: 'updated' }).outcome).toBe('not_applicable');
    expect(evaluateRule(r, { ...event({}), entityType: 'request' }).outcome).toBe('not_applicable');
  });
  it('stops loops: the same rule twice, too deep a chain, too many runs on one record', () => {
    const r = withId(rule({ conditions: [] }));
    expect(evaluateRule(r, event({}, ['r1'])).outcome).toBe('loop_blocked');
    expect(
      evaluateRule(
        r,
        event(
          {},
          Array.from({ length: MAX_CHAIN_DEPTH }, (_, i) => `x${i}`),
        ),
      ).outcome,
    ).toBe('loop_blocked');
    expect(evaluateRule(r, event({}), MAX_RUNS_PER_RECORD_PER_HOUR).outcome).toBe('rate_limited');
    expect(evaluateRule(r, event({}), MAX_RUNS_PER_RECORD_PER_HOUR - 1).outcome).toBe('matched');
  });
});
