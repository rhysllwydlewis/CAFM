import { z } from 'zod';

const uuid = z.string().uuid();
const version = z.number().int().positive();
const shortText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => value || null);

/** Where a contractor stands. Only an approved one is given new jobs. */
export const CONTRACTOR_STATUSES = ['onboarding', 'approved', 'suspended', 'inactive'] as const;
export type ContractorStatus = (typeof CONTRACTOR_STATUSES)[number];
export const CONTRACTOR_STATUS_LABELS: Record<ContractorStatus, string> = {
  onboarding: 'Onboarding',
  approved: 'Approved',
  suspended: 'Suspended',
  inactive: 'Inactive',
};

/** Why a contractor is suspended. Insurance and accreditation are automatic, when a certificate runs out. */
export const SUSPENSION_REASONS = ['insurance', 'accreditation', 'manual'] as const;
export type SuspensionReason = (typeof SUSPENSION_REASONS)[number];
export const SUSPENSION_REASON_LABELS: Record<SuspensionReason, string> = {
  insurance: 'Insurance expired',
  accreditation: 'Accreditation expired',
  manual: 'Suspended by a person',
};

/** The most that can be kept in a rate: a million, in minor units. */
export const CONTRACTOR_MAX_RATE_MINOR = 100_000_000;

/** A list of short words (trades, areas), tidied: blank entries dropped, repeats (ignoring case) kept once. */
const wordList = (maxItems: number, maxLength: number) =>
  z
    .array(z.string().trim().max(maxLength))
    .max(maxItems * 2)
    .default([])
    .transform((items) => {
      const seen = new Set<string>();
      return items.filter((item) => {
        const key = item.toLowerCase();
        if (!item || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    })
    .refine((items) => items.length <= maxItems, `Up to ${maxItems} entries.`);

const rate = z.number().int().min(0).max(CONTRACTOR_MAX_RATE_MINOR).nullable().optional();

const contractorFields = z
  .object({
    name: shortText(160),
    trades: wordList(20, 60),
    coverage: wordList(30, 80),
    contactName: optionalText(120),
    contactEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email()
      .max(254)
      .nullable()
      .optional()
      .transform((value) => value || null),
    contactPhone: optionalText(40),
    address: optionalText(500),
    companyNumber: optionalText(20),
    vatNumber: optionalText(20),
    rateDayMinor: rate,
    rateOutOfHoursMinor: rate,
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code such as GBP.')
      .default('GBP'),
    paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(),
    preferred: z.boolean().default(false),
    notes: optionalText(2000),
  })
  .strict();

export const contractorSchema = contractorFields;
export const updateContractorSchema = contractorFields.extend({ version });
export type ContractorInput = z.infer<typeof contractorSchema>;

export const listContractorsSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(CONTRACTOR_STATUSES).optional(),
  trade: z.string().trim().max(60).optional(),
  area: z.string().trim().max(80).optional(),
  preferred: z.enum(['1']).optional(),
});

/** Suspending, reinstating or retiring a contractor says why, and is checked against the version. */
export const contractorChangeSchema = z.object({ version, note: shortText(500) }).strict();

/** Bank details: UK sort code and account number, or another country's account number. */
export const bankingSchema = z
  .object({
    accountName: shortText(120),
    sortCode: z
      .string()
      .trim()
      .regex(/^\d{2}-?\d{2}-?\d{2}$/, 'A sort code has six digits, such as 12-34-56.')
      .transform((value) => value.replaceAll('-', ''))
      .nullable()
      .optional()
      .transform((value) => value || null),
    accountNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{6,34}$/, 'An account number is 6 to 34 letters and digits, with no spaces.'),
  })
  .strict();
export type BankingInput = z.infer<typeof bankingSchema>;

export const contractorUsersSchema = z
  .object({ membershipIds: z.array(uuid).max(100) })
  .strict()
  .refine((value) => new Set(value.membershipIds).size === value.membershipIds.length, {
    message: 'Each person can be listed once.',
    path: ['membershipIds'],
  });

/** The rates as text for people: "£68 an hour". */
export const rateText = (minor: number | null | undefined, currency: string): string => {
  if (minor == null) return '—';
  const digits = currencyDigits(currency);
  const value = minor / 10 ** digits;
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: digits }).format(value);
};

function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export interface ContractorSummary {
  id: string;
  number: string;
  name: string;
  status: ContractorStatus;
  suspendedReason: SuspensionReason | null;
  trades: string[];
  coverage: string[];
  preferred: boolean;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  userCount: number;
  openJobs: number;
}

export interface ContractorUserView {
  membershipId: string;
  name: string;
  email: string | null;
  status: string;
}

export interface ContractorDetail extends ContractorSummary {
  address: string | null;
  companyNumber: string | null;
  vatNumber: string | null;
  rateDayMinor: number | null;
  rateOutOfHoursMinor: number | null;
  currency: string;
  paymentTermsDays: number | null;
  notes: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  version: number;
  users: ContractorUserView[];
  /** Whether bank details are held. The details themselves come only from the banking endpoint. */
  hasBanking: boolean;
  totalJobs: number;
}

export interface BankingView {
  accountName: string;
  sortCode: string | null;
  accountNumber: string;
  updatedAt: string;
}
