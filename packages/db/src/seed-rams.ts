import type { PrismaClient } from '@prisma/client';
import { seedId } from './ids';

/**
 * The demo organisation's risk assessments and method statements: one approved (two versions), one waiting for
 * review and one still being written, so every state of the list has something to show.
 */
export async function seedRams(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const author = seedId(`membership:${slug}:compliance`);
  const reviewer = seedId(`membership:${slug}:manager`);
  const contractorId = seedId(`contractor:${slug}:sparks`);
  const at = (value: string) => new Date(value);
  const day = (value: string) => new Date(`${value}T00:00:00Z`);

  const hazards = (items: [string, 'low' | 'medium' | 'high', string][]) =>
    items.map(([hazard, risk, controls]) => ({ hazard, risk, controls }));

  const records = [
    {
      key: 'lamps-at-height',
      number: 'RAMS-0001',
      title: 'Changing lamps at height',
      contractorId,
      status: 'approved',
      approvedVersion: 2,
      versions: [
        {
          version: 1,
          status: 'superseded',
          activity: 'Replace failed lamps in the Cardiff warehouse from a podium step.',
          hazards: hazards([['Fall from height', 'medium', 'Podium step with guard rails, one person below.']]),
          methodSteps: ['Isolate the circuit', 'Set up the podium step', 'Replace the lamp', 'Restore and test'],
          ppe: ['Hard hat', 'Safety boots'],
          validUntil: '2027-06-30',
          submittedById: author,
          submittedAt: '2026-09-01T09:00:00Z',
          decidedById: reviewer,
          decidedAt: '2026-09-02T10:00:00Z',
          decisionNote: null,
        },
        {
          version: 2,
          status: 'approved',
          activity: 'Replace failed lamps in the Cardiff warehouse from a podium step, with forklifts stopped.',
          hazards: hazards([
            ['Fall from height', 'medium', 'Podium step with guard rails, one person below.'],
            ['Forklift traffic', 'high', 'The aisle is closed and signed while work is under way.'],
          ]),
          methodSteps: [
            'Close the aisle and put out signs',
            'Isolate the circuit',
            'Set up the podium step',
            'Replace the lamp',
            'Restore, test and reopen the aisle',
          ],
          ppe: ['Hard hat', 'Safety boots', 'High-visibility vest'],
          validUntil: '2027-12-31',
          submittedById: author,
          submittedAt: '2026-11-10T09:00:00Z',
          decidedById: reviewer,
          decidedAt: '2026-11-11T10:00:00Z',
          decisionNote: null,
        },
      ],
    },
    {
      key: 'roof-access',
      number: 'RAMS-0002',
      title: 'Roof access for gutter clearing',
      contractorId: seedId(`contractor:${slug}:dragon-roofing`),
      status: 'submitted',
      approvedVersion: null,
      versions: [
        {
          version: 1,
          status: 'submitted',
          activity: 'Clear the gutters on the Cardiff office roof from a fixed ladder and the flat roof.',
          hazards: hazards([
            ['Fall from the roof edge', 'high', 'Edge protection in place before anyone walks on the roof.'],
            ['Fragile roof lights', 'high', 'Covered and marked before work starts.'],
          ]),
          methodSteps: ['Check the weather', 'Fit edge protection', 'Clear the gutters', 'Remove edge protection'],
          ppe: ['Harness', 'Hard hat', 'Gloves'],
          validUntil: '2027-12-31',
          submittedById: author,
          submittedAt: '2026-12-01T09:00:00Z',
          decidedById: null,
          decidedAt: null,
          decisionNote: null,
        },
      ],
    },
    {
      key: 'electrical-isolation',
      number: 'RAMS-0003',
      title: 'Electrical isolation for panel work',
      contractorId: null,
      status: 'draft',
      approvedVersion: null,
      versions: [
        {
          version: 1,
          status: 'draft',
          activity: 'Isolate a distribution board so a circuit breaker can be changed.',
          hazards: hazards([['Electric shock', 'high', 'Isolate, lock off, prove dead.']]),
          methodSteps: ['Agree the shutdown', 'Isolate and lock off', 'Prove dead', 'Change the breaker'],
          ppe: ['Insulated gloves'],
          validUntil: null,
          submittedById: null,
          submittedAt: null,
          decidedById: null,
          decidedAt: null,
          decisionNote: null,
        },
      ],
    },
  ];

  for (const record of records) {
    const id = seedId(`rams:${slug}:${record.key}`);
    const createdAt = at('2026-08-20T09:00:00Z');
    await db.rams.upsert({
      where: { id },
      update: { title: record.title, status: record.status, approvedVersion: record.approvedVersion },
      create: {
        id,
        tenantId,
        number: record.number,
        title: record.title,
        contractorId: record.contractorId,
        latestVersion: record.versions.length,
        approvedVersion: record.approvedVersion,
        status: record.status,
        createdById: author,
        createdAt,
      },
    });
    for (const v of record.versions) {
      const versionId = seedId(`rams-version:${slug}:${record.key}:${v.version}`);
      const data = {
        activity: v.activity,
        hazards: v.hazards,
        methodSteps: v.methodSteps,
        ppe: v.ppe,
        validUntil: v.validUntil ? day(v.validUntil) : null,
        status: v.status,
        submittedById: v.submittedById,
        submittedAt: v.submittedAt ? at(v.submittedAt) : null,
        decidedById: v.decidedById,
        decidedAt: v.decidedAt ? at(v.decidedAt) : null,
        decisionNote: v.decisionNote,
      };
      await db.ramsVersion.upsert({
        where: { id: versionId },
        update: data,
        create: { id: versionId, tenantId, ramsId: id, version: v.version, ...data },
      });
    }
  }

  // New RAMS people add carry on from the seeded numbers.
  await db.$executeRaw`
    INSERT INTO number_sequence (id, tenant_id, key, format, next_value, updated_at)
    VALUES (gen_random_uuid(), ${tenantId}::uuid, 'rams', 'RAMS-{0000}', 4, now())
    ON CONFLICT (tenant_id, key)
    DO UPDATE SET next_value = GREATEST(number_sequence.next_value, EXCLUDED.next_value)`;
}
