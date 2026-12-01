import { z } from 'zod';
import { addDays, addMonths, daysBetween, PPM_CRITICALITIES } from './ppm';
import { bankHolidays } from './site-calendar';

const uuid = z.string().uuid();
const version = z.number().int().positive();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in the form 2026-12-01.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Use a real date.');

/** A month as 2026-10. */
export const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month in the form 2026-10.');

/** What a KPI can count. The first five are worked out from the organisation's own jobs and requests. */
export const KPI_MEASURES = ['sla_respond', 'sla_attend', 'sla_fix', 'ppm_on_time', 'csat', 'manual'] as const;
export type KpiMeasure = (typeof KPI_MEASURES)[number];
export const KPI_MEASURE_LABELS: Record<KpiMeasure, string> = {
  sla_respond: 'Jobs responded to in time',
  sla_attend: 'Jobs attended in time',
  sla_fix: 'Jobs fixed in time',
  ppm_on_time: 'Planned maintenance done on time',
  csat: 'Customer satisfaction (rating of 1 to 5)',
  manual: 'A figure typed in each month',
};
export const KPI_MEASURE_HELP: Record<KpiMeasure, string> = {
  sla_respond: 'Of the jobs whose response was due in the month, the share answered by the time the contract allows.',
  sla_attend: 'Of the jobs whose attendance was due in the month, the share where someone was on site by then.',
  sla_fix: 'Of the jobs whose fix was due in the month, the share completed by then.',
  ppm_on_time: 'Of the planned visits due in the month, the share completed by their day (and any days of grace).',
  csat: 'The average rating requesters gave to requests answered in the month.',
  manual: 'For anything that cannot be worked out here, such as calls answered. Typed in on the scorecard.',
};
/** The measures a month's figure is worked out for, without anyone typing it. */
export const KPI_AUTOMATIC: readonly KpiMeasure[] = ['sla_respond', 'sla_attend', 'sla_fix', 'ppm_on_time', 'csat'];

export const KPI_COMPARISONS = ['at_least', 'at_most'] as const;
export type KpiComparison = (typeof KPI_COMPARISONS)[number];
export const KPI_UNITS = ['percent', 'rating', 'number'] as const;
export type KpiUnit = (typeof KPI_UNITS)[number];

/** The unit a measure is always in. A manual KPI chooses its own. */
export const KPI_MEASURE_UNIT: Record<Exclude<KpiMeasure, 'manual'>, KpiUnit> = {
  sla_respond: 'percent',
  sla_attend: 'percent',
  sla_fix: 'percent',
  ppm_on_time: 'percent',
  csat: 'rating',
};

export const kpiConfigSchema = z
  .object({
    /** For a job measure: only jobs of these priorities (1 is the most urgent). Empty or missing means all. */
    priorities: z.array(z.number().int().min(1).max(4)).max(4).optional(),
    /** For planned maintenance: only schedules of these criticalities. Empty or missing means all. */
    criticality: z.array(z.enum(PPM_CRITICALITIES)).max(4).optional(),
    /** For planned maintenance: days after the due day a visit still counts as on time. */
    graceDays: z.number().int().min(0).max(30).optional(),
  })
  .strict();
export type KpiConfig = z.infer<typeof kpiConfigSchema>;

const kpiFields = z
  .object({
    name: z.string().trim().min(1).max(120),
    measure: z.enum(KPI_MEASURES),
    config: kpiConfigSchema.default({}),
    target: z.number().min(0).max(1_000_000),
    comparison: z.enum(KPI_COMPARISONS).default('at_least'),
    unit: z.enum(KPI_UNITS).default('percent'),
    creditBps: z.number().int().min(0).max(10_000).nullable().optional(),
    deducts: z.boolean().default(true),
  })
  .strict();

/** A KPI keeps to what its measure can mean: a share is a percentage that has to be reached, and so on. */
function checkKpi(
  value: { measure: KpiMeasure; target: number; comparison: KpiComparison; unit: KpiUnit; config: KpiConfig },
  ctx: z.RefinementCtx,
) {
  if (value.measure !== 'manual') {
    const unit = KPI_MEASURE_UNIT[value.measure];
    if (value.unit !== unit) {
      ctx.addIssue({
        code: 'custom',
        path: ['unit'],
        message: `This measure is in ${unit === 'percent' ? 'percent' : 'rating points'}.`,
      });
    }
    if (value.comparison !== 'at_least') {
      ctx.addIssue({
        code: 'custom',
        path: ['comparison'],
        message: 'This measure has to reach its target, not stay under it.',
      });
    }
  }
  if (value.unit === 'percent' && value.target > 100) {
    ctx.addIssue({ code: 'custom', path: ['target'], message: 'A percentage target can’t be over 100.' });
  }
  if (value.unit === 'rating' && value.target > 5) {
    ctx.addIssue({ code: 'custom', path: ['target'], message: 'A rating target can’t be over 5.' });
  }
  if (value.measure !== 'ppm_on_time' && (value.config.criticality?.length || value.config.graceDays !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      path: ['config'],
      message: 'Criticality and days of grace are for planned maintenance only.',
    });
  }
  if (!value.measure.startsWith('sla_') && value.config.priorities?.length) {
    ctx.addIssue({ code: 'custom', path: ['config', 'priorities'], message: 'Priorities narrow a job measure only.' });
  }
}

export const contractKpiSchema = kpiFields.superRefine(checkKpi);
export const updateContractKpiSchema = kpiFields.extend({ active: z.boolean().default(true) }).superRefine(checkKpi);
export type ContractKpiInput = z.infer<typeof contractKpiSchema>;

/** The credit for each failed KPI and its cap, as hundredths of a percent of a month's fee (45 is 0.45%). */
export const mechanismSchema = z
  .object({
    version,
    creditBps: z.number().int().min(0).max(10_000).nullable(),
    capBps: z.number().int().min(0).max(10_000),
    disputeDays: z.number().int().min(0).max(60),
    exclusionsNote: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const EXCLUSION_KINDS = ['client_delay', 'force_majeure', 'other'] as const;
export type ExclusionKind = (typeof EXCLUSION_KINDS)[number];
export const EXCLUSION_KIND_LABELS: Record<ExclusionKind, string> = {
  client_delay: 'Delay caused by the client',
  force_majeure: 'Force majeure',
  other: 'Other agreed exclusion',
};

export const exclusionSchema = z.union([
  z.object({ kind: z.enum(EXCLUSION_KINDS), reason: z.string().trim().min(1).max(500), workOrderId: uuid }).strict(),
  z
    .object({
      kind: z.enum(EXCLUSION_KINDS),
      reason: z.string().trim().min(1).max(500),
      startsOn: day,
      endsOn: day,
    })
    .strict()
    .refine(({ startsOn, endsOn }) => endsOn >= startsOn, {
      message: 'The last day can’t be before the first.',
      path: ['endsOn'],
    }),
]);
export type ExclusionInput = z.infer<typeof exclusionSchema>;

export const manualValueSchema = z
  .object({ value: z.number().min(0).max(1_000_000), note: z.string().trim().max(500).nullable().optional() })
  .strict();

export const DEDUCTION_STATUSES = ['proposed', 'agreed', 'disputed', 'upheld', 'reduced', 'waived'] as const;
export type DeductionStatus = (typeof DEDUCTION_STATUSES)[number];
export const DEDUCTION_STATUS_LABELS: Record<DeductionStatus, string> = {
  proposed: 'Proposed',
  agreed: 'Agreed',
  disputed: 'Disputed',
  upheld: 'Upheld',
  reduced: 'Reduced',
  waived: 'Waived',
};

export const disputeSchema = z.object({ note: z.string().trim().min(1, 'Say why it is disputed.').max(1000) }).strict();
export const resolveDisputeSchema = z
  .object({
    outcome: z.enum(['upheld', 'waived', 'reduced']),
    amountMinor: z.number().int().min(0).max(2_000_000_000).optional(),
    note: z.string().trim().min(1, 'Say how it was resolved.').max(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.outcome === 'reduced' && value.amountMinor === undefined) {
      ctx.addIssue({ code: 'custom', path: ['amountMinor'], message: 'Give the amount that stands.' });
    }
    if (value.outcome !== 'reduced' && value.amountMinor !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['amountMinor'], message: 'An amount is only for a reduced credit.' });
    }
  });

/** The first day of a month and of the next, as dates. */
export function periodRange(period: string): { from: string; to: string } {
  const from = `${period}-01`;
  return { from, to: addMonths(from, 1) };
}

/** The `count` months before a month, oldest first: for a trend. */
export function previousPeriods(period: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addMonths(`${period}-01`, index - count).slice(0, 7));
}

/** Whether a figure reaches its target. */
export const kpiMet = (actual: number, target: number, comparison: KpiComparison) =>
  comparison === 'at_least' ? actual >= target : actual <= target;

export interface CreditInput {
  kpiId: string;
  /** Missed its target, and so a candidate for a credit. */
  failed: boolean;
  deducts: boolean;
  creditBps: number | null;
}
export interface PlannedCredit {
  kpiId: string;
  amountMinor: number;
  /** Cut down because the month's credits reached the cap. */
  capped: boolean;
  bps: number;
}

/**
 * The credit for each failed KPI that can cost one: its own rate or the contract's, as a share of the month's fee, in
 * the order the KPIs are listed, never taking the month's total past the cap.
 */
export function planCredits(
  kpis: readonly CreditInput[],
  contractBps: number | null,
  capBps: number,
  monthlyFeeMinor: number | null,
): { items: PlannedCredit[]; totalMinor: number; capMinor: number } {
  if (monthlyFeeMinor === null) return { items: [], totalMinor: 0, capMinor: 0 };
  const capMinor = Math.round((monthlyFeeMinor * capBps) / 10_000);
  let used = 0;
  const items: PlannedCredit[] = [];
  for (const kpi of kpis) {
    const bps = kpi.creditBps ?? contractBps;
    if (!kpi.failed || !kpi.deducts || !bps) continue;
    const wanted = Math.round((monthlyFeeMinor * bps) / 10_000);
    const amountMinor = Math.max(0, Math.min(wanted, capMinor - used));
    if (amountMinor === 0) continue;
    used += amountMinor;
    items.push({ kpiId: kpi.kpiId, amountMinor, capped: amountMinor < wanted, bps });
  }
  return { items, totalMinor: used, capMinor };
}

/** A date `count` working days on (weekends and England and Wales bank holidays are skipped). */
export function addWorkingDays(from: string, count: number): string {
  const holidays = new Set(bankHolidays('england').map((entry) => entry.date));
  let cursor = from;
  let left = count;
  while (left > 0) {
    cursor = addDays(cursor, 1);
    const weekday = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.has(cursor)) left--;
  }
  return cursor;
}

/** Whether a day is past another. */
export const isAfter = (a: string, b: string) => daysBetween(b, a) > 0;

export interface KpiFailure {
  id: string;
  number: string;
  title: string;
  reason: string;
}

export interface KpiResultView {
  kpiId: string;
  name: string;
  measure: KpiMeasure;
  unit: KpiUnit;
  comparison: KpiComparison;
  target: number;
  /** The figure for the month, or null when there is nothing to measure yet. */
  actual: number | null;
  numerator: number | null;
  denominator: number | null;
  /** Reached its target. Null when there is no figure. */
  met: boolean | null;
  source: 'computed' | 'manual';
  note: string | null;
  /** The jobs that missed it (at most 50), and how many were left out by exclusions. */
  failures: KpiFailure[];
  excluded: number;
  /** The previous five months and this one, oldest first, from finalised months. Null where there is none. */
  trend: (number | null)[];
  deducts: boolean;
}

export interface DeductionView {
  id: string;
  kpiId: string;
  kpiName: string;
  period: string;
  amountMinor: number;
  finalAmountMinor: number | null;
  reason: string;
  status: DeductionStatus;
  disputeUntil: string;
  /** Still inside the window in which it can be disputed. */
  canDispute: boolean;
  disputeNote: string | null;
  resolutionNote: string | null;
}

export interface ScorecardView {
  period: string;
  /** open: worked out from the jobs as they stand. final: kept as it was when it was finalised. */
  status: 'open' | 'final';
  finalisedAt: string | null;
  results: KpiResultView[];
  measured: number;
  met: number;
  /** What the mechanism works out for the month (kept, once final). */
  credits: {
    totalMinor: number;
    capMinor: number;
    monthlyFeeMinor: number | null;
    items: { kpiId: string; kpiName: string; amountMinor: number; capped: boolean; bps: number }[];
  };
  deductions: DeductionView[];
  /** A month that can be finalised: it has ended and has not been finalised. */
  canFinalise: boolean;
  /** Planned visits still inside their grace period, which can't be counted yet and hold up finalising. */
  pendingVisits: number;
}

export interface ExclusionView {
  id: string;
  kind: ExclusionKind;
  reason: string;
  workOrder: { id: string; number: string; title: string } | null;
  startsOn: string | null;
  endsOn: string | null;
  createdAt: string;
}

export interface KpiDefinition {
  id: string;
  name: string;
  measure: KpiMeasure;
  config: KpiConfig;
  target: number;
  comparison: KpiComparison;
  unit: KpiUnit;
  creditBps: number | null;
  deducts: boolean;
  position: number;
  active: boolean;
}
