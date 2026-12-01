import { Temporal } from '@js-temporal/polyfill';
import type { Prisma, Tx } from '@fmstead/db';
import {
  addDays,
  isAfter,
  KPI_MEASURE_LABELS,
  kpiConfigSchema,
  kpiMet,
  localDate,
  monthlyFeeMinor,
  periodRange,
  planCredits,
  previousPeriods,
  UK_TIME_ZONE,
  type DeductionStatus,
  type DeductionView,
  type KpiComparison,
  type KpiConfig,
  type KpiDefinition,
  type KpiFailure,
  type KpiMeasure,
  type KpiResultView,
  type KpiUnit,
  type ScorecardView,
} from '@fmstead/shared';

const MAX_FAILURES = 50;
/** Jobs are read this many at a time, so a busy month is measured whole rather than cut off. */
export const JOB_PAGE = 1000;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const ukDay = (instant: Date) => localDate(instant, UK_TIME_ZONE);
/** The instant a UK calendar day starts. */
const startOfDay = (day: string) =>
  new Date(Temporal.PlainDate.from(day).toZonedDateTime(UK_TIME_ZONE).epochMilliseconds);

export const toDefinition = (row: {
  id: string;
  name: string;
  measure: string;
  config: Prisma.JsonValue;
  target: Prisma.Decimal;
  comparison: string;
  unit: string;
  creditBps: number | null;
  deducts: boolean;
  position: number;
  active: boolean;
}): KpiDefinition => {
  const config = kpiConfigSchema.safeParse(row.config);
  return {
    id: row.id,
    name: row.name,
    measure: row.measure as KpiMeasure,
    config: config.success ? config.data : {},
    target: Number(row.target),
    comparison: row.comparison as KpiComparison,
    unit: row.unit as KpiUnit,
    creditBps: row.creditBps,
    deducts: row.deducts,
    position: row.position,
    active: row.active,
  };
};

export interface PerformanceContract {
  id: string;
  tenantId: string;
  kind: string;
  startsOn: Date;
  annualValueMinor: number | null;
  currency: string;
  creditBps: number | null;
  capBps: number;
  disputeDays: number;
  locations: { locationId: string }[];
}

interface Exclusions {
  jobs: Set<string>;
  ranges: { startsOn: string; endsOn: string }[];
}

async function loadExclusions(tx: Tx, contract: PerformanceContract): Promise<Exclusions> {
  const rows = await tx.contractExclusion.findMany({ where: { tenantId: contract.tenantId, contractId: contract.id } });
  return {
    jobs: new Set(rows.flatMap((row) => (row.workOrderId ? [row.workOrderId] : []))),
    ranges: rows.flatMap((row) =>
      row.startsOn && row.endsOn ? [{ startsOn: dayOf(row.startsOn), endsOn: dayOf(row.endsOn) }] : [],
    ),
  };
}

/** A job is left out when it was named, or when it was raised on a day inside an excluded run of days. */
const isExcluded = (job: { id: string; createdAt: Date }, exclusions: Exclusions) => {
  if (exclusions.jobs.has(job.id)) return true;
  const raised = ukDay(job.createdAt);
  return exclusions.ranges.some((range) => raised >= range.startsOn && raised <= range.endsOn);
};

/**
 * The jobs that count towards a contract: those linked to it and, for a client contract, planned and other jobs at
 * the places it covers that no other contract has claimed, raised after it began. A supplier contract counts only the
 * jobs linked to it, because the jobs at a place are not all the supplier's.
 */
function jobScope(contract: PerformanceContract): Prisma.WorkOrderWhereInput {
  const covered = contract.locations.map(({ locationId }) => locationId);
  if (contract.kind !== 'client' || covered.length === 0) return { contractId: contract.id };
  return {
    OR: [
      { contractId: contract.id },
      {
        contractId: null,
        createdAt: { gte: contract.startsOn },
        location: { ancestors: { some: { ancestorId: { in: covered } } } },
      },
    ],
  };
}

function requestScope(contract: PerformanceContract): Prisma.ServiceRequestWhereInput {
  const covered = contract.locations.map(({ locationId }) => locationId);
  if (contract.kind !== 'client' || covered.length === 0) return { contractId: contract.id };
  return {
    OR: [
      { contractId: contract.id },
      {
        contractId: null,
        createdAt: { gte: contract.startsOn },
        location: { ancestors: { some: { ancestorId: { in: covered } } } },
      },
    ],
  };
}

export interface Measured {
  actual: number | null;
  numerator: number | null;
  denominator: number | null;
  failures: KpiFailure[];
  excluded: number;
  /** Visits whose grace period had not run out, so they are not in the figure yet. */
  pending?: number;
}

/** Every row a query matches, a page at a time. The query must order by id. */
async function* inPages<T extends { id: string }>(
  size: number,
  page: (paging: { take: number; skip?: number; cursor?: { id: string } }) => Promise<T[]>,
): AsyncGenerator<T> {
  let cursor: string | undefined;
  for (;;) {
    const rows = await page({ take: size, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) });
    yield* rows;
    if (rows.length < size) return;
    cursor = rows[rows.length - 1]!.id;
  }
}

const EMPTY: Measured = { actual: null, numerator: null, denominator: null, failures: [], excluded: 0 };
const percent = (met: number, measured: number) =>
  measured === 0 ? null : Math.round((met / measured) * 10_000) / 100;

const SLA_FIELDS = {
  sla_respond: { due: 'responseDueAt', label: 'Response', done: (job: JobTimes) => job.firstResponseAt },
  sla_attend: {
    due: 'attendDueAt',
    label: 'Attendance',
    // A job finished without anyone recording arrival was attended by the time it was finished.
    done: (job: JobTimes) => job.attendedAt ?? job.completedAt,
  },
  sla_fix: { due: 'fixDueAt', label: 'Fix', done: (job: JobTimes) => job.completedAt },
} as const;

interface JobTimes {
  firstResponseAt: Date | null;
  attendedAt: Date | null;
  completedAt: Date | null;
}

const when = (instant: Date) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: UK_TIME_ZONE }).format(instant);

/** Work out one KPI for a month from the jobs and requests. Only jobs whose time has come are counted. */
export async function measureKpi(
  tx: Tx,
  contract: PerformanceContract,
  kpi: Pick<KpiDefinition, 'measure' | 'config'>,
  period: string,
  exclusions: Exclusions,
  now: Date,
  pageSize = JOB_PAGE,
): Promise<Measured> {
  const { from, to } = periodRange(period);
  const range = { gte: startOfDay(from), lt: startOfDay(to) };
  const tenantId = contract.tenantId;
  const config: KpiConfig = kpi.config;

  if (kpi.measure === 'sla_respond' || kpi.measure === 'sla_attend' || kpi.measure === 'sla_fix') {
    const field = SLA_FIELDS[kpi.measure];
    const jobs = inPages(pageSize, (paging) =>
      tx.workOrder.findMany({
        where: {
          tenantId,
          AND: [
            jobScope(contract),
            { status: { not: 'cancelled' }, [field.due]: range },
            ...(config.priorities?.length ? [{ priority: { in: config.priorities } }] : []),
          ],
        },
        select: {
          id: true,
          slaPausedAt: true,
          number: true,
          title: true,
          createdAt: true,
          firstResponseAt: true,
          attendedAt: true,
          completedAt: true,
          responseDueAt: true,
          attendDueAt: true,
          fixDueAt: true,
        },
        orderBy: { id: 'asc' },
        ...paging,
      }),
    );
    let met = 0;
    let measured = 0;
    let excluded = 0;
    const failures: KpiFailure[] = [];
    for await (const job of jobs) {
      if (isExcluded(job, exclusions)) {
        excluded++;
        continue;
      }
      const due = job[field.due]!;
      const done = field.done(job);
      // Not yet due and not yet done: nothing to say about it. Neither is a job whose clock is stopped, because its
      // due time is only worked out again when the clock starts, so it isn't late yet.
      if (!done && (due > now || job.slaPausedAt)) continue;
      measured++;
      if (done && done <= due) met++;
      else if (failures.length < MAX_FAILURES) {
        failures.push({
          id: job.id,
          number: job.number,
          title: job.title,
          reason: `${field.label} was due ${when(due)}${done ? `, done ${when(done)}` : ', not done'}.`,
        });
      }
    }
    return { actual: percent(met, measured), numerator: met, denominator: measured, failures, excluded };
  }

  if (kpi.measure === 'ppm_on_time') {
    const today = ukDay(now);
    const jobs = inPages(pageSize, (paging) =>
      tx.workOrder.findMany({
        where: {
          tenantId,
          AND: [
            jobScope(contract),
            {
              ppmScheduleAssetId: { not: null },
              status: { not: 'cancelled' },
              scheduledFor: { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${to}T00:00:00Z`) },
            },
            ...(config.criticality?.length
              ? [{ ppmScheduleAsset: { schedule: { criticality: { in: config.criticality } } } }]
              : []),
          ],
        },
        select: { id: true, number: true, title: true, createdAt: true, completedAt: true, scheduledFor: true },
        orderBy: { id: 'asc' },
        ...paging,
      }),
    );
    let met = 0;
    let measured = 0;
    let excluded = 0;
    let pending = 0;
    const failures: KpiFailure[] = [];
    for await (const job of jobs) {
      if (isExcluded(job, exclusions)) {
        excluded++;
        continue;
      }
      const last = addDays(dayOf(job.scheduledFor!), config.graceDays ?? 0);
      const doneOn = job.completedAt ? ukDay(job.completedAt) : null;
      if (!doneOn && !isAfter(today, last)) {
        pending++;
        continue;
      }
      measured++;
      if (doneOn && doneOn <= last) met++;
      else if (failures.length < MAX_FAILURES) {
        failures.push({
          id: job.id,
          number: job.number,
          title: job.title,
          reason: `The visit was due ${last}${doneOn ? `, done ${doneOn}` : ', not done'}.`,
        });
      }
    }
    return { actual: percent(met, measured), numerator: met, denominator: measured, failures, excluded, pending };
  }

  if (kpi.measure === 'csat') {
    const rated = await tx.serviceRequest.aggregate({
      where: { tenantId, AND: [requestScope(contract), { rating: { not: null }, ratedAt: range }] },
      _avg: { rating: true },
      _count: { rating: true },
    });
    const count = rated._count.rating;
    return count === 0
      ? EMPTY
      : { ...EMPTY, actual: Math.round((rated._avg.rating ?? 0) * 100) / 100, denominator: count };
  }

  return EMPTY;
}

interface ScorecardContract extends PerformanceContract {
  number: string;
}

/** What a finalised result keeps besides the figure: the jobs that missed, and the KPI as it was measured. */
export interface StoredDetails {
  failures?: KpiFailure[];
  excluded?: number;
  kpi?: Pick<KpiDefinition, 'name' | 'measure' | 'unit' | 'comparison' | 'target' | 'deducts'>;
}

const periodStart = (period: string) => new Date(`${period}-01T00:00:00Z`);

/**
 * A month's scorecard. Once finalised it is read back as it was kept. Before that it is worked out from the jobs as
 * they stand, with any typed-in figures, and shows what the credits would be.
 */
export async function buildScorecard(
  tx: Tx,
  contract: ScorecardContract,
  period: string,
  now = new Date(),
): Promise<ScorecardView> {
  const tenantId = contract.tenantId;
  const kpiRows = await tx.contractKpi.findMany({
    where: { tenantId, contractId: contract.id },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  const scorecard = await tx.contractScorecard.findFirst({
    where: { tenantId, contractId: contract.id, period: periodStart(period) },
  });
  const stored = await tx.contractKpiResult.findMany({
    where: { tenantId, contractId: contract.id, period: periodStart(period) },
  });
  const storedByKpi = new Map(stored.map((row) => [row.kpiId, row]));
  // A finalised month lists the KPIs it was finalised with, including any retired since. An open one lists active KPIs.
  const kpis = kpiRows.filter((row) => (scorecard ? storedByKpi.has(row.id) : row.active)).map(toDefinition);

  const exclusions = scorecard ? null : await loadExclusions(tx, contract);
  const history = previousPeriods(period, 5);
  const past = await tx.contractKpiResult.findMany({
    where: {
      tenantId,
      contractId: contract.id,
      kpiId: { in: kpis.map((kpi) => kpi.id) },
      period: { in: history.map(periodStart) },
    },
    select: { kpiId: true, period: true, actual: true },
  });
  const trendOf = (kpiId: string, current: number | null) => [
    ...history.map((month) => {
      const found = past.find((row) => row.kpiId === kpiId && dayOf(row.period).slice(0, 7) === month);
      return found?.actual === null || found?.actual === undefined ? null : Number(found.actual);
    }),
    current,
  ];

  const results: KpiResultView[] = [];
  let pendingVisits = 0;
  for (const current of kpis) {
    const row = storedByKpi.get(current.id);
    const details = (row?.details ?? {}) as StoredDetails;
    // A finalised month keeps the KPI as it was measured, so editing the target afterwards can't change what it said.
    const kpi: KpiDefinition = scorecard && details.kpi ? { ...current, ...details.kpi } : current;
    let measured: Measured;
    let source: 'computed' | 'manual' = kpi.measure === 'manual' ? 'manual' : 'computed';
    if (kpi.measure === 'manual') {
      measured = { ...EMPTY, actual: row?.actual === null || row?.actual === undefined ? null : Number(row.actual) };
    } else if (row && scorecard) {
      measured = {
        actual: row.actual === null ? null : Number(row.actual),
        numerator: row.numerator,
        denominator: row.denominator,
        failures: details.failures ?? [],
        excluded: details.excluded ?? 0,
      };
    } else {
      measured = await measureKpi(tx, contract, kpi, period, exclusions!, now);
      pendingVisits += measured.pending ?? 0;
    }
    if (row && scorecard) source = row.source as 'computed' | 'manual';
    const met =
      scorecard && row?.met !== null && row?.met !== undefined
        ? row.met
        : measured.actual === null
          ? null
          : kpiMet(measured.actual, kpi.target, kpi.comparison);
    results.push({
      kpiId: kpi.id,
      name: kpi.name,
      measure: kpi.measure,
      unit: kpi.unit,
      comparison: kpi.comparison,
      target: kpi.target,
      actual: measured.actual,
      numerator: measured.numerator,
      denominator: measured.denominator,
      met,
      source,
      note: row?.note ?? null,
      failures: measured.failures,
      excluded: measured.excluded,
      trend: trendOf(kpi.id, measured.actual),
      deducts: kpi.deducts,
    });
  }
  const names = new Map(kpiRows.map((row) => [row.id, row.name]));

  let credits: ScorecardView['credits'];
  let deductions: DeductionView[] = [];
  if (scorecard) {
    const rows = await tx.contractDeduction.findMany({
      where: { tenantId, scorecardId: scorecard.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    deductions = rows.map((row) => toDeductionView(row, names.get(row.kpiId) ?? 'KPI', ukDay(now)));
    credits = {
      totalMinor: rows.reduce((sum, row) => sum + row.amountMinor, 0),
      capMinor: scorecard.capMinor ?? 0,
      monthlyFeeMinor: scorecard.monthlyFeeMinor,
      items: rows.map((row) => ({
        kpiId: row.kpiId,
        kpiName: names.get(row.kpiId) ?? 'KPI',
        amountMinor: row.amountMinor,
        capped: false,
        bps: 0,
      })),
    };
  } else {
    const fee = monthlyFeeMinor(contract.annualValueMinor);
    const plan = planCredits(
      results.map((result) => ({
        kpiId: result.kpiId,
        failed: result.met === false,
        deducts: result.deducts,
        creditBps: kpis.find((kpi) => kpi.id === result.kpiId)?.creditBps ?? null,
      })),
      contract.creditBps,
      contract.capBps,
      fee,
    );
    credits = {
      totalMinor: plan.totalMinor,
      capMinor: plan.capMinor,
      monthlyFeeMinor: fee,
      items: plan.items.map((item) => ({ ...item, kpiName: names.get(item.kpiId) ?? 'KPI' })),
    };
  }

  const today = ukDay(now);
  const { to } = periodRange(period);
  return {
    period,
    status: scorecard ? 'final' : 'open',
    finalisedAt: scorecard?.finalisedAt.toISOString() ?? null,
    results,
    measured: results.filter((result) => result.met !== null).length,
    met: results.filter((result) => result.met === true).length,
    credits,
    deductions,
    canFinalise: !scorecard && !isAfter(to, today) && pendingVisits === 0,
    pendingVisits,
  };
}

export function toDeductionView(
  row: {
    id: string;
    kpiId: string;
    period: Date;
    amountMinor: number;
    finalAmountMinor: number | null;
    reason: string;
    status: string;
    disputeUntil: Date;
    disputeNote: string | null;
    resolutionNote: string | null;
  },
  kpiName: string,
  today: string,
): DeductionView {
  return {
    id: row.id,
    kpiId: row.kpiId,
    kpiName,
    period: dayOf(row.period).slice(0, 7),
    amountMinor: row.amountMinor,
    finalAmountMinor: row.finalAmountMinor,
    reason: row.reason,
    status: row.status as DeductionStatus,
    disputeUntil: dayOf(row.disputeUntil),
    canDispute: row.status === 'proposed' && !isAfter(today, dayOf(row.disputeUntil)),
    disputeNote: row.disputeNote,
    resolutionNote: row.resolutionNote,
  };
}

export { KPI_MEASURE_LABELS };
