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

/** Where a request for quotes stands. Quotes can be sent only while it is open. */
export const RFQ_STATUSES = ['draft', 'open', 'awarded', 'cancelled'] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];
export const RFQ_STATUS_LABELS: Record<RfqStatus, string> = {
  draft: 'Draft',
  open: 'Open for quotes',
  awarded: 'Awarded',
  cancelled: 'Cancelled',
};

export const RFQ_INVITATION_STATUSES = ['invited', 'declined', 'quoted'] as const;
export type RfqInvitationStatus = (typeof RFQ_INVITATION_STATUSES)[number];

export const RFQ_QUOTE_STATUSES = ['submitted', 'awarded', 'not_awarded'] as const;
export type RfqQuoteStatus = (typeof RFQ_QUOTE_STATUSES)[number];

/** How many companies one request can go to, lines one quote can have, and the largest price (a million, minor units). */
export const RFQ_MAX_INVITATIONS = 10;
export const RFQ_MAX_LINES = 50;
export const RFQ_MAX_LINE_MINOR = 100_000_000;

export const rfqSchema = z.object({
  title: shortText(160),
  scope: shortText(5000),
  workOrderId: uuid.nullable().optional().default(null),
  closesAt: z.string().datetime().nullable().optional().default(null),
  contractorIds: z
    .array(uuid)
    .min(1)
    .max(RFQ_MAX_INVITATIONS)
    .refine((ids) => new Set(ids).size === ids.length, 'Each company can be asked once.'),
});
export type RfqInput = z.infer<typeof rfqSchema>;

export const listRfqsSchema = z.object({ status: z.enum(RFQ_STATUSES).optional() });

export const rfqVersionSchema = z.object({ version });

export const awardRfqSchema = z.object({
  version,
  quoteId: uuid,
  note: optionalText(1000),
});

export const declineRfqSchema = z.object({ note: optionalText(500) });

export const quoteLineSchema = z.object({
  description: shortText(300),
  quantity: z.number().int().min(1).max(100_000),
  unitMinor: z.number().int().min(0).max(RFQ_MAX_LINE_MINOR),
});

export const quoteSchema = z.object({
  leadTimeDays: z.number().int().min(0).max(1000),
  warrantyMonths: z.number().int().min(0).max(240).default(0),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .default(null),
  note: optionalText(2000),
  lines: z.array(quoteLineSchema).min(1).max(RFQ_MAX_LINES),
});
export type QuoteInput = z.infer<typeof quoteSchema>;

/** A line's price and a quote's total, in minor units. The server works them out; nobody types a total. */
export const lineTotalMinor = (line: { quantity: number; unitMinor: number }) => line.quantity * line.unitMinor;
export const quoteTotalMinor = (lines: { quantity: number; unitMinor: number }[]) =>
  lines.reduce((sum, line) => sum + lineTotalMinor(line), 0);

/** The largest total a quote may reach: a hundred million minor units (a million pounds). */
export const RFQ_MAX_TOTAL_MINOR = 100_000_000;

export interface RfqQuoteLineView {
  id: string;
  description: string;
  quantity: number;
  unitMinor: number;
  lineMinor: number;
}

export interface RfqQuoteView {
  id: string;
  contractorId: string;
  contractorName: string;
  status: RfqQuoteStatus;
  leadTimeDays: number;
  warrantyMonths: number;
  validUntil: string | null;
  note: string | null;
  totalMinor: number;
  submittedAt: string;
  lines: RfqQuoteLineView[];
  /** What stands out when quotes are side by side. */
  lowest: boolean;
  fastest: boolean;
  longestWarranty: boolean;
}

export interface RfqInvitationView {
  contractorId: string;
  contractorName: string;
  status: RfqInvitationStatus;
  declineNote: string | null;
  invitedAt: string;
  respondedAt: string | null;
}

export interface RfqSummary {
  id: string;
  number: string;
  title: string;
  status: RfqStatus;
  workOrder: { id: string; number: string } | null;
  closesAt: string | null;
  invited: number;
  quoted: number;
  currency: string;
  lowestMinor: number | null;
  createdAt: string;
}

export interface RfqDetail extends Omit<RfqSummary, 'invited' | 'quoted' | 'lowestMinor'> {
  scope: string;
  version: number;
  awardedQuoteId: string | null;
  awardedAt: string | null;
  awardNote: string | null;
  invitations: RfqInvitationView[];
  quotes: RfqQuoteView[];
}

/** What a contractor's own company sees of a request it was asked to quote for: never the other companies. */
export interface PortalRfq {
  id: string;
  number: string;
  title: string;
  scope: string;
  status: RfqStatus;
  closesAt: string | null;
  currency: string;
  invitation: RfqInvitationStatus;
  /** Whether a quote can be sent now: the request is open and has not closed. */
  canQuote: boolean;
  quote: Omit<RfqQuoteView, 'lowest' | 'fastest' | 'longestWarranty' | 'contractorId' | 'contractorName'> | null;
}
