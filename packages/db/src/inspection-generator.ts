import type { Prisma } from '@prisma/client';
import { addDays, firstOccurrenceOnOrAfter, nextOccurrenceAfter, type PpmCalendarUnit } from '@fmstead/shared';
import type { Tx } from './index';
import { nextNumber } from './numbering';

/** Where the dates of scheduled inspections are read from the clock: the UK. */
export const INSPECTION_TIME_ZONE = 'Europe/London';
/** A long lead and a short interval would raise a great many inspections at once. This caps one schedule, one run. */
const MAX_PER_SCHEDULE_PER_RUN = 12;
const BATCH = 100;

const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(value + 'T00:00:00Z');

export interface InspectionGenerateResult {
  created: number;
  inspections: string[];
}

/** The due days of a schedule that fall from `today` to the end of its lead time. */
export function dueDays(
  schedule: { startOn: string; endsOn: string | null; unit: PpmCalendarUnit; interval: number; leadDays: number },
  today: string,
): string[] {
  const horizon = addDays(today, schedule.leadDays);
  const days: string[] = [];
  let due = firstOccurrenceOnOrAfter(schedule.startOn, schedule.unit, schedule.interval, today);
  while (due <= horizon && (!schedule.endsOn || due <= schedule.endsOn) && days.length < MAX_PER_SCHEDULE_PER_RUN) {
    days.push(due);
    due = nextOccurrenceAfter(schedule.startOn, schedule.unit, schedule.interval, due);
  }
  return days;
}

/**
 * Raises an inspection for each due day that falls within a schedule's lead time. Safe to run again and again: a day
 * that already has an inspection (done, cancelled or waiting) is never raised twice, and a late run never moves a
 * day. Days before today are not raised. Call it inside a `withTenant` transaction. `today` is a calendar day in
 * the UK.
 */
export async function generateInspections(
  tx: Tx,
  options: { tenantId: string; today: string; scheduleId?: string },
): Promise<InspectionGenerateResult> {
  const { tenantId, today } = options;
  // The lock the API takes for inspection writes, so a run and an edit never interleave.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'inspections:' + tenantId}))`;
  const result: InspectionGenerateResult = { created: 0, inspections: [] };
  let after: string | undefined;
  for (;;) {
    const rows = await tx.inspectionSchedule.findMany({
      where: {
        tenantId,
        active: true,
        AND: [...(options.scheduleId ? [{ id: options.scheduleId }] : []), ...(after ? [{ id: { gt: after } }] : [])],
        template: { active: true },
        OR: [{ endsOn: null }, { endsOn: { gte: asDate(today) } }],
      },
      include: { template: true, asset: { select: { status: true, locationId: true } } },
      orderBy: { id: 'asc' },
      take: BATCH,
    });
    const performers = await performerIds(
      tx,
      tenantId,
      rows.flatMap((row) => (row.assigneeId ? [row.assigneeId] : [])),
    );
    for (const schedule of rows) await raiseFor(tx, tenantId, today, schedule, performers, result);
    if (rows.length < BATCH) break;
    after = rows.at(-1)!.id;
  }
  return result;
}

type ScheduleRow = Prisma.InspectionScheduleGetPayload<{
  include: { template: true; asset: { select: { status: true; locationId: true } } };
}>;

/** Of these people, the ones still active whose role lets them carry out inspections. */
async function performerIds(tx: Tx, tenantId: string, memberIds: string[]): Promise<Set<string>> {
  if (!memberIds.length) return new Set();
  const members = await tx.membership.findMany({
    where: { tenantId, id: { in: [...new Set(memberIds)] }, status: 'active' },
    select: { id: true, role: true },
  });
  const roles = await tx.role.findMany({
    where: { tenantId, key: { in: [...new Set(members.map((m) => m.role))] } },
    select: { key: true, permissions: true },
  });
  const allowed = new Set(roles.filter((r) => r.permissions.includes('inspections.perform')).map((r) => r.key));
  return new Set(members.filter((m) => allowed.has(m.role)).map((m) => m.id));
}

async function raiseFor(
  tx: Tx,
  tenantId: string,
  today: string,
  schedule: ScheduleRow,
  performers: Set<string>,
  result: InspectionGenerateResult,
) {
  const days = dueDays(
    {
      startOn: dayOf(schedule.startOn),
      endsOn: schedule.endsOn ? dayOf(schedule.endsOn) : null,
      unit: schedule.unit as PpmCalendarUnit,
      interval: schedule.intervalCount,
      leadDays: schedule.leadDays,
    },
    today,
  );
  if (!days.length || schedule.asset?.status === 'decommissioned') return;
  // An asset that has moved to another location is no longer inspected under this schedule.
  if (schedule.asset && schedule.asset.locationId !== schedule.locationId) return;
  const existing = new Set(
    (
      await tx.inspection.findMany({
        where: { tenantId, scheduleId: schedule.id, scheduledOn: { in: days.map(asDate) } },
        select: { scheduledOn: true },
      })
    ).map((row) => dayOf(row.scheduledOn!)),
  );
  // Someone who has left, been switched off or can no longer carry out inspections is not given the work.
  const assigneeId = schedule.assigneeId && performers.has(schedule.assigneeId) ? schedule.assigneeId : null;
  for (const due of days) {
    if (existing.has(due)) continue;
    const row = await tx.inspection.create({
      data: {
        tenantId,
        number: await nextNumber(tx, tenantId, 'inspection'),
        templateId: schedule.templateId,
        templateName: schedule.template.name,
        sections: schedule.template.sections as Prisma.InputJsonValue,
        scoring: schedule.template.scoring,
        passMarkPercent: schedule.template.passMarkPercent,
        locationId: schedule.locationId,
        assetId: schedule.assetId,
        assigneeId,
        scheduledOn: asDate(due),
        scheduleId: schedule.id,
        createdById: schedule.createdById,
      },
    });
    await tx.auditEvent.create({
      data: {
        tenantId,
        entityType: 'inspection',
        entityId: row.id,
        action: 'inspection.generate',
        changes: { number: row.number, scheduleId: schedule.id, schedule: schedule.name, scheduledOn: due },
      },
    });
    result.created += 1;
    result.inspections.push(row.id);
  }
}
