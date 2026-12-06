import { describe, expect, it } from 'vitest';
import { ApprovalError, approvalFlowInput, decide, startApproval, validateApprovalFlow } from '../src';

const flow = approvalFlowInput.parse({
  name: 'Spend',
  stages: [
    { name: 'Manager', approverIds: ['m1', 'm2'], mode: 'any' },
    { name: 'Finance', approverIds: ['f1', 'f2'], mode: 'all', thresholdMinor: 100000 },
  ],
});
const at = '2026-12-06T10:00:00Z';

describe('approvals engine', () => {
  it('skips stages whose threshold the amount does not reach', () => {
    let s = startApproval(flow, 5000);
    s = decide(flow, s, { userId: 'm1', decision: 'approved', at });
    expect(s.status).toBe('approved');
  });
  it('runs a multi-stage, parallel flow for a large amount', () => {
    let s = startApproval(flow, 250000);
    s = decide(flow, s, { userId: 'm2', decision: 'approved', at });
    expect(s).toMatchObject({ status: 'pending', stage: 1 });
    s = decide(flow, s, { userId: 'f1', decision: 'approved', at });
    expect(s.status).toBe('pending');
    s = decide(flow, s, { userId: 'f2', decision: 'approved', at });
    expect(s.status).toBe('approved');
  });
  it('ends on a rejection and refuses further decisions', () => {
    let s = startApproval(flow, 0);
    s = decide(flow, s, { userId: 'm1', decision: 'rejected', comment: 'No', at });
    expect(s.status).toBe('rejected');
    expect(() => decide(flow, s, { userId: 'm2', decision: 'approved', at })).toThrow(ApprovalError);
  });
  it('refuses people who are not approvers and double decisions', () => {
    const s = startApproval(flow, 250000);
    expect(() => decide(flow, s, { userId: 'x', decision: 'approved', at })).toThrow('not an approver');
    const s2 = decide(flow, decide(flow, s, { userId: 'm1', decision: 'approved', at }), {
      userId: 'f1',
      decision: 'approved',
      at,
    });
    expect(() => decide(flow, s2, { userId: 'f1', decision: 'approved', at })).toThrow('already decided');
  });
  it('lets a delegate decide only while the delegation is in force', () => {
    const delegations = [
      { fromUserId: 'm1', toUserId: 'd1', startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-10T00:00:00Z' },
    ];
    const s = startApproval(flow, 0);
    expect(() =>
      decide(flow, s, { userId: 'd1', decision: 'approved', at: '2026-12-20T00:00:00Z', delegations }),
    ).toThrow(ApprovalError);
    const done = decide(flow, s, { userId: 'd1', decision: 'approved', at, delegations });
    expect(done.decisions[0]).toMatchObject({ userId: 'd1', onBehalfOf: 'm1' });
  });
  it('lets an approver who is also a delegate decide for the person who delegated to them', () => {
    const delegations = [{ fromUserId: 'f2', toUserId: 'f1' }];
    let s = startApproval(flow, 250000);
    s = decide(flow, s, { userId: 'm1', decision: 'approved', at });
    s = decide(flow, s, { userId: 'f1', decision: 'approved', at, delegations });
    expect(s.status).toBe('pending');
    s = decide(flow, s, { userId: 'f1', decision: 'approved', at, delegations });
    expect(s.status).toBe('approved');
    expect(s.decisions.slice(1).map((d) => d.onBehalfOf ?? d.userId)).toEqual(['f1', 'f2']);
  });
  it('validates flows and does not mutate state', () => {
    const bad = approvalFlowInput.parse({
      name: 'x',
      stages: [
        { name: 'a', approverIds: ['u', 'u'], thresholdMinor: 500 },
        { name: 'b', approverIds: ['v'], thresholdMinor: 100 },
      ],
    });
    expect(validateApprovalFlow(bad)).toHaveLength(2);
    const s = startApproval(flow, 0);
    decide(flow, s, { userId: 'm1', decision: 'approved', at });
    expect(s.decisions).toHaveLength(0);
  });
});
