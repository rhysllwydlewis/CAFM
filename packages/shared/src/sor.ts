import { z } from 'zod';
import { MAX_QUANTITY_MILLI, parseMoneyMinor } from './work-order-costs';

const uuid = z.string().uuid();
const version = z.number().int().positive();
const text = (max: number) => z.string().trim().min(1).max(max);

/** The largest rate for one unit: a million pounds, in minor units. */
export const SOR_MAX_RATE_MINOR = 100_000_000;
/** The most uplift or discount a contract can agree on a schedule: 50% either way, in hundredths of a percent. */
export const SOR_MAX_ADJUSTMENT_BPS = 5000;
export const SOR_MAX_ITEMS_PER_LIBRARY = 20_000;
export const SOR_IMPORT_MAX_ROWS = 5000;

export const SOR_SOURCES = ['nhf', 'm3', 'custom'] as const;
export type SorSource = (typeof SOR_SOURCES)[number];
export const SOR_SOURCE_LABELS: Record<SorSource, string> = {
  nhf: 'NHF Schedule of Rates',
  m3: 'M3 NHF Schedule of Rates',
  custom: 'Own schedule',
};

/** How a job's cost entry for an item is recorded. */
export const SOR_COST_KINDS = ['labour', 'parts', 'subcontract'] as const;
export type SorCostKind = (typeof SOR_COST_KINDS)[number];

const libraryFields = z
  .object({
    name: text(120),
    source: z.enum(SOR_SOURCES).default('custom'),
    edition: z.string().trim().max(60).nullable().optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code such as GBP.')
      .default('GBP'),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
export const sorLibrarySchema = libraryFields;
export const updateSorLibrarySchema = libraryFields.extend({ version, active: z.boolean().default(true) });

const itemFields = z
  .object({
    code: text(40),
    description: text(300),
    unit: text(20),
    rateMinor: z.number().int().min(0).max(SOR_MAX_RATE_MINOR),
    trade: z.string().trim().max(60).nullable().optional(),
    category: z.string().trim().max(60).nullable().optional(),
    costKind: z.enum(SOR_COST_KINDS).default('subcontract'),
  })
  .strict();
export const sorItemSchema = itemFields;
export const updateSorItemSchema = itemFields.extend({ active: z.boolean().default(true) });

export const sorListSchema = z.object({
  q: z.string().trim().max(120).optional(),
  libraryId: uuid.optional(),
  after: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  retired: z.enum(['1']).optional(),
});

export const sorImportSchema = z
  .object({ csv: z.string().min(1).max(2_000_000), dryRun: z.boolean().default(false) })
  .strict();

/** Which schedule a contract prices jobs from, and the uplift or discount it agreed on it. */
export const contractRatesSchema = z
  .object({
    version,
    libraryId: uuid.nullable(),
    adjustmentBps: z.number().int().min(-SOR_MAX_ADJUSTMENT_BPS).max(SOR_MAX_ADJUSTMENT_BPS),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.libraryId === null && value.adjustmentBps !== 0) {
      ctx.addIssue({ code: 'custom', path: ['adjustmentBps'], message: 'An adjustment needs a schedule of rates.' });
    }
  });

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Enter a date.')
  .refine(
    (value) => value <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    'Enter a date that has happened.',
  );

/** Pricing a job's work from a schedule item: how many of it, and when it was done. */
export const priceFromSorSchema = z
  .object({
    sorItemId: uuid,
    quantityMilli: z.number().int().min(1).max(MAX_QUANTITY_MILLI),
    incurredOn: day,
    overNteReason: text(500).optional(),
  })
  .strict();

/** A rate with a contract's uplift or discount applied, to the nearest minor unit. */
export const adjustedRateMinor = (rateMinor: number, adjustmentBps: number) =>
  Math.round((rateMinor * (10_000 + adjustmentBps)) / 10_000);

/** The columns an import file may have. Code, description, unit and rate are needed. */
export const SOR_IMPORT_COLUMNS = ['code', 'description', 'unit', 'rate', 'trade', 'category', 'cost_kind'] as const;

/**
 * A rate typed as 48.90 or £1,250 in whole minor units of a currency with that many decimal places (2 for pounds,
 * 0 for yen). Null when it is not money or is too large.
 */
export const parseSorRate = (value: string, digits = 2) =>
  parseMoneyMinor(value, Math.min(SOR_MAX_RATE_MINOR, (SOR_MAX_RATE_MINOR / 100) * 10 ** digits), digits);

export interface SorLibraryView {
  id: string;
  name: string;
  source: SorSource;
  edition: string | null;
  currency: string;
  description: string | null;
  active: boolean;
  version: number;
  itemCount: number;
  contractCount: number;
}

export interface SorItemView {
  id: string;
  libraryId: string;
  libraryName: string;
  code: string;
  description: string;
  unit: string;
  rateMinor: number;
  currency: string;
  trade: string | null;
  category: string | null;
  costKind: SorCostKind;
  active: boolean;
  /** The rate with the contract's adjustment applied, when asked for one. */
  contractRateMinor?: number;
}

export interface SorImportReport {
  created: number;
  updated: number;
  unchanged: number;
  /** Rows refused, with the line in the file and why. Nothing is saved while there are any. */
  errors: { line: number; message: string }[];
  dryRun: boolean;
}
