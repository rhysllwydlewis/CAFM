import { describe, expect, it } from 'vitest';
import { nextTransitions, validateWorkflow, workflowInput } from '../src';

const base = {
  entityType: 'work_order' as const,
  name: 'Standard',
  states: [
    { key: 'new', label: 'New', category: 'open' as const, initial: true, position: 0 },
    { key: 'doing', label: 'In progress', category: 'active' as const, initial: false, position: 1 },
    { key: 'done', label: 'Done', category: 'done' as const, initial: false, position: 2 },
  ],
  transitions: [
    { from: 'new', to: 'doing', label: 'Start', permissions: [], requiredFields: [], requireReason: false },
    { from: 'doing', to: 'done', label: 'Finish', permissions: [], requiredFields: [], requireReason: false },
  ],
};

describe('validateWorkflow', () => {
  it('accepts a workflow that can run', () => {
    expect(validateWorkflow(workflowInput.parse(base))).toEqual([]);
  });
  it('needs exactly one starting state', () => {
    const w = workflowInput.parse({ ...base, states: base.states.map((s) => ({ ...s, initial: false })) });
    expect(validateWorkflow(w)).toContain('Mark exactly one state as the starting state.');
  });
  it('rejects moves to unknown states and duplicates', () => {
    const w = workflowInput.parse({
      ...base,
      transitions: [...base.transitions, { ...base.transitions[0], to: 'nowhere' }, base.transitions[1]],
    });
    const problems = validateWorkflow(w);
    expect(problems.some((p) => p.includes('"nowhere"'))).toBe(true);
    expect(problems.some((p) => p.includes('two moves'))).toBe(true);
  });
  it('rejects unreachable states and dead ends', () => {
    const w = workflowInput.parse({
      ...base,
      states: [...base.states, { key: 'stuck', label: 'Stuck', category: 'paused', initial: false, position: 3 }],
    });
    expect(validateWorkflow(w)).toContain('The state "Stuck" cannot be reached.');
    const dead = workflowInput.parse({ ...base, transitions: [base.transitions[0]] });
    expect(validateWorkflow(dead).some((p) => p.includes('No done state'))).toBe(true);
  });
  it('lists the moves from a state', () => {
    expect(nextTransitions(workflowInput.parse(base), 'new').map((t) => t.to)).toEqual(['doing']);
  });
});
