import type { Prisma, PrismaClient } from '@prisma/client';
import { addDays, localDate } from '@fmstead/shared';
import { seedId } from './ids';
import { generateInspections, INSPECTION_TIME_ZONE } from './inspection-generator';
import { nextNumber } from './numbering';

const item = (key: string, label: string, kind: 'pass_fail' | 'yes_no' | 'number', evidenceOnFail = false) => ({
  key,
  label,
  kind,
  required: kind !== 'number',
  weight: 1,
  allowNa: true,
  evidenceOnFail,
});

const SECTIONS = [
  {
    title: 'Fire doors',
    items: [
      item('closes', 'Door closes fully and latches', 'pass_fail', true),
      item('gaps', 'Gaps around the door are even and under 4 mm', 'pass_fail'),
      item('seals', 'Intumescent and smoke seals intact', 'yes_no'),
      item('count', 'Doors checked', 'number'),
    ],
  },
] as const;

/**
 * The demo estate's inspections: a fire door form, a weekly schedule at Cardiff that has raised the inspections
 * within its lead time, and one finished inspection with a failed question and its actions. Dates are counted from the
 * day the demo is seeded, so there is always work coming up.
 */
export async function seedInspections(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const technician = seedId('membership:demo-estates:technician');
  const officer = seedId('membership:demo-estates:compliance');
  const location = seedId(`location:${slug}:CDF`);
  const today = localDate(new Date(), INSPECTION_TIME_ZONE);
  const sections = SECTIONS as unknown as Prisma.InputJsonValue;
  const asDate = (day: string) => new Date(day + 'T00:00:00Z');

  const templateId = seedId('inspection-template:demo-estates:fire-door');
  const scheduleId = seedId('inspection-schedule:demo-estates:fire-door-weekly');
  const doneId = seedId('inspection:demo-estates:fire-door-done');
  const finishedOn = addDays(today, -6);

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    await tx.inspectionTemplate.upsert({
      where: { id: templateId },
      create: {
        id: templateId,
        tenantId,
        name: 'Fire door check',
        description: 'A walk-round of the fire doors on a floor.',
        discipline: 'Fire safety',
        scoring: 'pass_fail',
        sections,
      },
      update: { sections },
    });
    await tx.inspectionSchedule.upsert({
      where: { id: scheduleId },
      create: {
        id: scheduleId,
        tenantId,
        name: 'Weekly fire door check, Cardiff',
        templateId,
        locationId: location,
        assigneeId: technician,
        unit: 'week',
        intervalCount: 1,
        startOn: asDate(addDays(today, -14)),
        leadDays: 7,
        createdById: officer,
      },
      update: { startOn: asDate(addDays(today, -14)) },
    });
    if (!(await tx.inspection.findFirst({ where: { tenantId, id: doneId }, select: { id: true } }))) {
      await tx.inspection.create({
        data: {
          id: doneId,
          tenantId,
          number: await nextNumber(tx, tenantId, 'inspection'),
          templateId,
          templateName: 'Fire door check',
          sections,
          scoring: 'pass_fail',
          passMarkPercent: 80,
          locationId: location,
          assigneeId: technician,
          scheduledOn: asDate(finishedOn),
          status: 'completed',
          startedAt: new Date(finishedOn + 'T09:00:00Z'),
          completedAt: new Date(finishedOn + 'T10:15:00Z'),
          completedById: technician,
          outcome: 'fail',
          scorePercent: 66.7,
          createdById: officer,
          answers: {
            create: [
              ['closes', 'fail', null, 'Door 2.14 drags on the frame'],
              ['gaps', 'pass', null, null],
              ['seals', 'yes', null, null],
              ['count', null, 12, null],
            ].map(([itemKey, value, numberValue, note]) => ({
              itemKey: itemKey as string,
              value: value as string | null,
              numberValue: numberValue as number | null,
              note: note as string | null,
              answeredAt: new Date(finishedOn + 'T09:30:00Z'),
              answeredById: technician,
            })),
          },
          actions: {
            create: [
              {
                itemKey: 'closes',
                title: 'Put right: Door closes fully and latches',
                description: 'Door 2.14 drags on the frame',
                priority: 'medium',
                dueOn: asDate(addDays(finishedOn, 14)),
                assigneeId: technician,
                status: 'in_progress',
                createdById: technician,
              },
              {
                title: 'Replace the damaged smoke seal on door 1.03',
                priority: 'high',
                dueOn: asDate(addDays(finishedOn, 7)),
                assigneeId: technician,
                status: 'done',
                closedAt: new Date(addDays(finishedOn, 3) + 'T14:00:00Z'),
                closedNote: 'Seal replaced and tested.',
                createdById: officer,
              },
            ],
          },
        },
      });
    }
    await generateInspections(tx, { tenantId, today, scheduleId });
  });
}
