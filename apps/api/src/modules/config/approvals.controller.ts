import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import {
  ApprovalError,
  actingFor,
  approvalFlowInput,
  decide,
  startApproval,
  validateApprovalFlow,
  type ApprovalFlowInput,
  type ApprovalState,
  type Delegation,
} from '@fmstead/config-engine';
import { Prisma, type Tx, withTenant } from '@fmstead/db';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { recordVersion } from '../../core/config';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

const KIND = 'approval_flow';
const MAX_FLOWS = 50;

type FlowRow = Prisma.ApprovalFlowGetPayload<object>;
type RequestRow = Prisma.ApprovalRequestGetPayload<object>;
type DelegationRow = Prisma.ApprovalDelegationGetPayload<object>;

const presentFlow = (row: FlowRow) => ({
  id: row.id,
  name: row.name,
  stages: row.stages,
  enabled: row.enabled,
  version: row.version,
  updatedAt: row.updatedAt,
});
const snapshot = (row: FlowRow) => JSON.parse(JSON.stringify(presentFlow(row))) as Prisma.InputJsonValue;

const presentRequest = (row: RequestRow) => ({
  id: row.id,
  flowId: row.flowId,
  entityType: row.entityType,
  entityId: row.entityId,
  amountMinor: Number(row.amountMinor),
  currency: row.currency,
  status: row.status,
  flow: row.flow,
  state: row.state,
  requestedById: row.requestedById,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const presentDelegation = (row: DelegationRow) => ({
  id: row.id,
  fromMemberId: row.fromMemberId,
  toMemberId: row.toMemberId,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
});

const flowBody = approvalFlowInput.extend({ enabled: z.boolean().default(true) });

const startBody = z.object({
  flowId: z.string().uuid(),
  entityType: z.string().trim().min(1).max(40),
  entityId: z.string().trim().min(1).max(64),
  /** Whole minor units (pence). Never a decimal. */
  amountMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('GBP'),
});

const decideBody = z.object({
  decision: z.enum(['approved', 'rejected']),
  comment: z.string().trim().max(1000).optional(),
});

const listQuery = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(64).optional(),
});

const delegationBody = z
  .object({
    toMemberId: z.string().uuid(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .refine((d) => !d.startsAt || !d.endsAt || Date.parse(d.startsAt) < Date.parse(d.endsAt), {
    message: 'The end must be after the start.',
  });

function check(input: ApprovalFlowInput) {
  const problems = validateApprovalFlow(input);
  if (problems.length > 0) throw new UnprocessableEntityException({ code: 'invalid_flow', problems });
}

/** Every approver must be an active person in this organisation. */
async function checkApprovers(tx: Tx, tenantId: string, input: ApprovalFlowInput) {
  const ids = [...new Set(input.stages.flatMap((s) => s.approverIds))];
  const uuid = z.string().uuid();
  const found = ids.every((i) => uuid.safeParse(i).success)
    ? await tx.membership.count({ where: { tenantId, status: 'active', id: { in: ids } } })
    : -1;
  if (found !== ids.length)
    throw new UnprocessableEntityException({
      code: 'invalid_flow',
      problems: ['Every approver must be an active person in this organisation.'],
    });
}

function liveDelegations(rows: DelegationRow[]): Delegation[] {
  return rows.map((d) => ({
    fromUserId: d.fromMemberId,
    toUserId: d.toMemberId,
    startsAt: d.startsAt?.toISOString() ?? null,
    endsAt: d.endsAt?.toISOString() ?? null,
  }));
}

/** Approval flows, requests and delegation (doc 02 § 0). Approvers are memberships in this organisation. */
@Controller('approvals')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('workflows')
export class ApprovalsController {
  constructor(private readonly db: PrismaService) {}

  /** Runs in the tenant's transaction. Two requests starting at once hit the unique index: the loser gets the same 409. */
  private async inTenant<T>(tenantId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await withTenant(this.db, tenantId, run);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException({
          code: 'already_pending',
          message: 'This record is already waiting for approval.',
        });
      throw e;
    }
  }

  // ---- Flows (admin) ----

  @Get('flows')
  @RequirePermission('settings.manage')
  async flows(@Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    const rows = await withTenant(this.db, tenantId, (tx) =>
      tx.approvalFlow.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }),
    );
    return rows.map(presentFlow);
  }

  @Post('flows')
  @RequirePermission('settings.manage')
  async createFlow(@Body() body: unknown, @Req() req: Request) {
    const { enabled, ...input } = parse(flowBody, body);
    check(input);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      if ((await tx.approvalFlow.count({ where: { tenantId } })) >= MAX_FLOWS)
        throw new ConflictException({
          code: 'too_many_flows',
          message: `An organisation can have up to ${MAX_FLOWS} approval flows.`,
        });
      await checkApprovers(tx, tenantId, input);
      const row = await tx.approvalFlow.create({
        data: { tenantId, name: input.name, stages: input.stages, enabled, createdById: auth.membership!.id },
      });
      await recordVersion(tx, auth, KIND, row.id, snapshot(row));
      await audit(
        tx,
        auth,
        { action: 'approval_flow.created', entityType: KIND, entityId: row.id, changes: { after: snapshot(row) } },
        req.ip,
      );
      return presentFlow(row);
    });
  }

  @Put('flows/:id')
  @RequirePermission('settings.manage')
  async saveFlow(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const { enabled, ...input } = parse(flowBody, body);
    check(input);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const before = await tx.approvalFlow.findFirst({ where: { id, tenantId } });
      if (!before) throw new NotFoundException();
      await checkApprovers(tx, tenantId, input);
      const row = await tx.approvalFlow.update({
        where: { id },
        data: { name: input.name, stages: input.stages, enabled, version: { increment: 1 } },
      });
      const version = await recordVersion(tx, auth, KIND, row.id, snapshot(row));
      await audit(
        tx,
        auth,
        {
          action: 'approval_flow.saved',
          entityType: KIND,
          entityId: row.id,
          changes: { before: snapshot(before), after: snapshot(row), version },
        },
        req.ip,
      );
      return presentFlow(row);
    });
  }

  /** A flow that has been used stays, switched off, so its history keeps its meaning. */
  @Delete('flows/:id')
  @HttpCode(204)
  @RequirePermission('settings.manage')
  async removeFlow(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    await withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.approvalFlow.findFirst({ where: { id, tenantId } });
      if (!row) throw new NotFoundException();
      if ((await tx.approvalRequest.count({ where: { tenantId, flowId: id } })) > 0)
        throw new ConflictException({
          code: 'flow_in_use',
          message: 'This flow has been used. Switch it off instead of deleting it.',
        });
      await tx.approvalFlow.delete({ where: { id } });
      await audit(
        tx,
        auth,
        { action: 'approval_flow.deleted', entityType: KIND, entityId: id, changes: { before: snapshot(row) } },
        req.ip,
      );
    });
  }

  // ---- Requests ----

  /** Sends a record for approval. The flow's stages are copied, so editing the flow later changes nothing in progress. */
  @Post('requests')
  @RequirePermission('approvals.request')
  async start(@Body() body: unknown, @Req() req: Request) {
    const input = parse(startBody, body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return this.inTenant(tenantId, async (tx) => {
      const flow = await tx.approvalFlow.findFirst({ where: { id: input.flowId, tenantId } });
      if (!flow) throw new NotFoundException();
      if (!flow.enabled)
        throw new ConflictException({ code: 'flow_off', message: 'This approval flow is switched off.' });
      if (
        await tx.approvalRequest.findFirst({
          where: { tenantId, entityType: input.entityType, entityId: input.entityId, status: 'pending' },
          select: { id: true },
        })
      )
        throw new ConflictException({
          code: 'already_pending',
          message: 'This record is already waiting for approval.',
        });
      const def = approvalFlowInput.parse({ name: flow.name, stages: flow.stages });
      const state = startApproval(def, input.amountMinor);
      const row = await tx.approvalRequest.create({
        data: {
          tenantId,
          flowId: flow.id,
          entityType: input.entityType,
          entityId: input.entityId,
          amountMinor: BigInt(input.amountMinor),
          currency: input.currency,
          status: state.status,
          flow: JSON.parse(JSON.stringify(def)),
          state: JSON.parse(JSON.stringify(state)),
          requestedById: auth.membership!.id,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'approval.requested',
          entityType: 'approval_request',
          entityId: row.id,
          changes: { after: { entityType: row.entityType, entityId: row.entityId, status: row.status } },
        },
        req.ip,
      );
      return presentRequest(row);
    });
  }

  /**
   * Requests the person can see: their own, those they approve (directly or by delegation) and, for
   * administrators, all. `mine=1` narrows to those waiting for them.
   */
  @Get('requests')
  async list(@Query() query: unknown, @Query('mine') mine: string | undefined, @Req() req: Request) {
    const q = parse(listQuery, query);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const me = auth.membership!.id;
    const admin = auth.access?.permissions.has('settings.manage') ?? false;
    return withTenant(this.db, tenantId, async (tx) => {
      const delegations = liveDelegations(await tx.approvalDelegation.findMany({ where: { tenantId } }));
      // Narrow to requests that name the person (or someone who delegated to them) before the 200 limit applies.
      const names = [me, ...delegations.filter((d) => d.toUserId === me).map((d) => d.fromUserId)];
      const patterns = names.map((n) => `%${n}%`);
      const related = admin
        ? null
        : await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM approval_request
            WHERE requested_by_id = ${me}::uuid OR flow::text LIKE ANY(${patterns}) OR state::text LIKE ANY(${patterns})`;
      const rows = await tx.approvalRequest.findMany({
        where: { tenantId, ...q, ...(related ? { id: { in: related.map((r) => r.id) } } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      const now = new Date().toISOString();
      const involved = (r: RequestRow) => {
        const flow = approvalFlowInput.parse(r.flow);
        const state = r.state as unknown as ApprovalState;
        const canAct = state.status === 'pending' && actingFor(flow, state, me, delegations, now);
        const decided = state.decisions.some((d) => d.userId === me || d.onBehalfOf === me);
        return {
          canAct: !!canAct,
          other: r.requestedById === me || decided || flow.stages.some((s) => s.approverIds.includes(me)),
        };
      };
      return rows
        .map((r) => ({ r, i: involved(r) }))
        .filter(({ i }) => (mine === '1' ? i.canAct : admin || i.canAct || i.other))
        .map(({ r, i }) => ({ ...presentRequest(r), canDecide: i.canAct }));
    });
  }

  @Post('requests/:id/decide')
  @HttpCode(200)
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const input = parse(decideBody, body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      // Lock the row so two decisions at once cannot both read the same state.
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM approval_request WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException();
      const row = await tx.approvalRequest.findFirstOrThrow({ where: { id, tenantId } });
      const flow = approvalFlowInput.parse(row.flow);
      const delegations = liveDelegations(await tx.approvalDelegation.findMany({ where: { tenantId } }));
      let next: ApprovalState;
      try {
        next = decide(flow, row.state as unknown as ApprovalState, {
          userId: auth.membership!.id,
          decision: input.decision,
          ...(input.comment ? { comment: input.comment } : {}),
          at: new Date().toISOString(),
          delegations,
        });
      } catch (e) {
        if (e instanceof ApprovalError) {
          if (e.message.startsWith('You are not'))
            throw new ForbiddenException({ code: 'not_approver', message: e.message });
          throw new ConflictException({ code: 'approval_closed', message: e.message });
        }
        throw e;
      }
      const updated = await tx.approvalRequest.update({
        where: { id },
        data: { status: next.status, state: JSON.parse(JSON.stringify(next)) },
      });
      await audit(
        tx,
        auth,
        {
          action: `approval.${input.decision}`,
          entityType: 'approval_request',
          entityId: id,
          changes: {
            after: { status: next.status, stage: next.stage, entityType: row.entityType, entityId: row.entityId },
          },
        },
        req.ip,
      );
      return presentRequest(updated);
    });
  }

  // ---- Delegation ----

  /** Your own delegations (given and received). Administrators see everyone's. */
  @Get('delegations')
  async delegations(@Req() req: Request) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const me = auth.membership!.id;
    const admin = auth.access?.permissions.has('settings.manage') ?? false;
    const rows = await withTenant(this.db, tenantId, (tx) =>
      tx.approvalDelegation.findMany({
        where: { tenantId, ...(admin ? {} : { OR: [{ fromMemberId: me }, { toMemberId: me }] }) },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map(presentDelegation);
  }

  /** Hands your approvals to someone else, for ever or between two dates. You can only delegate your own. */
  @Post('delegations')
  async delegate(@Body() body: unknown, @Req() req: Request) {
    const input = parse(delegationBody, body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const me = auth.membership!.id;
    if (input.toMemberId === me)
      throw new UnprocessableEntityException({ code: 'invalid_delegation', message: 'Choose someone else.' });
    return withTenant(this.db, tenantId, async (tx) => {
      if (
        !(await tx.membership.findFirst({
          where: { id: input.toMemberId, tenantId, status: 'active' },
          select: { id: true },
        }))
      )
        throw new UnprocessableEntityException({
          code: 'invalid_delegation',
          message: 'Choose an active person in this organisation.',
        });
      const row = await tx.approvalDelegation.create({
        data: {
          tenantId,
          fromMemberId: me,
          toMemberId: input.toMemberId,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'approval_delegation.created',
          entityType: 'approval_delegation',
          entityId: row.id,
          changes: { after: presentDelegation(row) as unknown as Prisma.InputJsonValue },
        },
        req.ip,
      );
      return presentDelegation(row);
    });
  }

  @Delete('delegations/:id')
  @HttpCode(204)
  async undelegate(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const admin = auth.access?.permissions.has('settings.manage') ?? false;
    await withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.approvalDelegation.findFirst({ where: { id, tenantId } });
      if (!row || (!admin && row.fromMemberId !== auth.membership!.id && row.toMemberId !== auth.membership!.id))
        throw new NotFoundException();
      await tx.approvalDelegation.delete({ where: { id } });
      await audit(
        tx,
        auth,
        {
          action: 'approval_delegation.removed',
          entityType: 'approval_delegation',
          entityId: id,
          changes: { before: presentDelegation(row) as unknown as Prisma.InputJsonValue },
        },
        req.ip,
      );
    });
  }
}
