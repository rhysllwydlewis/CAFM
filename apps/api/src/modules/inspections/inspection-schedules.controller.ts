import {
  Body,
  Controller,
  ConflictException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { generateInspections, INSPECTION_TIME_ZONE, withTenant, type Tx } from '@fmstead/db';
import {
  createInspectionScheduleSchema,
  firstOccurrenceOnOrAfter,
  localDate,
  updateInspectionScheduleSchema,
  type PpmCalendarUnit,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { locationScope } from '../locations/location-tree';
import { memberLabel, toDay, toSchedule } from './inspections-records';
import { canPerform, missingTemplate, staleRecord, visibleLocation, withInspectionWrite } from './inspections-scope';

const include = {
  template: { select: { name: true } },
  location: { select: { name: true } },
  assignee: memberLabel,
} as const;

/** The next due day from today, or null when the schedule has ended or is switched off. */
function nextDue(
  row: { startOn: Date; endsOn: Date | null; unit: string; intervalCount: number; active: boolean },
  today: string,
) {
  if (!row.active) return null;
  const next = firstOccurrenceOnOrAfter(toDay(row.startOn), row.unit as PpmCalendarUnit, row.intervalCount, today);
  return row.endsOn && next > toDay(row.endsOn) ? null : next;
}

/** Recurring inspections: which form, where, how often, and how far ahead each one is raised. */
@Controller('inspections/schedules')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionSchedulesController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('inspections.read')
  list(@Req() req: Request) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const today = localDate(new Date(), INSPECTION_TIME_ZONE);
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspectionSchedule.findMany({
        where: { tenantId, location: locationScope(auth) },
        include,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map((row) => toSchedule(row, nextDue(row, today)));
    });
  }

  @Get(':id')
  @RequirePermission('inspections.read')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const today = localDate(new Date(), INSPECTION_TIME_ZONE);
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.inspectionSchedule.findFirst({
        where: { tenantId, id, location: locationScope(auth) },
        include,
      });
      if (!row) throw scheduleNotFound();
      return toSchedule(row, nextDue(row, today));
    });
  }

  @Post()
  @RequirePermission('inspections.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createInspectionScheduleSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      await this.check(tx, auth, input);
      const row = await tx.inspectionSchedule
        .create({
          data: {
            tenantId,
            name: input.name,
            templateId: input.templateId,
            locationId: input.locationId,
            assetId: input.assetId ?? null,
            assigneeId: input.assigneeId ?? null,
            unit: input.unit,
            intervalCount: input.interval,
            startOn: new Date(`${input.startOn}T00:00:00Z`),
            endsOn: input.endsOn ? new Date(`${input.endsOn}T00:00:00Z`) : null,
            leadDays: input.leadDays,
            createdById: auth.membership!.id,
          },
          include,
        })
        .catch(nameTaken);
      await audit(
        tx,
        auth,
        {
          action: 'inspection_schedule.create',
          entityType: 'inspection_schedule',
          entityId: row.id,
          changes: { name: row.name, template: row.template.name, locationId: row.locationId, unit: row.unit },
        },
        req.ip,
      );
      return this.raised(tx, tenantId, row);
    });
  }

  @Put(':id')
  @RequirePermission('inspections.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateInspectionScheduleSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await tx.inspectionSchedule.findFirst({
        where: { tenantId, id, location: locationScope(auth) },
      });
      if (!before) throw scheduleNotFound();
      if (before.version !== input.version) throw staleRecord('schedule');
      // Switching a schedule off must still work after its form is retired.
      await this.check(tx, auth, input, input.active || input.templateId !== before.templateId);
      const row = await tx.inspectionSchedule
        .update({
          where: { id },
          data: {
            name: input.name,
            templateId: input.templateId,
            locationId: input.locationId,
            assetId: input.assetId ?? null,
            assigneeId: input.assigneeId ?? null,
            unit: input.unit,
            intervalCount: input.interval,
            startOn: new Date(`${input.startOn}T00:00:00Z`),
            endsOn: input.endsOn ? new Date(`${input.endsOn}T00:00:00Z`) : null,
            leadDays: input.leadDays,
            active: input.active,
            version: { increment: 1 },
          },
          include,
        })
        .catch(nameTaken);
      await audit(
        tx,
        auth,
        {
          action: 'inspection_schedule.update',
          entityType: 'inspection_schedule',
          entityId: id,
          changes: { name: row.name, active: row.active, before: { name: before.name, active: before.active } },
        },
        req.ip,
      );
      return this.raised(tx, tenantId, row);
    });
  }

  /** The form, place, asset and person must all be usable, and the person must be able to carry out inspections. */
  private async check(
    tx: Tx,
    auth: AuthContext,
    input: { templateId: string; locationId: string; assetId?: string; assigneeId?: string },
    needsActiveForm = true,
  ) {
    const tenantId = auth.membership!.tenantId;
    const form = await tx.inspectionTemplate.findFirst({
      where: { tenantId, id: input.templateId, ...(needsActiveForm ? { active: true } : {}) },
      select: { id: true },
    });
    if (!form) {
      throw missingTemplate();
    }
    await visibleLocation(tx, auth, input.locationId);
    if (input.assetId) {
      const asset = await tx.asset.findFirst({
        where: { tenantId, id: input.assetId, locationId: input.locationId },
        select: { id: true },
      });
      if (!asset) throw new UnprocessableEntityException('That asset is not at this location.');
    }
    if (input.assigneeId && !(await canPerform(tx, tenantId, input.assigneeId))) {
      throw new UnprocessableEntityException('That person cannot carry out inspections.');
    }
  }

  /** Raises the inspections now within the lead time, so a new or changed schedule shows its work at once. */
  private async raised(tx: Tx, tenantId: string, row: Parameters<typeof toSchedule>[0]) {
    const today = localDate(new Date(), INSPECTION_TIME_ZONE);
    const result = row.active ? await generateInspections(tx, { tenantId, today, scheduleId: row.id }) : null;
    return { ...toSchedule(row, nextDue(row, today)), raised: result?.created ?? 0 };
  }
}

function scheduleNotFound() {
  return new NotFoundException({
    code: 'inspection_schedule_not_found',
    message: 'Inspection schedule not found.',
  });
}

function nameTaken(error: unknown): never {
  if ((error as { code?: string }).code === 'P2002') {
    throw new ConflictException('An inspection schedule with that name already exists.');
  }
  throw error;
}
