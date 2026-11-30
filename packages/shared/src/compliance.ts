import { z } from 'zod';
import { addMonths, daysBetween } from './ppm';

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

/** The nations a statutory duty can differ between (doc 02 § 6). An empty list means the whole of the UK. */
export const COMPLIANCE_JURISDICTIONS = ['england', 'wales', 'scotland', 'northern_ireland'] as const;
export type ComplianceJurisdiction = (typeof COMPLIANCE_JURISDICTIONS)[number];
export const COMPLIANCE_JURISDICTION_LABELS: Record<ComplianceJurisdiction, string> = {
  england: 'England',
  wales: 'Wales',
  scotland: 'Scotland',
  northern_ireland: 'Northern Ireland',
};

export const COMPLIANCE_APPLIES_TO = ['location', 'asset'] as const;
export type ComplianceAppliesTo = (typeof COMPLIANCE_APPLIES_TO)[number];

/**
 * Which results a certificate of this type can record: pass or fail, satisfactory or unsatisfactory (for a report such
 * as an EICR, whose defects are coded C1, C2, C3 or FI as remedial actions), or none.
 */
export const COMPLIANCE_RESULT_SCHEMES = ['pass_fail', 'severity', 'none'] as const;
export type ComplianceResultScheme = (typeof COMPLIANCE_RESULT_SCHEMES)[number];

export const COMPLIANCE_RESULTS = ['pass', 'fail', 'satisfactory', 'unsatisfactory', 'none'] as const;
export type ComplianceResult = (typeof COMPLIANCE_RESULTS)[number];
export const COMPLIANCE_RESULT_LABELS: Record<ComplianceResult, string> = {
  pass: 'Pass',
  fail: 'Fail',
  satisfactory: 'Satisfactory',
  unsatisfactory: 'Unsatisfactory',
  none: 'No result recorded',
};
/** The results each scheme accepts. */
export const COMPLIANCE_SCHEME_RESULTS: Record<ComplianceResultScheme, readonly ComplianceResult[]> = {
  pass_fail: ['pass', 'fail'],
  severity: ['satisfactory', 'unsatisfactory'],
  none: ['none'],
};
/** A result that means the check did not pass, so the requirement is not compliant however long the date runs. */
export const COMPLIANCE_FAILED_RESULTS: readonly ComplianceResult[] = ['fail', 'unsatisfactory'];

/** How serious a defect is (the EICR codes), and how many days the organisation has to put it right by default. */
export const REMEDIAL_SEVERITIES = ['c1', 'c2', 'c3', 'fi'] as const;
export type RemedialSeverity = (typeof REMEDIAL_SEVERITIES)[number];
export const REMEDIAL_SEVERITY_LABELS: Record<RemedialSeverity, string> = {
  c1: 'C1: danger present',
  c2: 'C2: potentially dangerous',
  c3: 'C3: improvement recommended',
  fi: 'FI: further investigation',
};
export const REMEDIAL_DEFAULT_DAYS: Record<RemedialSeverity, number> = { c1: 0, c2: 28, c3: 180, fi: 28 };
export const REMEDIAL_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export type RemedialStatus = (typeof REMEDIAL_STATUSES)[number];
export const REMEDIAL_OPEN: readonly RemedialStatus[] = ['open', 'in_progress'];

/** Where a requirement stands (doc 02 § 6). */
export const COMPLIANCE_STATUSES = [
  'compliant',
  'compliant_with_actions',
  'due_soon',
  'overdue',
  'not_applicable',
] as const;
export type ComplianceStatus = (typeof COMPLIANCE_STATUSES)[number];
export const COMPLIANCE_STATUS_LABELS: Record<ComplianceStatus, string> = {
  compliant: 'Compliant',
  compliant_with_actions: 'Compliant with actions',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  not_applicable: 'Not applicable',
};

export interface ComplianceStatusInput {
  notApplicable: boolean;
  /** The first date it must be done by, used until there is a certificate. */
  firstDueOn: string | null;
  frequencyMonths: number | null;
  warnDays: number;
  /** The newest certificate, by the date it was issued. */
  latest: { issuedOn: string; expiresOn: string | null; result: ComplianceResult } | null;
  /** Open remedial actions (open or in progress). */
  openRemedials: number;
}

export interface ComplianceStatusResult {
  status: ComplianceStatus;
  /** The date it next falls due, or null for a certificate that does not expire. */
  dueOn: string | null;
  /** Why, in a few words, for the matrix to show. */
  reason: 'not_applicable' | 'no_certificate' | 'failed' | 'expired' | 'expiring' | 'in_date' | 'no_expiry';
}

/**
 * The status of one requirement on one day. Never stored: it is worked out from the newest certificate, so a
 * certificate that runs out turns the requirement overdue without anything having to run.
 *
 * - No certificate yet: overdue once the first due date has passed (or if there is none), else due soon. It is never
 *   called compliant without evidence.
 * - A failed result is overdue, because the check has to be done again.
 * - A certificate runs to its own expiry date, or to the type's frequency after it was issued.
 * - In date but with remedial actions still open is "compliant with actions".
 */
export function complianceStatus(input: ComplianceStatusInput, today: string): ComplianceStatusResult {
  if (input.notApplicable) return { status: 'not_applicable', dueOn: null, reason: 'not_applicable' };
  const { latest } = input;
  if (!latest) {
    const dueOn = input.firstDueOn;
    const late = !dueOn || daysBetween(today, dueOn) < 0;
    return { status: late ? 'overdue' : 'due_soon', dueOn, reason: 'no_certificate' };
  }
  const dueOn = latest.expiresOn ?? (input.frequencyMonths ? addMonths(latest.issuedOn, input.frequencyMonths) : null);
  if (COMPLIANCE_FAILED_RESULTS.includes(latest.result)) return { status: 'overdue', dueOn, reason: 'failed' };
  if (!dueOn) return withActions('compliant', null, 'no_expiry', input);
  const left = daysBetween(today, dueOn);
  if (left < 0) return { status: 'overdue', dueOn, reason: 'expired' };
  if (left <= input.warnDays) return { status: 'due_soon', dueOn, reason: 'expiring' };
  return withActions('compliant', dueOn, 'in_date', input);
}

/**
 * Whether a requirement's status calls for an alert or a job now: overdue, or due soon with the due day inside the
 * type's warning window. A first check due further off than that still shows as due soon on the register but waits.
 */
export function complianceNeedsAction(state: ComplianceStatusResult, warnDays: number, today: string): boolean {
  if (state.status === 'overdue') return true;
  if (state.status !== 'due_soon') return false;
  return !state.dueOn || daysBetween(today, state.dueOn) <= warnDays;
}

function withActions(
  status: 'compliant',
  dueOn: string | null,
  reason: ComplianceStatusResult['reason'],
  input: ComplianceStatusInput,
): ComplianceStatusResult {
  return { status: input.openRemedials > 0 ? 'compliant_with_actions' : status, dueOn, reason };
}

/* Types ----------------------------------------------------------------------------------------------------- */

const typeFields = {
  name: shortText(120),
  discipline: shortText(60),
  legislation: z.string().trim().max(300).nullish(),
  guidance: z.string().trim().max(1000).nullish(),
  jurisdictions: z.array(z.enum(COMPLIANCE_JURISDICTIONS)).max(4).default([]),
  appliesTo: z.enum(COMPLIANCE_APPLIES_TO).default('location'),
  frequencyMonths: z.number().int().min(1).max(240).nullable().default(null),
  warnDays: z.number().int().min(0).max(365).default(60),
  resultScheme: z.enum(COMPLIANCE_RESULT_SCHEMES).default('pass_fail'),
  evidenceNote: z.string().trim().max(1000).nullish(),
};
export const complianceTypeSchema = z.object(typeFields);
export const updateComplianceTypeSchema = z.object({ ...typeFields, version });
export type ComplianceTypeInput = z.infer<typeof complianceTypeSchema>;

export interface ComplianceTypeRecord {
  id: string;
  name: string;
  discipline: string;
  legislation: string | null;
  guidance: string | null;
  jurisdictions: ComplianceJurisdiction[];
  appliesTo: ComplianceAppliesTo;
  frequencyMonths: number | null;
  warnDays: number;
  resultScheme: ComplianceResultScheme;
  evidenceNote: string | null;
  builtin: boolean;
  templateKey: string | null;
  active: boolean;
  version: number;
  requirements: number;
}

/* Requirements ----------------------------------------------------------------------------------------------- */

const requirementFields = {
  assetId: uuid.nullish(),
  responsibleId: uuid.nullish(),
  contractorName: z.string().trim().max(120).nullish(),
  firstDueOn: day.nullish(),
  notes: z.string().trim().max(2000).nullish(),
  notApplicable: z.boolean().default(false),
  notApplicableWhy: z.string().trim().max(500).nullish(),
};
const needsReason = (value: { notApplicable: boolean; notApplicableWhy?: string | null }, ctx: z.RefinementCtx) => {
  if (value.notApplicable && !value.notApplicableWhy?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['notApplicableWhy'], message: 'Say why it does not apply here.' });
  }
};
export const complianceRequirementSchema = z
  .object({ typeId: uuid, locationId: uuid, ...requirementFields })
  .superRefine(needsReason);
export const updateComplianceRequirementSchema = z.object({ ...requirementFields, version }).superRefine(needsReason);
export type ComplianceRequirementInput = z.infer<typeof complianceRequirementSchema>;

export interface ComplianceCertificateRecord {
  id: string;
  reference: string | null;
  issuedOn: string;
  expiresOn: string | null;
  result: ComplianceResult;
  issuedBy: string | null;
  notes: string | null;
  createdAt: string;
  /** How many files (a scan or photo) are kept with it as evidence. */
  fileCount: number;
}

export interface ComplianceRemedialRecord {
  id: string;
  requirementId: string;
  certificateId: string | null;
  title: string;
  description: string | null;
  severity: RemedialSeverity;
  dueOn: string;
  status: RemedialStatus;
  overdue: boolean;
  closedAt: string | null;
  closedNote: string | null;
  version: number;
  /** For the list across all requirements. */
  requirement?: { id: string; typeName: string; locationName: string; assetName: string | null };
}

/** The filters on the register list. A malformed id is a validation error, not a database error. */
export const complianceRequirementQuerySchema = z.object({
  locationId: uuid.optional(),
  typeId: uuid.optional(),
});

export interface ComplianceRequirementRecord {
  id: string;
  type: {
    id: string;
    name: string;
    discipline: string;
    legislation: string | null;
    resultScheme: ComplianceResultScheme;
  };
  location: { id: string; name: string };
  asset: { id: string; number: string; name: string } | null;
  responsible: { id: string; name: string } | null;
  contractorName: string | null;
  notApplicable: boolean;
  notApplicableWhy: string | null;
  firstDueOn: string | null;
  notes: string | null;
  status: ComplianceStatus;
  statusReason: ComplianceStatusResult['reason'];
  dueOn: string | null;
  latestCertificate: ComplianceCertificateRecord | null;
  openRemedials: number;
  version: number;
}

export interface ComplianceRequirementDetail extends ComplianceRequirementRecord {
  certificates: ComplianceCertificateRecord[];
  remedials: ComplianceRemedialRecord[];
}

/* Certificates and remedials --------------------------------------------------------------------------------- */

export const remedialInputSchema = z.object({
  title: shortText(200),
  description: z.string().trim().max(2000).nullish(),
  severity: z.enum(REMEDIAL_SEVERITIES),
  /** Left out, it is the severity's default number of days from the certificate. */
  dueOn: day.nullish(),
});

export const complianceCertificateSchema = z
  .object({
    reference: z.string().trim().max(120).nullish(),
    issuedOn: day,
    expiresOn: day.nullish(),
    result: z.enum(COMPLIANCE_RESULTS),
    issuedBy: z.string().trim().max(160).nullish(),
    notes: z.string().trim().max(2000).nullish(),
    /** Defects the certificate found, each becoming a remedial action. */
    remedials: z.array(remedialInputSchema).max(100).default([]),
  })
  .superRefine((value, ctx) => {
    if (value.expiresOn && value.expiresOn < value.issuedOn) {
      ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'It cannot run out before it was issued.' });
    }
  });
export type ComplianceCertificateInput = z.infer<typeof complianceCertificateSchema>;

export const createRemedialSchema = remedialInputSchema;
export const updateRemedialSchema = z.object({
  status: z.enum(REMEDIAL_STATUSES),
  closedNote: z.string().trim().max(1000).nullish(),
  version,
});
