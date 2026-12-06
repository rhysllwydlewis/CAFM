import { describe, expect, it } from 'vitest';
import { validateWorkflow, workflowInput } from '@fmstead/config-engine';
import { builtInWorkflow, isPermission } from '@fmstead/shared';
import { workflowProblems } from '../src/modules/config/workflows.controller';

describe('built-in workflows', () => {
  for (const type of ['request', 'work_order'] as const) {
    it(`the ${type} defaults are a valid workflow the API would save`, () => {
      const workflow = builtInWorkflow(type);
      expect(workflowInput.safeParse(workflow).success).toBe(true);
      expect(validateWorkflow(workflowInput.parse(workflow))).toEqual([]);
      expect(workflowProblems(workflowInput.parse(workflow))).toEqual([]);
      expect(workflow.states.filter((s) => s.initial)).toHaveLength(1);
      for (const t of workflow.transitions) for (const key of t.permissions) expect(isPermission(key)).toBe(true);
    });
  }

  it('keeps the built-in moves: a requester-facing request can be rejected only with a reason', () => {
    const rejected = builtInWorkflow('request').transitions.filter((t) => t.to === 'rejected');
    expect(rejected.length).toBeGreaterThan(0);
    expect(rejected.every((t) => t.requireReason)).toBe(true);
  });

  it('lets only supervisors close or cancel a job, as the built-in rules do', () => {
    const moves = builtInWorkflow('work_order').transitions;
    for (const t of moves.filter((m) => m.to === 'closed' || m.to === 'cancelled'))
      expect(t.permissions).toEqual(['work_orders.edit']);
    expect(moves.find((m) => m.from === 'accepted' && m.to === 'on_site')?.permissions).toContain('work_orders.close');
  });

  it('lets whoever is doing a newly assigned job start it, as a saved workflow leaves it in logged', () => {
    const moves = builtInWorkflow('work_order').transitions.filter((t) => t.from === 'logged');
    for (const to of ['accepted', 'on_site'])
      expect(moves.find((m) => m.to === to)?.permissions).toContain('work_orders.close');
  });
});
