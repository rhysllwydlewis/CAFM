import { z } from 'zod';

/** Approval engine (doc 02 § 0): single, multi-stage, parallel and threshold stages, with delegation. Pure logic: storage and API sit on top. */

export const MAX_APPROVAL_STAGES = 8;
export const MAX_APPROVERS_PER_STAGE = 20;

/** `any`: the first approver to approve passes the stage. `all`: every approver must approve (parallel). */
export const APPROVAL_STAGE_MODES = ['any', 'all'] as const;

export const approvalStageInput = z.object({
  name: z.string().trim().min(1).max(80),
  mode: z.enum(APPROVAL_STAGE_MODES).default('any'),
  approverIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_APPROVERS_PER_STAGE),
  /** The stage applies only when the amount (minor units) reaches this. Absent: always applies. */
  thresholdMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

export const approvalFlowInput = z.object({
  name: z.string().trim().min(1).max(80),
  stages: z.array(approvalStageInput).min(1).max(MAX_APPROVAL_STAGES),
});
export type ApprovalFlowInput = z.infer<typeof approvalFlowInput>;
export type ApprovalStage = z.infer<typeof approvalStageInput>;

/** Returns plain-English problems, empty when the flow is valid. */
export function validateApprovalFlow(flow: ApprovalFlowInput): string[] {
  const problems: string[] = [];
  flow.stages.forEach((s, i) => {
    if (new Set(s.approverIds).size !== s.approverIds.length)
      problems.push(`Stage ${i + 1} lists the same approver twice.`);
  });
  const thresholds = flow.stages.map((s) => s.thresholdMinor).filter((t): t is number => t !== undefined);
  if (thresholds.some((t, i) => i > 0 && t < thresholds[i - 1]!))
    problems.push('Spend thresholds must not fall from one stage to the next.');
  return problems;
}

export interface Delegation {
  fromUserId: string;
  toUserId: string;
  /** ISO timestamps (UTC). Out of office: set both. */
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface ApprovalDecision {
  stage: number;
  userId: string;
  /** The approver the decision was made on behalf of, when delegated. */
  onBehalfOf?: string;
  decision: 'approved' | 'rejected';
  comment?: string;
  at: string;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ApprovalState {
  status: ApprovalStatus;
  /** Index of the stage waiting, or null when finished. */
  stage: number | null;
  amountMinor: number;
  decisions: ApprovalDecision[];
}

/** Stages that apply to this amount, as their original indexes. */
export function applicableStages(flow: ApprovalFlowInput, amountMinor: number): number[] {
  return flow.stages.flatMap((s, i) => (s.thresholdMinor === undefined || amountMinor >= s.thresholdMinor ? [i] : []));
}

export function startApproval(flow: ApprovalFlowInput, amountMinor = 0): ApprovalState {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) throw new Error('Amount must be whole minor units.');
  const stages = applicableStages(flow, amountMinor);
  if (stages.length === 0) return { status: 'approved', stage: null, amountMinor, decisions: [] };
  return { status: 'pending', stage: stages[0]!, amountMinor, decisions: [] };
}

/**
 * Every approver the person can decide as at the current stage right now: themselves, then anyone who has
 * delegated to them with the delegation in force. Approvers who have already decided at this stage are left out.
 */
export function actingForAll(
  flow: ApprovalFlowInput,
  state: ApprovalState,
  userId: string,
  delegations: Delegation[],
  now: string,
): string[] {
  if (state.status !== 'pending' || state.stage === null) return [];
  const stage = state.stage;
  const approvers = flow.stages[stage]!.approverIds;
  const t = Date.parse(now);
  const candidates = [
    ...(approvers.includes(userId) ? [userId] : []),
    ...delegations
      .filter(
        (d) =>
          d.toUserId === userId &&
          approvers.includes(d.fromUserId) &&
          (!d.startsAt || Date.parse(d.startsAt) <= t) &&
          (!d.endsAt || t <= Date.parse(d.endsAt)),
      )
      .map((d) => d.fromUserId),
  ];
  const decided = new Set(state.decisions.filter((d) => d.stage === stage).map((d) => d.onBehalfOf ?? d.userId));
  return [...new Set(candidates)].filter((c) => !decided.has(c));
}

/** The approver the person would decide as now, or null when they cannot decide (or have already decided). */
export function actingFor(
  flow: ApprovalFlowInput,
  state: ApprovalState,
  userId: string,
  delegations: Delegation[],
  now: string,
): string | null {
  return actingForAll(flow, state, userId, delegations, now)[0] ?? null;
}

export class ApprovalError extends Error {}

/** Applies one decision. Never mutates its input. Rejection at any stage ends the approval. */
export function decide(
  flow: ApprovalFlowInput,
  state: ApprovalState,
  input: {
    userId: string;
    decision: 'approved' | 'rejected';
    comment?: string;
    at: string;
    delegations?: Delegation[];
  },
): ApprovalState {
  if (state.status !== 'pending' || state.stage === null) throw new ApprovalError('This approval is already finished.');
  const owner = actingFor(flow, state, input.userId, input.delegations ?? [], input.at);
  if (!owner) {
    const decidedHere = state.decisions.some(
      (d) => d.stage === state.stage && (d.userId === input.userId || d.onBehalfOf === input.userId),
    );
    throw new ApprovalError(
      decidedHere ? 'That approver has already decided at this stage.' : 'You are not an approver at this stage.',
    );
  }
  const stage = state.stage;
  const entry: ApprovalDecision = {
    stage,
    userId: input.userId,
    ...(owner !== input.userId ? { onBehalfOf: owner } : {}),
    decision: input.decision,
    ...(input.comment ? { comment: input.comment } : {}),
    at: input.at,
  };
  const decisions = [...state.decisions, entry];
  if (input.decision === 'rejected') return { ...state, status: 'rejected', stage: null, decisions };
  const def = flow.stages[stage]!;
  const approvedHere = new Set(
    decisions.filter((d) => d.stage === stage && d.decision === 'approved').map((d) => d.onBehalfOf ?? d.userId),
  );
  const passed = def.mode === 'any' || def.approverIds.every((a) => approvedHere.has(a));
  if (!passed) return { ...state, decisions };
  const next = applicableStages(flow, state.amountMinor).find((i) => i > stage);
  return next === undefined
    ? { ...state, status: 'approved', stage: null, decisions }
    : { ...state, stage: next, decisions };
}
