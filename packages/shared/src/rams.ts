import { z } from 'zod';

const uuid = z.string().uuid();
const shortText = (max: number) => z.string().trim().min(1).max(max);
const textList = (maxItems: number, maxLength: number) =>
  z
    .array(z.string().trim().max(maxLength))
    .max(maxItems)
    .transform((items) => items.filter((item) => item.length > 0));

/** Where a RAMS stands. It follows the newest version, but an approved version stays approved while a newer one is drafted. */
export const RAMS_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'retired'] as const;
export type RamsStatus = (typeof RAMS_STATUSES)[number];
export const RAMS_STATUS_LABELS: Record<RamsStatus, string> = {
  draft: 'Draft',
  submitted: 'To review',
  approved: 'Approved',
  rejected: 'Sent back',
  retired: 'Retired',
};

export const RAMS_VERSION_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'superseded'] as const;
export type RamsVersionStatus = (typeof RAMS_VERSION_STATUSES)[number];

export const RISK_LEVELS = ['low', 'medium', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = { low: 'Low', medium: 'Medium', high: 'High' };

export const hazardSchema = z.object({
  hazard: shortText(300),
  /** How serious the risk is once the controls are in place. */
  risk: z.enum(RISK_LEVELS),
  controls: shortText(1000),
});
export type Hazard = z.infer<typeof hazardSchema>;

const localDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31.')
  .refine((value) => {
    const time = Date.parse(`${value}T00:00:00Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
  }, 'That date does not exist.');

/** The content of one version. */
export const ramsContentSchema = z.object({
  activity: shortText(2000),
  hazards: z.array(hazardSchema).min(1, 'Add at least one hazard.').max(50),
  methodSteps: textList(60, 1000).refine((steps) => steps.length > 0, 'Add at least one step.'),
  ppe: textList(30, 100).default([]),
  emergency: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((value) => value || null),
  validUntil: localDay.nullable().optional(),
});
export type RamsContent = z.infer<typeof ramsContentSchema>;

export const createRamsSchema = ramsContentSchema.extend({
  title: shortText(200),
  contractorId: uuid.nullable().optional(),
  locationId: uuid.nullable().optional(),
});

/** Changing the draft version. The title, contractor and place can change only while the RAMS has no approved version. */
export const updateRamsDraftSchema = ramsContentSchema.extend({
  title: shortText(200).optional(),
});

export const ramsDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((value) => value || null),
});

export const listRamsSchema = z.object({
  status: z.enum(RAMS_STATUSES).optional(),
  contractorId: uuid.optional(),
  q: z.string().trim().max(100).optional(),
});

export interface RamsVersionView extends Omit<RamsContent, 'validUntil'> {
  id: string;
  version: number;
  status: RamsVersionStatus;
  validUntil: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface RamsSummary {
  id: string;
  number: string;
  title: string;
  status: RamsStatus;
  contractor: { id: string; name: string } | null;
  location: { id: string; name: string } | null;
  latestVersion: number;
  approvedVersion: number | null;
  /** The approved version's lapse date, if it has one. */
  approvedUntil: string | null;
  updatedAt: string;
}

/** One person's confirmation that they read an approved version. */
export interface RamsAcknowledgementView {
  version: number;
  contractor: { id: string; name: string };
  personName: string;
  acknowledgedAt: string;
}

export interface RamsDetail extends RamsSummary {
  versions: RamsVersionView[];
  /** Confirmations for the approved version only, newest first. */
  acknowledgements: RamsAcknowledgementView[];
}

/** A RAMS as the contractor company sees it: its approved version, and whether the signed-in person has read it. */
export interface PortalRams {
  id: string;
  number: string;
  title: string;
  location: { id: string; name: string } | null;
  version: number;
  activity: string;
  hazards: Hazard[];
  methodSteps: string[];
  ppe: string[];
  emergency: string | null;
  validUntil: string | null;
  /** True once the approval has run out, so it can't be acknowledged. */
  expired: boolean;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  /** How many people at the company have acknowledged this version. */
  acknowledgedCount: number;
}
