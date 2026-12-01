import type { PrismaClient } from '@prisma/client';
import { addDays, addMonths, addWorkingDays, localDate } from '@fmstead/shared';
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
      creditBps: 45,
      capBps: 1000,
      disputeDays: 10,
      exclusionsNote: 'Delays the client caused, and force majeure, are logged and left out of the measures.',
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
    const ratesId = await seedRates(tx, tenantId);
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
        creditBps: 'creditBps' in c ? c.creditBps : null,
        capBps: 'capBps' in c ? c.capBps : 1000,
        disputeDays: 'disputeDays' in c ? c.disputeDays : 10,
        exclusionsNote: 'exclusionsNote' in c ? c.exclusionsNote : null,
        // The client contract prices its jobs from the demo schedule, with an uplift of 2.5%.
        sorLibraryId: c.key === 'total-fm' ? ratesId : null,
        sorAdjustmentBps: c.key === 'total-fm' ? 250 : 0,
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
      await seedPerformance(tx, tenantId, id, c.key, today, manager);
    }
  });
}

/** An illustrative schedule of rates of made-up prices: no real NHF or M3 content is supplied. */
const DEMO_RATES = [
  ['DEMO-101', 'Replace a tap washer', 'each', 4890, 'Plumbing', 'Taps and valves', 'subcontract'],
  ['DEMO-102', 'Clear a blocked sink or basin', 'each', 7250, 'Plumbing', 'Drainage', 'subcontract'],
  ['DEMO-103', 'Replace a toilet cistern fill valve', 'each', 8400, 'Plumbing', 'Sanitaryware', 'subcontract'],
  ['DEMO-201', 'Replace a fluorescent tube with LED', 'each', 2650, 'Electrical', 'Lighting', 'subcontract'],
  ['DEMO-202', 'Replace a socket outlet', 'each', 3900, 'Electrical', 'Power', 'subcontract'],
  ['DEMO-203', 'Electrician, standard hours', 'hour', 5200, 'Electrical', 'Labour', 'labour'],
  ['DEMO-301', 'Ease and adjust a door', 'each', 3150, 'Joinery', 'Doors', 'subcontract'],
  ['DEMO-302', 'Replace a door closer', 'each', 9800, 'Joinery', 'Doors', 'subcontract'],
  ['DEMO-401', 'Repaint a wall, two coats', 'm2', 1250, 'Decoration', 'Walls', 'subcontract'],
  ['DEMO-501', 'Gutter clearance, per metre', 'm', 640, 'Roofing', 'Drainage', 'subcontract'],
  ['DEMO-601', 'Handyman, standard hours', 'hour', 3800, 'General', 'Labour', 'labour'],
  ['DEMO-602', 'Sealant, per metre', 'm', 420, 'General', 'Materials', 'parts'],
] as const;

async function seedRates(tx: Seed, tenantId: string): Promise<string> {
  const id = seedId('sor-library:demo-estates:demo-rates');
  const data = {
    name: 'Demo planned works rates',
    source: 'custom',
    edition: '2026 illustrative prices',
    currency: 'GBP',
    description: 'Made-up prices to show pricing a job from a schedule of rates.',
    active: true,
  };
  await tx.sorLibrary.upsert({ where: { id }, create: { id, tenantId, ...data }, update: data });
  // Items are updated in place, never deleted: a job priced from one keeps pointing at it.
  for (const [code, description, unit, rateMinor, trade, category, costKind] of DEMO_RATES) {
    const itemId = seedId(`sor-item:demo-estates:${code}`);
    const row = { description, unit, rateMinor, trade, category, costKind, active: true };
    await tx.sorItem.upsert({
      where: { id: itemId },
      create: { id: itemId, tenantId, libraryId: id, code, ...row },
      update: row,
    });
  }
  return id;
}

const min = (a: string, b: string) => (a < b ? a : b);

type Seed = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * KPIs, five finalised months and the credits they raised, for the client contract only. The figures are made up to
 * show a scorecard with its trend (a measure that slips for three months, then credits agreed, proposed and disputed).
 */
async function seedPerformance(
  tx: Seed,
  tenantId: string,
  contractId: string,
  key: string,
  today: string,
  manager: string,
) {
  if (key !== 'total-fm') return;
  const date = (value: string) => new Date(`${value}T00:00:00Z`);
  const kpis = [
    {
      key: 'p1',
      name: 'P1 attendance within 1 hour',
      measure: 'sla_attend',
      config: { priorities: [1] },
      target: 98,
      unit: 'percent',
      values: [100, 100, 100, 100, 100],
    },
    {
      key: 'p2',
      name: 'P2 attendance within 4 hours',
      measure: 'sla_attend',
      config: { priorities: [2] },
      target: 95,
      unit: 'percent',
      values: [96.2, 95.4, 94, 93.8, 93.1],
    },
    {
      key: 'ppm-statutory',
      name: 'Statutory PPM completed on time',
      measure: 'ppm_on_time',
      config: { criticality: ['statutory'] },
      target: 100,
      unit: 'percent',
      values: [100, 100, 100, 100, 100],
    },
    {
      key: 'ppm-planned',
      name: 'Planned PPM completed on time',
      measure: 'ppm_on_time',
      config: { criticality: ['mandatory', 'optimal', 'discretionary'] },
      target: 95,
      unit: 'percent',
      values: [94.1, 95.2, 96, 97.1, 96.4],
    },
    {
      key: 'ftf',
      name: 'First-time fix rate',
      measure: 'manual',
      config: {},
      target: 85,
      unit: 'percent',
      values: [87, 86, 85.5, 83.9, 82],
    },
    {
      key: 'calls',
      name: 'Helpdesk calls answered in 30 seconds',
      measure: 'manual',
      config: {},
      target: 90,
      unit: 'percent',
      values: [91, 93, 92, 94, 94],
    },
    {
      key: 'csat',
      name: 'Customer satisfaction',
      measure: 'csat',
      config: {},
      target: 4.2,
      unit: 'rating',
      values: [4.3, 4.4, 4.5, 4.4, 4.5],
    },
  ] as const;
  await tx.contractKpiResult.deleteMany({ where: { tenantId, contractId } });
  await tx.contractDeduction.deleteMany({ where: { tenantId, contractId } });
  await tx.contractScorecard.deleteMany({ where: { tenantId, contractId } });
  await tx.contractKpi.deleteMany({ where: { tenantId, contractId } });
  const thisMonth = today.slice(0, 7) + '-01';
  const periods = [5, 4, 3, 2, 1].map((back) => addMonths(thisMonth, -back));
  const ids = new Map<string, string>();
  for (const [position, kpi] of kpis.entries()) {
    const id = seedId(`contract-kpi:demo-estates:${kpi.key}`);
    ids.set(kpi.key, id);
    await tx.contractKpi.create({
      data: {
        id,
        tenantId,
        contractId,
        name: kpi.name,
        measure: kpi.measure,
        config: kpi.config,
        target: kpi.target,
        unit: kpi.unit,
        position,
      },
    });
  }
  const feeMinor = Math.round(68_400_000 / 12);
  for (const [index, period] of periods.entries()) {
    const scorecardId = seedId(`contract-scorecard:demo-estates:${period}`);
    await tx.contractScorecard.create({
      data: {
        id: scorecardId,
        tenantId,
        contractId,
        period: date(period),
        // Three days into the next month, but never later than today.
        finalisedAt: date(min(addDays(addMonths(period, 1), 3), today)),
        finalisedById: manager,
        monthlyFeeMinor: feeMinor,
        capMinor: Math.round(feeMinor * 0.1),
        currency: 'GBP',
      },
    });
    for (const kpi of kpis) {
      const actual = kpi.values[index]!;
      await tx.contractKpiResult.create({
        data: {
          tenantId,
          contractId,
          kpiId: ids.get(kpi.key)!,
          period: date(period),
          actual,
          met: actual >= kpi.target,
          source: kpi.measure === 'manual' ? 'manual' : 'computed',
          note: kpi.measure === 'manual' ? 'From the helpdesk system' : null,
          details: {},
        },
      });
      if (actual >= kpi.target || kpi.measure === 'csat') continue;
      const last = index === periods.length - 1;
      const disputed = last && kpi.key === 'ftf';
      await tx.contractDeduction.create({
        data: {
          id: seedId(`contract-deduction:demo-estates:${period}:${kpi.key}`),
          tenantId,
          contractId,
          scorecardId,
          kpiId: ids.get(kpi.key)!,
          period: date(period),
          amountMinor: Math.round((feeMinor * 45) / 10_000),
          reason: `${kpi.name}: ${actual}% against a target of ${kpi.target}%. A credit of 0.45% of the month’s fee.`,
          status: last ? (disputed ? 'disputed' : 'proposed') : 'agreed',
          finalAmountMinor: last ? null : Math.round((feeMinor * 45) / 10_000),
          disputeUntil: date(last ? addWorkingDays(today, 7) : addDays(addMonths(period, 1), 20)),
          ...(disputed
            ? {
                disputedAt: new Date(),
                disputedById: manager,
                disputeNote: 'Two of the repeat visits were waiting on the client for access.',
              }
            : {}),
        },
      });
    }
  }
}
