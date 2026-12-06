import { z } from 'zod';

/**
 * Data retention and legal hold (doc 09, UK GDPR). Each data type has an optional retention period in days. A record
 * past its period becomes due for deletion by the purge job, unless a legal hold covers it.
 */

export interface RetentionDataType {
  key: string;
  label: string;
  /** Shortest period an organisation may choose, in days, so records the law or the audit trail needs are kept. */
  minDays: number;
  /** The period when nothing is saved. Null keeps the data until someone chooses a period. */
  defaultDays: number | null;
}

export const RETENTION_DATA_TYPES = [
  { key: 'closed_requests', label: 'Closed requests', minDays: 365, defaultDays: null },
  { key: 'closed_work_orders', label: 'Completed and cancelled work orders', minDays: 365, defaultDays: null },
  { key: 'notifications', label: 'Notifications', minDays: 30, defaultDays: 180 },
  { key: 'site_visits', label: 'Contractor site sign-in records', minDays: 30, defaultDays: 365 },
  { key: 'audit_events', label: 'Audit log', minDays: 365, defaultDays: null },
] as const satisfies readonly RetentionDataType[];

export type RetentionDataTypeKey = (typeof RETENTION_DATA_TYPES)[number]['key'];
export const RETENTION_DATA_TYPE_KEYS = RETENTION_DATA_TYPES.map((t) => t.key) as [
  RetentionDataTypeKey,
  ...RetentionDataTypeKey[],
];

/** The longest period that can be set: 25 years. */
export const RETENTION_MAX_DAYS = 9125;

export interface RetentionPolicyView {
  dataType: RetentionDataTypeKey;
  label: string;
  minDays: number;
  /** Null keeps the data until someone chooses a period. */
  retentionDays: number | null;
  /** True when the organisation has saved its own period; false when the standard one applies. */
  custom: boolean;
  updatedAt: string | null;
}

export const updateRetentionSchema = z.object({
  /** Null keeps the data indefinitely. */
  retentionDays: z
    .number()
    .int('Use a whole number of days.')
    .max(RETENTION_MAX_DAYS, `Use ${RETENTION_MAX_DAYS} days (25 years) or fewer.`)
    .nullable(),
});

/** What a legal hold can cover: a kind of record and its id. */
export const LEGAL_HOLD_ENTITY_TYPES = ['request', 'work_order', 'asset', 'contractor', 'document'] as const;
export type LegalHoldEntityType = (typeof LEGAL_HOLD_ENTITY_TYPES)[number];

export const placeLegalHoldSchema = z.object({
  entityType: z.enum(LEGAL_HOLD_ENTITY_TYPES, { message: 'Choose what the hold covers.' }),
  entityId: z.string().uuid('Choose the record to hold.'),
  reason: z.string().trim().min(3, 'Say why the record is on hold.').max(500, 'Use 500 characters or fewer.'),
});

export const releaseLegalHoldSchema = z.object({
  reason: z.string().trim().min(3, 'Say why the hold is being released.').max(500, 'Use 500 characters or fewer.'),
});

export interface LegalHoldView {
  id: string;
  entityType: LegalHoldEntityType;
  entityId: string;
  reason: string;
  placedBy: string | null;
  placedAt: string;
  releasedAt: string | null;
  releasedBy: string | null;
  releaseReason: string | null;
}

/** Erasing a person's personal data (UK GDPR right to erasure). The person must already be deactivated. */
export const eraseSubjectSchema = z.object({
  reason: z.string().trim().min(3, 'Say why the data is being erased.').max(500, 'Use 500 characters or fewer.'),
});

export interface SubjectErasureResult {
  membershipId: string;
  /** True when the sign-in account was anonymised too. False when the person belongs to other organisations. */
  accountAnonymised: boolean;
  /** What was removed or made anonymous, as counts per kind of data. */
  counts: Record<string, number>;
}
