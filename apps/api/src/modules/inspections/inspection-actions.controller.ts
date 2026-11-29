import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import { INSPECTION_TIME_ZONE, withTenant } from '@fmstead/db';
import {
  addDays,
  createInspectionActionSchema,
  INSPECTION_ACTION_DUE_DAYS,
  INSPECTION_ACTION_STATUSES,
  localDate,
  updateInspectionActionSchema,
  type InspectionSection,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { memberLabel, toAction } from './inspections-records';
import { canPerform, inspectionScope, missingInspection, staleRecord, withInspectionWrite } from './inspections-scope';

const include = {
  assignee: memberLabel,
  inspection: { select: { number: true, templateName: true, location: { select: { name: true } } } },
} as const;

const missingAction = () =>
  new NotFoundException({ code: 'inspection_action_not_found', message: 'Inspection action not found.' });

/**
 * Things to put right that inspections found. Failed questions raise them when an inspection is completed, and a
 * manager can add more by hand. The people who carry out inspections can work the ones they are given.
 */
@Controller('inspections/actions')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionActionsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('inspections.read')
  list(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('inspectionId') inspectionId?: string,
    @Query('mine') mine?: string,
  ) {
    const auth = req.auth!;
    const { tenantId, id: memberId } = auth.membership!;
    if (status && !(INSPECTION_ACTION_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException('Unknown status.');
    }
    if (inspectionId && !/^[0-9a-f-]{36}$/i.test(inspectionId)) throw new BadRequestException('Bad inspection.');
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspectionAction.findMany({
        where: {
          tenantId,
          inspection: inspectionScope(auth),
          ...(status ? { status } : {}),
          ...(inspectionId ? { inspectionId } : {}),
          ...(mine === '1' ? { assigneeId: memberId } : {}),
        },
        include,
        orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map(toAction);
    });
  }

  @Post()
  @RequirePermission('inspections.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createInspectionActionSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const inspection = await tx.inspection.findFirst({
        where: { ...inspectionScope(auth), id: input.inspectionId },
        select: { id: true, number: true, sections: true, status: true },
      });
      if (!inspection) throw missingInspection();
      if (inspection.status === 'cancelled') throw new UnprocessableEntityException('This inspection is cancelled.');
      if (input.itemKey) {
        const keys = (inspection.sections as unknown as InspectionSection[]).flatMap((s) => s.items.map((i) => i.key));
        if (!keys.includes(input.itemKey)) {
          throw new UnprocessableEntityException(`There is no question ${input.itemKey} on this inspection.`);
        }
        if (
          await tx.inspectionAction.findFirst({
            where: { tenantId, inspectionId: inspection.id, itemKey: input.itemKey },
          })
        ) {
          throw new UnprocessableEntityException('That question already has an action.');
        }
      }
      if (input.assigneeId && !(await canPerform(tx, tenantId, input.assigneeId))) {
        throw new UnprocessableEntityException('That person cannot carry out inspections.');
      }
      const dueOn =
        input.dueOn ?? addDays(localDate(new Date(), INSPECTION_TIME_ZONE), INSPECTION_ACTION_DUE_DAYS[input.priority]);
      const row = await tx.inspectionAction.create({
        data: {
          tenantId,
          inspectionId: inspection.id,
          itemKey: input.itemKey ?? null,
          title: input.title,
          description: input.description ?? null,
          priority: input.priority,
          dueOn: new Date(`${dueOn}T00:00:00Z`),
          assigneeId: input.assigneeId ?? null,
          createdById: auth.membership!.id,
        },
        include,
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_action.create',
          entityType: 'inspection_action',
          entityId: row.id,
          changes: { inspection: inspection.number, title: row.title, priority: row.priority, dueOn },
        },
        req.ip,
      );
      return toAction(row);
    });
  }

  /**
   * Changes an action. A manager can change anything. A person who carries out inspections can only move the status
   * and close note of an action given to them, or on an inspection given to them.
   */
  @Put(':id')
  @RequirePermission('inspections.perform')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateInspectionActionSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const memberId = auth.membership!.id;
      const before = await tx.inspectionAction.findFirst({
        where: { tenantId, id, inspection: inspectionScope(auth) },
        include: { inspection: { select: { assigneeId: true } } },
      });
      if (!before) throw missingAction();
      if (before.version !== input.version) throw staleRecord('action');
      const manager = auth.access?.permissions.has('inspections.manage');
      if (!manager) {
        const own = before.assigneeId === memberId || before.inspection.assigneeId === memberId;
        if (!own) throw missingAction();
        const forbidden = (['title', 'description', 'priority', 'dueOn', 'assigneeId'] as const).filter(
          (key) => input[key] !== undefined,
        );
        if (forbidden.length) {
          throw new UnprocessableEntityException(`Only a manager can change ${forbidden.join(', ')}.`);
        }
      }
      if (input.assigneeId && !(await canPerform(tx, tenantId, input.assigneeId))) {
        throw new UnprocessableEntityException('That person cannot carry out inspections.');
      }
      const status = input.status ?? before.status;
      const closing = status === 'done' || status === 'cancelled';
      if (before.status === 'done' || before.status === 'cancelled') {
        if (!manager || closing) throw new UnprocessableEntityException(`This action is ${before.status}.`);
      }
      const row = await tx.inspectionAction.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.dueOn !== undefined ? { dueOn: new Date(`${input.dueOn}T00:00:00Z`) } : {}),
          ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
          status,
          closedAt: closing ? (before.closedAt ?? new Date()) : null,
          closedNote: closing ? (input.closedNote !== undefined ? input.closedNote : before.closedNote) : null,
          version: { increment: 1 },
        },
        include,
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_action.update',
          entityType: 'inspection_action',
          entityId: id,
          changes: { title: row.title, status: row.status, before: { status: before.status } },
        },
        req.ip,
      );
      return toAction(row);
    });
  }
}
