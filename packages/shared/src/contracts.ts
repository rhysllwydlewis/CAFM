import { z } from 'zod';
import { addDays, addMonths, daysBetween } from './ppm';

const uuid = z.string().uuid();
const shortText = (max: number) => z.string().trim().min(1).max(max);
/** A real calendar day as YYYY-MM-DD, so 2026-02-30 and 2026-13-01 are refused instead of being shifted or crashing. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in the form 2026-12-01.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Use a real date.');
const version = z.number().int().positive();

/** Who the other party is: a client the organisation serves, or a supplier that serves it. */
export const CONTRACT_KINDS = ['client', 'supplier'] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];
export const CONTRACT_KIND_LABELS: Record<ContractKind, string> = {
  client: 'Client contract',
  supplier: 'Supplier contract',
};

/** A draft is being set up. Whether an active contract has run out is worked out from its dates. */
export const CONTRACT_STATUSES = ['draft', 'active', 'terminated'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/** Where a contract stands today: a status and the term's dates together. */
export const CONTRACT_STATES = ['draft', 'upcoming', 'active', 'ending', 'expired', 'terminated'] as const;
export type ContractState = (typeof CONTRACT_STATES)[number];
export const CONTRACT_STATE_LABELS: Record<ContractState, string> = {
  draft: 'Draft',
  upcoming: 'Not started',
  active: 'Active',
  ending: 'Ending soon',
  expired: 'Ended',
  terminated: 'Terminated',
};

/** The four priorities of the organisation's matrix, most urgent first. */
export const CONTRACT_PRIORITIES = [1, 2, 3, 4] as const;
/** The standard names. An organisation can use its own (`priorityName`). */
export const CONTRACT_PRIORITY_LABELS: Record<number, string> = {
  1: 'P1 Emergency',
  2: 'P2 Urgent',
  3: 'P3 Routine',
  4: 'P4 Planned',
};

/** Money is whole minor units. The most a contract can be worth in a year, so the arithmetic stays exact. */
export const CONTRACT_MAX_VALUE_MINOR = 2_000_000_000;
const MAX_MINUTES = 1_051_200; // two years

export const contractContactSchema = z
  .object({
    name: shortText(120),
    role: z.string().trim().max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strict();
export type ContractContact = z.infer<typeof contractContactSchema>;

const contractFields = z
  .object({
    name: shortText(160),
    kind: z.enum(CONTRACT_KINDS),
    counterparty: shortText(160),
    reference: z.string().trim().max(80).nullable().optional(),
    status: z.enum(CONTRACT_STATUSES).default('draft'),
    startsOn: day,
    endsOn: day.nullable().optional(),
    autoRenews: z.boolean().default(false),
    noticeDays: z.number().int().min(0).max(730).default(90),
    breakOn: day.nullable().optional(),
    annualValueMinor: z.number().int().min(0).max(CONTRACT_MAX_VALUE_MINOR).nullable().optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code such as GBP.')
      .default('GBP'),
    scope: z.string().trim().max(4000).nullable().optional(),
    ownerId: uuid.nullable().optional(),
    escalation: z.array(contractContactSchema).max(10).default([]),
  })
  .strict();

/** The rules that tie a contract's dates together, shared by creating and editing it. */
function checkDates(
  value: { startsOn: string; endsOn?: string | null; breakOn?: string | null; autoRenews: boolean },
  ctx: z.RefinementCtx,
) {
  if (value.endsOn && value.endsOn < value.startsOn) {
    ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'The end date can’t be before the start date.' });
  }
  if (value.breakOn) {
    if (value.breakOn < value.startsOn) {
      ctx.addIssue({ code: 'custom', path: ['breakOn'], message: 'The break date can’t be before the start date.' });
    } else if (value.endsOn && value.breakOn > value.endsOn) {
      ctx.addIssue({ code: 'custom', path: ['breakOn'], message: 'The break date can’t be after the end date.' });
    }
  }
  if (value.autoRenews && !value.endsOn) {
    ctx.addIssue({
      code: 'custom',
      path: ['endsOn'],
      message: 'A contract that renews needs an end date to renew from.',
    });
  }
}

export const contractSchema = contractFields.superRefine(checkDates);
/** Saving a contract replaces its details, so the status is always said (it never falls back to draft). */
export const updateContractSchema = contractFields
  .extend({ version, status: z.enum(CONTRACT_STATUSES) })
  .superRefine(checkDates);
export type ContractInput = z.infer<typeof contractSchema>;

export const listContractsSchema = z.object({
  kind: z.enum(CONTRACT_KINDS).optional(),
  state: z.enum(CONTRACT_STATES).optional(),
  q: z.string().trim().max(120).optional(),
});

/** One row of a contract's service levels: the times promised for a priority. */
export const contractSlaRowSchema = z
  .object({
    priority: z.number().int().min(1).max(4),
    respondMinutes: z.number().int().min(1).max(MAX_MINUTES),
    attendMinutes: z.number().int().min(1).max(MAX_MINUTES),
    fixMinutes: z.number().int().min(1).max(MAX_MINUTES),
    businessHours: z.boolean(),
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.attendMinutes < row.respondMinutes) {
      ctx.addIssue({ code: 'custom', path: ['attendMinutes'], message: 'Attending can’t be due before responding.' });
    }
    if (row.fixMinutes < row.attendMinutes) {
      ctx.addIssue({ code: 'custom', path: ['fixMinutes'], message: 'A fix can’t be due before attending.' });
    }
  });
export type ContractSlaRow = z.infer<typeof contractSlaRowSchema>;

export const contractSlaSchema = z
  .object({ version, rows: z.array(contractSlaRowSchema).max(4) })
  .strict()
  .superRefine(({ rows }, ctx) => {
    const seen = new Set<number>();
    for (const [index, row] of rows.entries()) {
      if (seen.has(row.priority)) {
        ctx.addIssue({ code: 'custom', path: ['rows', index, 'priority'], message: 'Each priority can be set once.' });
      }
      seen.add(row.priority);
    }
  });

export const contractLocationsSchema = z
  .object({ version, locationIds: z.array(uuid).max(200) })
  .strict()
  .superRefine(({ locationIds }, ctx) => {
    if (new Set(locationIds).size !== locationIds.length) {
      ctx.addIssue({ code: 'custom', path: ['locationIds'], message: 'Each place can be listed once.' });
    }
  });

export const contractDateSchema = z
  .object({ label: shortText(120), on: day, note: z.string().trim().max(500).nullable().optional() })
  .strict();
export const updateContractDateSchema = contractDateSchema.extend({ done: z.boolean().default(false) });

/** The minutes in a time given as text such as "15 min", "4 h" or "2 d", for people reading a matrix. */
export function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A month's fee: a twelfth of the year's value, to the nearest minor unit. */
export function monthlyFeeMinor(annualValueMinor: number | null | undefined): number | null {
  return annualValueMinor == null ? null : Math.round(annualValueMinor / 12);
}

export interface ContractTerm {
  status: ContractStatus;
  startsOn: string;
  endsOn: string | null;
  noticeDays: number;
  breakOn?: string | null;
  autoRenews?: boolean;
}

/** Where the contract stands on `today`. "Ending soon" is the stretch inside its notice period. */
export function contractState(term: ContractTerm, today: string): ContractState {
  if (term.status === 'draft') return 'draft';
  if (term.status === 'terminated') return 'terminated';
  if (today < term.startsOn) return 'upcoming';
  if (term.endsOn && today > term.endsOn) return 'expired';
  if (term.endsOn && daysBetween(today, term.endsOn) <= term.noticeDays) return 'ending';
  return 'active';
}

/** Whether the contract runs on `today`: the date is inside its term, and it is active. */
export const contractRuns = (term: ContractTerm, today: string) => {
  const state = contractState(term, today);
  return state === 'active' || state === 'ending';
};

export type ContractDateKind = 'end' | 'notice' | 'break' | 'break_notice' | 'custom';
export interface CriticalDate {
  /** Stable for the same date on the same contract, so an alert is sent once. */
  key: string;
  kind: ContractDateKind;
  label: string;
  on: string;
  /** Days from today: negative once it has passed. */
  daysLeft: number;
}

/**
 * The dates to watch: the last day to give notice, the break date and the end of the term, and any date added by
 * hand that is not yet done. Only dates that have not passed more than `lookBackDays` ago are listed.
 */
export function criticalDates(
  term: ContractTerm,
  custom: readonly { id: string; label: string; on: string; done: boolean }[],
  today: string,
  lookBackDays = 30,
): CriticalDate[] {
  const dates: Omit<CriticalDate, 'daysLeft'>[] = [];
  if (term.endsOn) {
    const noticeBy = addDays(term.endsOn, -term.noticeDays);
    dates.push({
      key: `notice:${noticeBy}`,
      kind: 'notice',
      label: term.autoRenews ? 'Last day to give notice not to renew' : 'Last day to give notice to end or renew',
      on: noticeBy,
    });
    dates.push({
      key: `end:${term.endsOn}`,
      kind: 'end',
      label: term.autoRenews ? 'Renews' : 'Contract ends',
      on: term.endsOn,
    });
  }
  if (term.breakOn) {
    dates.push({
      key: `break_notice:${addDays(term.breakOn, -term.noticeDays)}`,
      kind: 'break_notice',
      label: 'Last day to give notice of the break',
      on: addDays(term.breakOn, -term.noticeDays),
    });
    dates.push({ key: `break:${term.breakOn}`, kind: 'break', label: 'Break date', on: term.breakOn });
  }
  for (const item of custom) {
    if (!item.done) dates.push({ key: `custom:${item.id}:${item.on}`, kind: 'custom', label: item.label, on: item.on });
  }
  return dates
    .map((date) => ({ ...date, daysLeft: daysBetween(today, date.on) }))
    .filter((date) => date.daysLeft >= -lookBackDays)
    .sort((a, b) => a.on.localeCompare(b.on) || a.key.localeCompare(b.key));
}

/** How many days before a date people are told, nearest last. */
export const CONTRACT_ALERT_DAYS = [90, 60, 30, 14, 7] as const;

/**
 * Which warning a date is at: the nearest threshold it has come inside, or "past" once it has gone by. Dates further
 * off than the first threshold have none. One alert is sent per date and stage, so a missed day is caught up and
 * nothing is repeated.
 */
export function contractAlertStage(daysLeft: number): string | null {
  if (daysLeft < 0) return 'past';
  const stage = [...CONTRACT_ALERT_DAYS].reverse().find((limit) => daysLeft <= limit);
  return stage === undefined ? null : String(stage);
}

/** The contract's end date moved on by a renewal term, for the contract to carry on as it was. */
export const renewedEnd = (endsOn: string, months: number) => addMonths(endsOn, months);

/** How a contract's service levels read when set out for people: "Respond 15 min, attend 1 h, fix 4 h". */
export function slaSummary(row: Pick<ContractSlaRow, 'respondMinutes' | 'attendMinutes' | 'fixMinutes'>): string {
  return `Respond ${minutesText(row.respondMinutes)}, attend ${minutesText(row.attendMinutes)}, fix ${minutesText(row.fixMinutes)}`;
}

export interface ContractSummary {
  id: string;
  number: string;
  name: string;
  kind: ContractKind;
  counterparty: string;
  status: ContractStatus;
  state: ContractState;
  startsOn: string;
  endsOn: string | null;
  annualValueMinor: number | null;
  currency: string;
  ownerName: string | null;
  /** The nearest date to watch, if any. */
  nextDate: CriticalDate | null;
  locationCount: number;
}

export interface ContractSlaView extends ContractSlaRow {
  id: string;
}

export interface ContractDetail extends Omit<ContractSummary, 'locationCount'> {
  reference: string | null;
  autoRenews: boolean;
  noticeDays: number;
  breakOn: string | null;
  scope: string | null;
  ownerId: string | null;
  escalation: ContractContact[];
  monthlyFeeMinor: number | null;
  version: number;
  locations: { id: string; name: string; kind: string; code: string | null }[];
  slas: ContractSlaView[];
  dates: { id: string; label: string; on: string; note: string | null; done: boolean }[];
  criticalDates: CriticalDate[];
  fileCount: number;
  /** The performance mechanism: credit per missed KPI and the monthly cap, in hundredths of a percent of a month's fee. */
  creditBps: number | null;
  capBps: number;
  disputeDays: number;
  exclusionsNote: string | null;
  /** The schedule of rates its jobs are priced from, and the uplift or discount agreed on it. */
  sorLibrary: { id: string; name: string } | null;
  sorAdjustmentBps: number;
}

/** The decimal places a currency uses: 2 for pounds, 0 for yen. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** An amount of whole minor units as money in its own currency, without decimals for a round amount. */
export function contractMoney(amountMinor: number | null, currency: string): string {
  if (amountMinor === null) return '—';
  const digits = currencyDigits(currency);
  const whole = amountMinor % 10 ** digits === 0;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: whole ? 0 : digits,
  }).format(amountMinor / 10 ** digits);
}

/** A headline amount in a short form: £684k, £1.2m. Smaller amounts are written out. */
export function contractMoneyShort(amountMinor: number | null, currency: string): string {
  if (amountMinor === null) return '—';
  const major = amountMinor / 10 ** currencyDigits(currency);
  const symbol = contractMoney(0, currency).replace(/[\d.,\s]/g, '');
  if (major >= 1_000_000) return `${symbol}${Math.round(major / 100_000) / 10}m`;
  if (major >= 100_000) return `${symbol}${Math.round(major / 1000)}k`;
  return contractMoney(amountMinor, currency);
}
