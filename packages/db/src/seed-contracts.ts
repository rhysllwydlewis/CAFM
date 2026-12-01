import type { PrismaClient } from '@prisma/client';
import { addDays, addMonths, localDate } from '@fmstead/shared';
import { seedId } from './ids';
import { nextNumber } from './numbering';

/**
 * The demo organisation's contracts: a client contract for three schools with its own service levels, a supplier
 * contract, one that is nearly at its notice date and a draft. Dates are counted from the day the demo is seeded, so
 * the dates to watch stay true. Only the client contract covers places, so jobs raised at the other sites are
 * unaffected.
 */
export async function seedContracts(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const manager = seedId(`membership:${slug}:manager`);
  const today = localDate(new Date(), 'Europe/London');
  const date = (value: string) => new Date(`${value}T00:00:00Z`);

  const contracts = [
    {
      key: 'total-fm',
      name: 'Total FM: Riverside Academy Trust',
      kind: 'client',
      counterparty: 'Riverside Academy Trust',
      reference: 'RAT-TFM-2025',
      status: 'active',
      startsOn: addMonths(today, -19),
      endsOn: addMonths(today, 17),
      noticeDays: 270,
      annualValueMinor: 68_400_000,
      scope:
        'Hard and soft facilities services to three schools: reactive repairs, planned maintenance, statutory compliance and a helpdesk, against the service levels below.',
      ownerId: manager,
      escalation: [
        { name: 'Morgan Ellis', role: 'Contract manager', email: 'manager@demo.example' },
        { name: 'Helpdesk duty manager', role: 'Out of hours', phone: '029 2000 0000' },
      ],
      sites: ['RVL', 'SFG', 'LLD'],
      levels: [
        [1, 15, 60, 240, false],
        [2, 60, 240, 1440, true],
        [3, 240, 4320, 14400, true],
        [4, 1440, 14400, 43200, true],
      ] as const,
      dates: [{ label: 'Annual price review', on: addDays(today, 45) }],
    },
    {
      key: 'lifts',
      name: 'Lift maintenance and repair',
      kind: 'supplier',
      counterparty: 'Apex Lifts Ltd',
      reference: 'APX-2024-17',
      status: 'active',
      startsOn: addMonths(today, -30),
      endsOn: addMonths(today, 6),
      noticeDays: 90,
      annualValueMinor: 1_860_000,
      scope: 'Quarterly servicing of all passenger lifts, with a four-hour attendance to a trapped passenger.',
      ownerId: manager,
      escalation: [{ name: 'Apex Lifts control room', role: 'Callouts', phone: '0800 000 1234' }],
      sites: ['CDF'],
      levels: [[1, 15, 240, 480, false]] as const,
      dates: [],
    },
    {
      key: 'grounds',
      name: 'Grounds maintenance',
      kind: 'supplier',
      counterparty: 'Greenfield Landscapes',
      status: 'active',
      startsOn: addMonths(today, -22),
      endsOn: addDays(today, 100),
      noticeDays: 75,
      autoRenews: true,
      annualValueMinor: 3_240_000,
      scope: 'Mowing, hedges and winter gritting at Cardiff HQ. Renews each year unless notice is given.',
      ownerId: null,
      escalation: [],
      sites: ['CDF'],
      levels: [] as const,
      dates: [],
    },
    {
      key: 'security',
      name: 'Manned guarding (proposed)',
      kind: 'supplier',
      counterparty: 'Castle Security Services',
      status: 'draft',
      startsOn: addDays(today, 60),
      endsOn: addMonths(today, 36),
      noticeDays: 90,
      annualValueMinor: 5_400_000,
      scope: 'Out of hours guarding and patrols. Not yet signed.',
      ownerId: null,
      escalation: [],
      sites: [],
      levels: [] as const,
      dates: [],
    },
  ];

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    for (const c of contracts) {
      const id = seedId(`contract:${slug}:${c.key}`);
      const existing = await tx.contract.findUnique({ where: { id }, select: { id: true } });
      const data = {
        name: c.name,
        kind: c.kind,
        counterparty: c.counterparty,
        reference: c.reference ?? null,
        status: c.status,
        startsOn: date(c.startsOn),
        endsOn: date(c.endsOn),
        autoRenews: 'autoRenews' in c ? c.autoRenews : false,
        noticeDays: c.noticeDays,
        annualValueMinor: c.annualValueMinor,
        scope: c.scope,
        ownerId: c.ownerId,
        escalation: c.escalation,
      };
      if (existing) await tx.contract.update({ where: { id }, data });
      else
        await tx.contract.create({
          data: { id, tenantId, number: await nextNumber(tx, tenantId, 'contract'), ...data },
        });
      await tx.contractSla.deleteMany({ where: { tenantId, contractId: id } });
      await tx.contractSla.createMany({
        data: c.levels.map(([priority, respondMinutes, attendMinutes, fixMinutes, businessHours]) => ({
          tenantId,
          contractId: id,
          priority,
          respondMinutes,
          attendMinutes,
          fixMinutes,
          businessHours,
        })),
      });
      await tx.contractLocation.deleteMany({ where: { tenantId, contractId: id } });
      await tx.contractLocation.createMany({
        data: c.sites.map((code) => ({ tenantId, contractId: id, locationId: seedId(`location:${slug}:${code}`) })),
      });
      await tx.contractDate.deleteMany({ where: { tenantId, contractId: id } });
      await tx.contractDate.createMany({
        data: c.dates.map((d, index) => ({
          id: seedId(`contract-date:${slug}:${c.key}:${index}`),
          tenantId,
          contractId: id,
          label: d.label,
          on: date(d.on),
        })),
      });
    }
  });
}
