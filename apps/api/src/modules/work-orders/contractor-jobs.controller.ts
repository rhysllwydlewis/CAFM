import {
  Body,
  Controller,
  Get,
  GoneException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UnprocessableEntityException,
} from '@nestjs/common';
import { hashToken, PPM_TIME_ZONE, recordPpmDone, withTenant, type Tx } from '@fmstead/db';
import {
  answerChecklistItemSchema,
  contractorNoteSchema,
  contractorStatusSchema,
  resolveEntitlements,
  type ContractorJob,
  type WorkOrderPauseReason,
  type WorkOrderStatus,
  localDate,
} from '@fmstead/shared';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { syncRequest } from './request-sync';
import { answerChecklistItem, assertChecklistsAllow, readChecklists } from './work-order-checklists';
import { statusChange, statusEntryBody } from './work-order-records';
import { lockWorkOrders } from './work-order-scope';
import { behaviourOf, fieldMoves, loadWorkOrderWorkflow, workOrderStatusLabel } from './work-order-workflow';

/** What someone with only a link may do: the steps of doing the job, and nothing that needs an account. */
const LINK_PERMISSIONS: ReadonlySet<string> = new Set(['work_orders.close']);
const CLOSED_FOR_NOTES: readonly WorkOrderStatus[] = ['closed', 'cancelled'];

const gone = () =>
  new GoneException({ code: 'link_unusable', message: 'This link has expired or been withdrawn. Ask for a new one.' });

/**
 * The page a contractor opens from the emailed link. There is no session: the token is the only key,
 * it is stored as a hash, and it works for one job until it expires or is withdrawn.
 */
@Controller('contractor-jobs')
export class ContractorJobsController {
  constructor(private readonly db: PrismaService) {}

  /** Finds the link's organisation from the token alone (find_work_order_contractor), then works inside it. */
  private async locate(token: string): Promise<{ id: string; tenantId: string }> {
    const [found] = await this.db.$queryRaw<
      { id: string; tenant_id: string }[]
    >`SELECT id, tenant_id FROM find_work_order_contractor(${hashToken(token)})`;
    if (!found) throw new NotFoundException({ code: 'link_not_found', message: 'This link isn’t valid.' });
    return { id: found.id, tenantId: found.tenant_id };
  }

  /** The link, its job and the organisation, checked as usable now. */
  private async open(tx: Tx, id: string, tenantId: string) {
    const link = await tx.workOrderContractor.findUniqueOrThrow({
      where: { id },
      include: {
        tenant: { select: { status: true, plan: true, entitlements: true } },
        workOrder: {
          include: {
            location: { select: { name: true, code: true, details: true } },
            asset: { select: { name: true, number: true, locationId: true } },
          },
        },
      },
    });
    const { tenant } = link;
    if (
      tenant.status !== 'active' ||
      !resolveEntitlements(tenant.plan, tenant.entitlements).features.includes('work_orders')
    ) {
      throw new NotFoundException({ code: 'link_not_found', message: 'This link isn’t valid.' });
    }
    if (link.revokedAt || link.expiresAt <= new Date()) throw gone();
    return { link, job: link.workOrder, tenantId };
  }

  private async view(tx: Tx, opened: Awaited<ReturnType<ContractorJobsController['open']>>): Promise<ContractorJob> {
    const { link, job, tenantId } = opened;
    const entries = await tx.workOrderEntry.findMany({
      where: { tenantId, workOrderId: job.id, kind: 'comment', internal: false },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const details = job.location.details as { address?: unknown } | null;
    const status = job.status;
    const flow = await loadWorkOrderWorkflow(tx, tenantId);
    const moves = fieldMoves(flow, status, LINK_PERMISSIONS);
    return {
      contractorName: link.name,
      number: job.number,
      title: job.title,
      description: job.description,
      status,
      statusLabel: workOrderStatusLabel(flow, status),
      pauseReason: job.pauseReason as WorkOrderPauseReason | null,
      priority: job.priority,
      location: {
        name: job.location.name,
        code: job.location.code,
        address: typeof details?.address === 'string' ? details.address : null,
      },
      asset: job.asset?.locationId === job.locationId ? { name: job.asset.name, number: job.asset.number } : null,
      attendDueAt: job.attendDueAt?.toISOString() ?? null,
      fixDueAt: job.fixDueAt?.toISOString() ?? null,
      expiresAt: link.expiresAt.toISOString(),
      nextStatuses: moves.map((m) => m.status),
      moves: moves.map((m) => ({ status: m.status, label: m.label, requireReason: m.requireReason })),
      // Staff notes are shown as the team's, so no one's name is passed to someone outside the organisation.
      notes: entries.map(({ id, body, actorName, createdAt }) => ({
        id,
        author: actorName ?? 'Facilities team',
        body,
        createdAt: createdAt.toISOString(),
      })),
      checklists: await readChecklists(tx, tenantId, job.id, true),
    };
  }

  @Get(':token')
  async details(@Param('token') token: string): Promise<ContractorJob> {
    const { id, tenantId } = await this.locate(token);
    return withTenant(this.db, tenantId, async (tx) => this.view(tx, await this.open(tx, id, tenantId)));
  }

  @Post(':token/status')
  async status(@Param('token') token: string, @Body() body: unknown): Promise<ContractorJob> {
    const input = parse(contractorStatusSchema, body);
    const { id, tenantId } = await this.locate(token);
    return withTenant(this.db, tenantId, async (tx) => {
      await lockWorkOrders(tx, tenantId);
      const opened = await this.open(tx, id, tenantId);
      const { link, job } = opened;
      const current = job.status;
      const flow = await loadWorkOrderWorkflow(tx, tenantId);
      const move = fieldMoves(flow, current, LINK_PERMISSIONS).find((m) => m.status === input.status);
      if (!move) throw new UnprocessableEntityException('That status change is unavailable.');
      if (move.requireReason && !input.note) {
        throw new UnprocessableEntityException({ code: 'reason_required', message: 'Add a note saying why.' });
      }
      // A state the organisation added behaves as the built-in status its category matches, as for staff.
      const to = input.status;
      const from = behaviourOf(flow, current);
      const effective = behaviourOf(flow, to);
      await assertChecklistsAllow(tx, tenantId, job.id, from, effective);
      const now = new Date();
      const { reopened, data, clockNote } = await statusChange(tx, job, from, effective, input.pauseReason, now);
      const next = await tx.workOrder.update({
        where: { id: job.id },
        data: { ...data, status: to, version: { increment: 1 } },
      });
      await tx.workOrderEntry.create({
        data: {
          tenantId,
          workOrderId: job.id,
          actorName: link.name,
          kind: 'status',
          body: statusEntryBody(workOrderStatusLabel(flow, to), input.pauseReason, input.note, clockNote),
        },
      });
      await tx.workOrderContractor.update({ where: { id: link.id }, data: { lastUsedAt: now } });
      await tx.auditEvent.create({
        data: {
          tenantId,
          entityType: 'work_order',
          entityId: job.id,
          action: 'work_order.status',
          changes: {
            before: { status: current },
            after: { status: to },
            sla: clockNote,
            via: 'contractor_link',
            contractor: link.name,
          },
        },
      });
      if (next.ppmScheduleAssetId && effective === 'completed') {
        await recordPpmDone(tx, tenantId, next.ppmScheduleAssetId, localDate(now, PPM_TIME_ZONE));
      }
      if (next.requestId && (effective === 'completed' || reopened)) {
        await syncRequest(tx, tenantId, next.requestId, null);
      }
      return this.view(tx, { ...opened, job: { ...job, ...next } });
    });
  }

  @Post(':token/notes')
  async note(@Param('token') token: string, @Body() body: unknown): Promise<ContractorJob> {
    const input = parse(contractorNoteSchema, body);
    const { id, tenantId } = await this.locate(token);
    return withTenant(this.db, tenantId, async (tx) => {
      await lockWorkOrders(tx, tenantId);
      const opened = await this.open(tx, id, tenantId);
      const { link, job } = opened;
      if (CLOSED_FOR_NOTES.includes(behaviourOf(await loadWorkOrderWorkflow(tx, tenantId), job.status))) {
        throw new UnprocessableEntityException('This work order is closed to new notes.');
      }
      const now = new Date();
      await tx.workOrderEntry.create({
        data: { tenantId, workOrderId: job.id, actorName: link.name, kind: 'comment', body: input.body },
      });
      await tx.workOrder.update({ where: { id: job.id }, data: { firstResponseAt: job.firstResponseAt ?? now } });
      await tx.workOrderContractor.update({ where: { id: link.id }, data: { lastUsedAt: now } });
      await tx.auditEvent.create({
        data: {
          tenantId,
          entityType: 'work_order',
          entityId: job.id,
          action: 'work_order.comment',
          changes: { internal: false, via: 'contractor_link', contractor: link.name },
        },
      });
      return this.view(tx, opened);
    });
  }

  /** Answers a checklist step from the link. The same rules apply as for staff. */
  @Put(':token/checklist-items/:itemId')
  async answer(
    @Param('token') token: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
  ): Promise<ContractorJob> {
    const input = parse(answerChecklistItemSchema, body);
    const { id, tenantId } = await this.locate(token);
    return withTenant(this.db, tenantId, async (tx) => {
      await lockWorkOrders(tx, tenantId);
      const opened = await this.open(tx, id, tenantId);
      const { link, job } = opened;
      if (CLOSED_FOR_NOTES.includes(behaviourOf(await loadWorkOrderWorkflow(tx, tenantId), job.status))) {
        throw new UnprocessableEntityException('This work order is closed to changes.');
      }
      const { kind, answer } = await answerChecklistItem(tx, tenantId, job.id, itemId, input, { name: link.name });
      await tx.workOrderContractor.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } });
      await tx.auditEvent.create({
        data: {
          tenantId,
          entityType: 'work_order',
          entityId: job.id,
          action: 'work_order_checklist.answer',
          changes: {
            itemId,
            kind,
            answered: answer !== null,
            ...(kind === 'pass_fail' && answer ? { result: answer } : {}),
            via: 'contractor_link',
            contractor: link.name,
          },
        },
      });
      return this.view(tx, opened);
    });
  }
}
