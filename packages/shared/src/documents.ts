import { z } from 'zod';
import { daysBetween } from './ppm';

/** The records a document can be linked to. */
export const DOCUMENT_LINK_TYPES = ['asset', 'location', 'contract', 'contractor', 'work_order', 'request'] as const;
export type DocumentLinkType = (typeof DOCUMENT_LINK_TYPES)[number];

/** The optional details a document type can make mandatory. */
export const DOCUMENT_DETAIL_FIELDS = {
  reference: 'Reference',
  issuer: 'Issued by',
  description: 'Description',
} as const;
export type DocumentDetailField = keyof typeof DOCUMENT_DETAIL_FIELDS;
const DETAIL_KEYS = Object.keys(DOCUMENT_DETAIL_FIELDS) as [DocumentDetailField, ...DocumentDetailField[]];

/** How many days before a document's expiry or review date it is called "due soon". */
export const DOCUMENT_DUE_SOON_DAYS = 30;
/** Versions a document can hold. */
export const DOCUMENT_VERSION_LIMIT = 100;

const uuid = z.string().uuid();
const version = z.number().int().positive();
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => value || null);
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in the form 2026-12-01.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Use a real date.');
const optionalDay = isoDay.nullable().optional();

export const documentFolderSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the folder a name.').max(120),
    parentId: uuid.nullable().optional(),
  })
  .strict();

export const documentTypeSchema = z
  .object({
    key: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Use lower-case letters, numbers and underscores, starting with a letter.'),
    name: z.string().trim().min(1, 'Give the type a name.').max(120),
    requireExpiry: z.boolean().default(false),
    requireReview: z.boolean().default(false),
    requiredFields: z
      .array(z.enum(DETAIL_KEYS))
      .max(DETAIL_KEYS.length)
      .default([])
      .transform((fields) => [...new Set(fields)]),
  })
  .strict();
export const updateDocumentTypeSchema = documentTypeSchema.omit({ key: true }).extend({ version });

export const documentSchema = z
  .object({
    title: z.string().trim().min(1, 'Give the document a title.').max(200),
    folderId: uuid.nullable().optional(),
    typeId: uuid.nullable().optional(),
    reference: text(80),
    issuer: text(120),
    description: text(1000),
    expiresOn: optionalDay,
    reviewOn: optionalDay,
  })
  .strict();
export const updateDocumentSchema = documentSchema.extend({
  version,
  status: z.enum(['active', 'archived']).default('active'),
});

export const documentLinkSchema = z.object({ recordType: z.enum(DOCUMENT_LINK_TYPES), recordId: uuid }).strict();

export const documentVersionNoteSchema = z.object({ note: text(300) }).strict();

export interface DocumentTypeRules {
  name: string;
  requireExpiry: boolean;
  requireReview: boolean;
  requiredFields: readonly string[];
}

/** What is missing from a document, in words, given the rules of its type. Empty when it is complete. */
export function documentDetailProblems(
  rules: DocumentTypeRules | null,
  value: {
    reference?: string | null;
    issuer?: string | null;
    description?: string | null;
    expiresOn?: string | null;
    reviewOn?: string | null;
  },
): string[] {
  if (!rules) return [];
  const problems: string[] = [];
  for (const field of rules.requiredFields) {
    if (!value[field as DocumentDetailField]) {
      problems.push(`${DOCUMENT_DETAIL_FIELDS[field as DocumentDetailField] ?? field} is needed for ${rules.name}.`);
    }
  }
  if (rules.requireExpiry && !value.expiresOn) problems.push(`An expiry date is needed for ${rules.name}.`);
  if (rules.requireReview && !value.reviewOn) problems.push(`A review date is needed for ${rules.name}.`);
  return problems;
}

export type DocumentDateState = 'none' | 'ok' | 'due_soon' | 'overdue';

/** Whether a date (expiry or review) is far off, close, or has passed. A document with no date has none to watch. */
export function documentDateState(date: string | null, today: string): DocumentDateState {
  if (!date) return 'none';
  const left = daysBetween(today, date);
  if (left < 0) return 'overdue';
  return left <= DOCUMENT_DUE_SOON_DAYS ? 'due_soon' : 'ok';
}

export interface DocumentVersionItem {
  id: string;
  number: number;
  attachmentId: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
}
export interface DocumentLinkItem {
  id: string;
  recordType: DocumentLinkType;
  recordId: string;
  label: string | null;
}
export interface DocumentListItem {
  id: string;
  title: string;
  folderId: string | null;
  typeId: string | null;
  typeName: string | null;
  reference: string | null;
  status: 'active' | 'archived';
  expiresOn: string | null;
  reviewOn: string | null;
  expiry: DocumentDateState;
  review: DocumentDateState;
  checkedOutByName: string | null;
  versionCount: number;
  currentFilename: string | null;
  updatedAt: string;
}
export interface DocumentDetail extends DocumentListItem {
  issuer: string | null;
  description: string | null;
  checkedOutById: string | null;
  checkedOutAt: string | null;
  version: number;
  versions: DocumentVersionItem[];
  links: DocumentLinkItem[];
}

/** Days an external link can last: at least a day, and never longer than a quarter. */
export const DOCUMENT_SHARE_MAX_DAYS = 90;
export const DOCUMENT_SHARE_DEFAULT_DAYS = 7;
/** Live links a document can have at once. */
export const DOCUMENT_SHARE_LIMIT = 20;

export const documentShareSchema = z
  .object({
    recipient: z.string().trim().min(1, 'Say who this is for.').max(200),
    expiresInDays: z.number().int().min(1).max(DOCUMENT_SHARE_MAX_DAYS).default(DOCUMENT_SHARE_DEFAULT_DAYS),
  })
  .strict();

export interface DocumentShareItem {
  id: string;
  recipient: string;
  expiresAt: string;
  revokedAt: string | null;
  /** active, expired or revoked, worked out when it is read. */
  state: 'active' | 'expired' | 'revoked';
  downloadCount: number;
  lastDownloadAt: string | null;
  createdAt: string;
  createdByName: string | null;
}

/** What the person with the link sees before downloading. */
export interface SharedDocument {
  title: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  organisationName: string;
  expiresAt: string;
}
