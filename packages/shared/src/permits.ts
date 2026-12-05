import { z } from 'zod';

const uuid = z.string().uuid();
const shortText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => value || null);

export const PERMIT_TYPES = [
  'hot_works',
  'working_at_height',
  'confined_space',
  'electrical_isolation',
  'roof_access',
] as const;
export type PermitType = (typeof PERMIT_TYPES)[number];
export const PERMIT_TYPE_LABELS: Record<PermitType, string> = {
  hot_works: 'Hot works',
  working_at_height: 'Working at height',
  confined_space: 'Confined space',
  electrical_isolation: 'Electrical isolation',
  roof_access: 'Roof access',
};

/** requested → approved → issued → accepted → completed → closed, with suspended and cancelled on the side. */
export const PERMIT_STATUSES = [
  'requested',
  'approved',
  'issued',
  'accepted',
  'suspended',
  'completed',
  'closed',
  'cancelled',
] as const;
export type PermitStatus = (typeof PERMIT_STATUSES)[number];
export const PERMIT_STATUS_LABELS: Record<PermitStatus, string> = {
  requested: 'Requested',
  approved: 'Approved',
  issued: 'Issued',
  accepted: 'Accepted',
  suspended: 'Suspended',
  completed: 'Work complete',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
/** The statuses in which a permit holds its place and time, so another permit can clash with it. */
export const LIVE_PERMIT_STATUSES: readonly PermitStatus[] = [
  'approved',
  'issued',
  'accepted',
  'suspended',
  'completed',
];

export const ISOLATION_STATES = ['planned', 'isolated', 'restored'] as const;
export type IsolationState = (typeof ISOLATION_STATES)[number];
export const ISOLATION_STATE_LABELS: Record<IsolationState, string> = {
  planned: 'Planned',
  isolated: 'Isolated',
  restored: 'Restored',
};

/** The longest a single permit can run. Longer work needs a new permit each day. */
export const MAX_PERMIT_HOURS = 24;
export const DEFAULT_FIRE_WATCH_MINUTES = 60;

const dateTime = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString());

export const createPermitSchema = z
  .object({
    type: z.enum(PERMIT_TYPES),
    title: shortText(200),
    scope: shortText(2000),
    locationId: uuid,
    workOrderId: uuid.nullable().optional(),
    contractorId: uuid.nullable().optional(),
    ramsId: uuid.nullable().optional(),
    receiverName: shortText(200),
    controls: z
      .array(z.string().trim().max(300))
      .max(40)
      .transform((items) => items.filter((item) => item.length > 0))
      .refine((items) => items.length > 0, 'Add at least one control.'),
    validFrom: dateTime,
    validUntil: dateTime,
    /** Hot works only. Defaults to an hour. */
    fireWatchMinutes: z.number().int().min(0).max(480).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const from = Date.parse(value.validFrom);
    const until = Date.parse(value.validUntil);
    if (until <= from)
      ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'The end must be after the start.' });
    else if (until - from > MAX_PERMIT_HOURS * 3_600_000) {
      ctx.addIssue({
        code: 'custom',
        path: ['validUntil'],
        message: `A permit can run for ${MAX_PERMIT_HOURS} hours at most. Raise a new one for the next day.`,
      });
    }
    if (value.type !== 'hot_works' && value.fireWatchMinutes != null) {
      ctx.addIssue({ code: 'custom', path: ['fireWatchMinutes'], message: 'A fire watch applies to hot works only.' });
    }
  });
export type CreatePermitInput = z.infer<typeof createPermitSchema>;

export const permitReasonSchema = z.object({ note: shortText(2000) });

export const listPermitsSchema = z.object({
  status: z.enum(PERMIT_STATUSES).optional(),
  type: z.enum(PERMIT_TYPES).optional(),
  locationId: uuid.optional(),
  workOrderId: uuid.optional(),
  q: z.string().trim().max(100).optional(),
});

export const createIsolationSchema = z.object({
  ref: shortText(50),
  description: shortText(300),
  lockNumber: optionalText(50),
  tagNumber: optionalText(50),
});

export interface PermitIsolationView {
  id: string;
  ref: string;
  description: string;
  lockNumber: string | null;
  tagNumber: string | null;
  state: IsolationState;
  appliedAt: string | null;
  restoredAt: string | null;
}

export interface PermitSummary {
  id: string;
  number: string;
  type: PermitType;
  title: string;
  status: PermitStatus;
  location: { id: string; name: string };
  contractor: { id: string; name: string } | null;
  workOrder: { id: string; number: string } | null;
  rams: { id: string; number: string; title: string } | null;
  receiverName: string;
  validFrom: string;
  validUntil: string;
  /** True when the permit is live but its time has run out. */
  expired: boolean;
  updatedAt: string;
}

export interface PermitConflict {
  id: string;
  number: string;
  type: PermitType;
  status: PermitStatus;
  validFrom: string;
  validUntil: string;
}

export interface PermitDetail extends PermitSummary {
  scope: string;
  controls: string[];
  fireWatchMinutes: number | null;
  /** When a hot works permit's fire watch ends, once the work is complete. */
  fireWatchEndsAt: string | null;
  statusNote: string | null;
  requestedAt: string;
  approvedAt: string | null;
  issuedAt: string | null;
  acceptedAt: string | null;
  completedAt: string | null;
  closedAt: string | null;
  isolations: PermitIsolationView[];
  conflicts: PermitConflict[];
}
