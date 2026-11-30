import type { Prisma, PrismaClient } from '@prisma/client';
import { addDays, localDate } from '@fmstead/shared';
import { seedId } from './ids';
import { generateInspections, INSPECTION_TIME_ZONE } from './inspection-generator';
import { nextNumber } from './numbering';

const STOPS = [
  ['plant-room', 'Plant room door', 'Check it is locked and the room is clear of stored items.', true],
  ['car-park', 'Car park gate', 'Gate closes and latches, and the lighting is on.', true],
  ['fire-panel', 'Fire alarm panel', 'No faults or alarms showing.', true],
  ['roof-hatch', 'Roof hatch', 'Only if it is safe and dry. Check the hatch is secured.', false],
] as const;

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

const walkaroundQuestion = (
  key: string,
  label: string,
  extra: Record<string, unknown> = {},
  kind: 'pass_fail' | 'photo' | 'asset_scan' = 'pass_fail',
) => ({ key, label, kind, required: true, weight: 1, allowNa: true, evidenceOnFail: false, ...extra });

/** A monthly fire safety walkaround that uses the form builder's rules, show-if, scoring weights and help text. */
const WALKAROUND_SECTIONS = [
  {
    title: 'Escape routes',
    items: [
      walkaroundQuestion('routes_clear', 'Are all escape routes clear of obstruction?', {
        rules: [{ when: 'fail', requirePhoto: true, requireNote: false, raise: { priority: 'high' }, notify: false }],
      }),
      walkaroundQuestion('exits_open', 'Are final exit doors easily openable without a key?'),
    ],
  },
  {
    title: 'Fire doors',
    items: [
      walkaroundQuestion('doors_close', 'Fire doors close fully onto the frame unaided', {
        weight: 3,
        guidance: 'Close the door from fully open. It should latch without assistance.',
        rules: [
          {
            when: 'fail',
            requirePhoto: true,
            requireNote: false,
            raise: { priority: 'high', category: 'Fire doors' },
            notify: true,
          },
        ],
      }),
      walkaroundQuestion('door_seals', 'Intumescent strips and smoke seals intact'),
      walkaroundQuestion(
        'door_photo',
        'Photo of any defective door',
        { required: false, showIf: { key: 'doors_close', equals: 'fail' } },
        'photo',
      ),
    ],
  },
  {
    title: 'Fire alarm and extinguishers',
    items: [
      walkaroundQuestion('panel_faults', 'Fire alarm panel shows no faults', { allowNa: false }),
      walkaroundQuestion('extinguishers', 'Extinguishers in place, in date, pin intact'),
      walkaroundQuestion('extinguisher_tag', 'Scan asset tag', { required: false }, 'asset_scan'),
    ],
  },
];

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
    const walkaroundId = seedId('inspection-template:demo-estates:fire-walkaround');
    const walkaround = WALKAROUND_SECTIONS as unknown as Prisma.InputJsonValue;
    await tx.inspectionTemplate.upsert({
      where: { id: walkaroundId },
      create: {
        id: walkaroundId,
        tenantId,
        name: 'Monthly fire safety walkaround',
        description:
          'Escape routes, fire doors, the alarm panel and extinguishers, with a photo and a job for each failure.',
        discipline: 'Fire safety',
        scoring: 'score',
        passMarkPercent: 80,
        sections: walkaround,
      },
      update: { sections: walkaround },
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
    await seedRound(tx, { tenantId, location, technician, officer, today });
  });
}

/** An evening round at Cardiff with four checkpoints, one walk finished yesterday and a walk in progress today. */
async function seedRound(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; location: string; technician: string; officer: string; today: string },
): Promise<void> {
  const { tenantId, location, technician, officer, today } = input;
  const slug = 'demo-estates';
  const roundId = seedId(`inspection-round:${slug}:evening`);
  await tx.inspectionRound.upsert({
    where: { id: roundId },
    create: {
      id: roundId,
      tenantId,
      name: 'Evening security and safety round, Cardiff',
      description: 'A walk of the site before it is locked up.',
      locationId: location,
      assigneeId: technician,
      createdById: officer,
    },
    update: {},
  });
  const stops: { id: string; label: string; required: boolean }[] = [];
  for (const [index, [key, label, instructions, required]] of STOPS.entries()) {
    const id = seedId(`round-checkpoint:${slug}:${key}`);
    stops.push({ id, label, required });
    await tx.roundCheckpoint.upsert({
      where: { id },
      create: {
        id,
        tenantId,
        roundId,
        label,
        instructions,
        required,
        // Fixed, so a label printed from the demo keeps working after a reseed.
        code: seedId(`round-code:${slug}:${key}`).replace(/-/g, ''),
        position: index,
      },
      update: {},
    });
  }
  const snapshot = stops.map((s, position) => ({ ...s, position }));
  const yesterday = addDays(today, -1);
  const walks = [
    { key: 'done', status: 'completed', at: `${yesterday}T18:00:00Z`, scanned: stops.length, issue: 'car-park' },
    { key: 'open', status: 'in_progress', at: `${today}T06:00:00Z`, scanned: 2, issue: null },
  ] as const;
  for (const walk of walks) {
    const id = seedId(`round-run:${slug}:${walk.key}`);
    if (await tx.inspectionRoundRun.findFirst({ where: { tenantId, id }, select: { id: true } })) continue;
    await tx.inspectionRoundRun.create({
      data: {
        id,
        tenantId,
        roundId,
        roundName: 'Evening security and safety round, Cardiff',
        locationId: location,
        checkpoints: snapshot,
        status: walk.status,
        startedById: technician,
        startedAt: new Date(walk.at),
        endedAt: walk.status === 'completed' ? new Date(yesterday + 'T18:25:00Z') : null,
        scans: {
          create: stops.slice(0, walk.scanned).map((stop, index) => ({
            checkpointId: stop.id,
            method: index % 2 === 0 ? 'qr' : 'nfc',
            outcome: walk.issue && stop.id === seedId(`round-checkpoint:${slug}:${walk.issue}`) ? 'issue' : 'ok',
            note:
              walk.issue && stop.id === seedId(`round-checkpoint:${slug}:${walk.issue}`)
                ? 'Gate latch sticks; the chain is slack'
                : null,
            scannedAt: new Date(new Date(walk.at).getTime() + (index + 1) * 5 * 60_000),
            scannedById: technician,
          })),
        },
      },
    });
  }
}
