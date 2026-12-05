import type { PrismaClient } from '@prisma/client';
import { seedId } from './ids';

/**
 * The demo organisation's permits to work: one hot works permit in progress with isolations, one still to approve,
 * and one closed, so every part of the list has something to show. Times are relative to the seed run, so the
 * live one is always in date.
 */
export async function seedPermits(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const manager = seedId(`membership:${slug}:manager`);
  const compliance = seedId(`membership:${slug}:compliance`);
  const contractorId = seedId(`contractor:${slug}:sparks`);
  const location = (code: string) => seedId(`location:${slug}:${code}`);
  const hoursFrom = (hours: number) => new Date(Date.now() + hours * 3_600_000);

  const records = [
    {
      key: 'brazing',
      number: 'PTW-0001',
      type: 'hot_works',
      title: 'Brazing on LTHW pipework',
      scope: 'Brazing a joint on the low temperature hot water flow in plant room B1.',
      locationId: location('CDF-PLANT'),
      contractorId: null as string | null,
      ramsId: null as string | null,
      receiverName: 'Tom Price',
      controls: [
        'Fire alarm zone 3 isolated',
        'Combustibles removed within 10 m',
        'Fire extinguisher at the work area',
        'Fire blanket in place',
      ],
      validFrom: hoursFrom(-2),
      validUntil: hoursFrom(6),
      fireWatchMinutes: 60,
      status: 'accepted',
      requestedById: manager,
      approvedById: compliance,
      approvedAt: hoursFrom(-3),
      issuedById: compliance,
      issuedAt: hoursFrom(-2.5),
      acceptedById: manager,
      acceptedAt: hoursFrom(-2),
      isolations: [
        { ref: 'ISO-221', description: 'Fire alarm zone 3', state: 'isolated' },
        {
          ref: 'LOTO-118',
          description: 'Gas valve GV-B1-02',
          lockNumber: 'L-118',
          tagNumber: 'T-118',
          state: 'isolated',
        },
      ],
    },
    {
      key: 'roof',
      number: 'PTW-0002',
      type: 'roof_access',
      title: 'Roof access for gutter clearance',
      scope: 'Clearing gutters on the main roof from the access ladder.',
      locationId: location('CDF'),
      contractorId: null as string | null,
      ramsId: null as string | null,
      receiverName: 'Tom Price',
      controls: ['Edge protection in place', 'Two people on site', 'Wind below 25 mph'],
      validFrom: hoursFrom(24),
      validUntil: hoursFrom(30),
      fireWatchMinutes: null,
      status: 'requested',
      requestedById: manager,
      isolations: [],
    },
    {
      key: 'isolation',
      number: 'PTW-0003',
      type: 'electrical_isolation',
      title: 'Isolate distribution board DB-2',
      scope: 'Isolating DB-2 so the sub-main can be inspected.',
      locationId: location('CDF-B1'),
      contractorId,
      ramsId: seedId(`rams:${slug}:lamps-at-height`),
      receiverName: 'Cara Lloyd',
      controls: ['Circuit proved dead', 'Warning signs on the board'],
      validFrom: hoursFrom(-80),
      validUntil: hoursFrom(-72),
      fireWatchMinutes: null,
      status: 'closed',
      requestedById: manager,
      approvedById: compliance,
      approvedAt: hoursFrom(-82),
      issuedById: compliance,
      issuedAt: hoursFrom(-81),
      acceptedById: manager,
      acceptedAt: hoursFrom(-80),
      completedById: manager,
      completedAt: hoursFrom(-74),
      closedById: compliance,
      closedAt: hoursFrom(-73),
      isolations: [
        { ref: 'LOTO-090', description: 'Distribution board DB-2 main switch', lockNumber: 'L-90', state: 'restored' },
      ],
    },
  ];

  for (const record of records) {
    const { isolations, key, ...fields } = record;
    const id = seedId(`permit:${slug}:${key}`);
    await db.permit.upsert({
      where: { id },
      update: { ...fields },
      create: { id, tenantId, ...fields },
    });
    for (const iso of isolations) {
      const isoId = seedId(`permit-isolation:${slug}:${key}:${iso.ref}`);
      const data = {
        description: iso.description,
        lockNumber: 'lockNumber' in iso ? iso.lockNumber : null,
        tagNumber: 'tagNumber' in iso ? iso.tagNumber : null,
        state: iso.state,
        appliedAt: iso.state === 'planned' ? null : (fields.acceptedAt ?? null),
        restoredAt: iso.state === 'restored' ? (fields.closedAt ?? null) : null,
      };
      await db.permitIsolation.upsert({
        where: { id: isoId },
        update: data,
        create: { id: isoId, tenantId, permitId: id, ref: iso.ref, ...data },
      });
    }
  }

  // New permits people raise carry on from the seeded numbers.
  await db.$executeRaw`
    INSERT INTO number_sequence (id, tenant_id, key, format, next_value, updated_at)
    VALUES (gen_random_uuid(), ${tenantId}::uuid, 'permit', 'PTW-{0000}', 4, now())
    ON CONFLICT (tenant_id, key)
    DO UPDATE SET next_value = GREATEST(number_sequence.next_value, EXCLUDED.next_value)`;
}
