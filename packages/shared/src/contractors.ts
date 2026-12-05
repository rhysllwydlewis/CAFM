import { z } from 'zod';
import { daysBetween } from './ppm';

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

/** The insurances and accreditations a contractor can hold, with the name people know them by. */
export const CONTRACTOR_DOCUMENT_TYPES = {
  public_liability: { label: 'Public liability insurance', group: 'insurance' },
  employers_liability: { label: 'Employer’s liability insurance', group: 'insurance' },
  professional_indemnity: { label: 'Professional indemnity insurance', group: 'insurance' },
  chas: { label: 'CHAS', group: 'accreditation' },
  safecontractor: { label: 'SafeContractor', group: 'accreditation' },
  constructionline: { label: 'Constructionline', group: 'accreditation' },
  gas_safe: { label: 'Gas Safe registration', group: 'accreditation' },
  niceic: { label: 'NICEIC registration', group: 'accreditation' },
  napit: { label: 'NAPIT registration', group: 'accreditation' },
  refcom: { label: 'REFCOM (F-Gas) registration', group: 'accreditation' },
  leia: { label: 'LEIA membership', group: 'accreditation' },
  bafe: { label: 'BAFE certification', group: 'accreditation' },
  other: { label: 'Other', group: 'accreditation' },
} as const;
export type ContractorDocumentType = keyof typeof CONTRACTOR_DOCUMENT_TYPES;
export const CONTRACTOR_DOCUMENT_KEYS = Object.keys(CONTRACTOR_DOCUMENT_TYPES) as [
  ContractorDocumentType,
  ...ContractorDocumentType[],
];
export const DEFAULT_REQUIRED_DOCUMENTS: ContractorDocumentType[] = ['public_liability', 'employers_liability'];
/** How many days before it runs out a document is called "expiring". */
export const DOCUMENT_WARN_DAYS = 30;

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in the form 2026-12-01.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Use a real date.');

export const contractorDocumentSchema = z
  .object({
    typeKey: z.enum(CONTRACTOR_DOCUMENT_KEYS),
    /** Names an "other" document. Ignored for the standard types, which have their own names. */
    label: z.string().trim().max(120).nullable().optional(),
    reference: optionalText(80),
    coverMinor: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
    issuedOn: isoDay.nullable().optional(),
    /** Left out for a certificate that doesn't run out. */
    expiresOn: isoDay.nullable().optional(),
    notes: optionalText(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.typeKey === 'other' && !value.label) {
      ctx.addIssue({ code: 'custom', path: ['label'], message: 'Say what the document is.' });
    }
    if (value.issuedOn && value.expiresOn && value.expiresOn < value.issuedOn) {
      ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'It can’t run out before it was issued.' });
    }
  });
export const updateContractorDocumentSchema = contractorDocumentSchema;

export const documentRequestSchema = z
  .object({
    typeKey: z.enum(CONTRACTOR_DOCUMENT_KEYS),
    label: z.string().trim().max(120).nullable().optional(),
    note: optionalText(500),
    dueOn: isoDay.nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.typeKey === 'other' && !value.label) {
      ctx.addIssue({ code: 'custom', path: ['label'], message: 'Say what you are asking for.' });
    }
  });

export type DocumentStatus = 'current' | 'expiring' | 'expired';

/** Whether a document is current on a day, close to running out, or has run out. No date means it doesn't expire. */
export function documentStatus(expiresOn: string | null, today: string): DocumentStatus {
  if (!expiresOn) return 'current';
  const left = daysBetween(today, expiresOn);
  if (left < 0) return 'expired';
  return left <= DOCUMENT_WARN_DAYS ? 'expiring' : 'current';
}

export interface DocumentProblem {
  typeKey: string;
  label: string;
  problem: 'missing' | 'expired';
}

/**
 * What stops a contractor being (or staying) approved: each required kind of document needs one that hasn't run
 * out. A kind with only expired documents is "expired"; a kind with none at all is "missing".
 */
export function documentProblems(
  required: readonly string[],
  documents: readonly { typeKey: string; expiresOn: string | null }[],
  today: string,
): DocumentProblem[] {
  return required.flatMap((typeKey) => {
    const mine = documents.filter((document) => document.typeKey === typeKey);
    const label = CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType]?.label ?? typeKey;
    if (mine.some((document) => documentStatus(document.expiresOn, today) !== 'expired')) return [];
    return [{ typeKey, label, problem: mine.length ? ('expired' as const) : ('missing' as const) }];
  });
}

/** The short name of a document type: "NICEIC" for "NICEIC registration". */
export const documentShortName = (label: string) =>
  label.replace(/ (registration|membership|certification)$/, '').replace(/ \(F-Gas\)$/, '');

/** The sentence for what is wrong: "Needs a current public liability insurance." */
export const documentProblemText = (problems: readonly DocumentProblem[]) =>
  problems.length === 0
    ? ''
    : 'Needs a current ' + problems.map((problem) => problem.label.toLowerCase()).join(' and a current ') + '.';

export interface ContractorDocumentView {
  id: string;
  typeKey: string;
  label: string;
  group: 'insurance' | 'accreditation';
  reference: string | null;
  coverMinor: number | null;
  issuedOn: string | null;
  expiresOn: string | null;
  notes: string | null;
  status: DocumentStatus;
  /** Days until it runs out, negative once it has. Null when it doesn't expire. */
  daysLeft: number | null;
  fileCount: number;
  /** Added by the contractor from the portal and not yet accepted by staff. It doesn't count until it is. */
  pendingCheck: boolean;
}

export interface DocumentRequestView {
  id: string;
  typeKey: string;
  label: string;
  note: string | null;
  dueOn: string | null;
  requestedAt: string;
  fulfilledAt: string | null;
}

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
    /** The kinds of document the contractor must hold, current, to be approved and stay approved. */
    requiredDocuments: z
      .array(z.enum(CONTRACTOR_DOCUMENT_KEYS))
      .max(20)
      .default(DEFAULT_REQUIRED_DOCUMENTS)
      .transform((keys) => [...new Set(keys)]),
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
  /** The nearest document to run out (or already out) among those it must hold, for the directory. */
  watch: { label: string; on: string; daysLeft: number; status: DocumentStatus } | null;
  /** What stops it being approved now: a required document missing or run out. */
  problems: DocumentProblem[];
  /** The accreditations it holds that are in date, by their short names (NICEIC, CHAS). */
  accreditations: string[];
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
  requiredDocuments: string[];
  /** The most recent jobs it has been given. */
  jobs: { id: string; number: string; title: string; location: string; status: string; fixDueAt: string | null }[];
  documents: ContractorDocumentView[];
  requests: DocumentRequestView[];
}

export interface BankingView {
  accountName: string;
  sortCode: string | null;
  accountNumber: string;
  updatedAt: string;
}

/** One request for a document, with the company it was sent to, as listed across all contractors. */
export interface DocumentRequestRow extends DocumentRequestView {
  contractorId: string;
  contractorName: string;
  contractorNumber: string;
  /** open, overdue (open and past its date) or answered. */
  state: 'open' | 'overdue' | 'answered';
  daysOverdue: number | null;
  lastRemindedAt: string | null;
}

export const listDocumentRequestsSchema = z
  .object({ state: z.enum(['open', 'overdue', 'answered']).optional() })
  .strict();
