import { z } from 'zod';

const shortText = (max: number) => z.string().trim().min(1).max(max);
const version = z.number().int().positive();

/** What a person records against one question on an inspection form. */
export const INSPECTION_ITEM_KINDS = ['pass_fail', 'yes_no', 'number', 'text'] as const;
export type InspectionItemKind = (typeof INSPECTION_ITEM_KINDS)[number];

/** How a finished inspection is marked: not at all, by the share of passed questions, or by weighted points. */
export const INSPECTION_SCORING = ['none', 'pass_fail', 'score'] as const;
export type InspectionScoring = (typeof INSPECTION_SCORING)[number];

export const INSPECTION_ANSWERS = ['pass', 'fail', 'na', 'yes', 'no'] as const;
export type InspectionAnswerValue = (typeof INSPECTION_ANSWERS)[number];

export const INSPECTION_STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const inspectionItemSchema = z.object({
  /** Stable within the template, so answers keep pointing at the right question after the wording changes. */
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,40}$/, 'Use lower-case letters, numbers and underscores.'),
  label: shortText(300),
  kind: z.enum(INSPECTION_ITEM_KINDS),
  required: z.boolean().default(true),
  /** Points for a pass when the template is scored. */
  weight: z.number().int().min(1).max(100).default(1),
  allowNa: z.boolean().default(true),
  /** A photo or note must be added when the answer is a fail. */
  evidenceOnFail: z.boolean().default(false),
  guidance: z.string().trim().max(500).optional(),
});
export type InspectionItem = z.infer<typeof inspectionItemSchema>;

export const inspectionSectionSchema = z.object({
  title: shortText(120),
  items: z.array(inspectionItemSchema).min(1).max(100),
});
export type InspectionSection = z.infer<typeof inspectionSectionSchema>;

const sectionsSchema = z
  .array(inspectionSectionSchema)
  .min(1)
  .max(30)
  .superRefine((sections, ctx) => {
    const seen = new Set<string>();
    sections.forEach((section, s) =>
      section.items.forEach((item, i) => {
        if (seen.has(item.key)) {
          ctx.addIssue({
            code: 'custom',
            path: [s, 'items', i, 'key'],
            message: `The question key ${item.key} is used twice.`,
          });
        }
        seen.add(item.key);
      }),
    );
  });

const templateFields = {
  name: shortText(120),
  description: z.string().trim().max(500).optional(),
  discipline: z.string().trim().max(60).optional(),
  scoring: z.enum(INSPECTION_SCORING).default('pass_fail'),
  /** The percentage a scored inspection needs to pass. */
  passMarkPercent: z.number().int().min(1).max(100).default(80),
  sections: sectionsSchema,
};
export const inspectionTemplateSchema = z.object(templateFields);
export const updateInspectionTemplateSchema = z.object({ ...templateFields, version });
export type InspectionTemplateInput = z.infer<typeof inspectionTemplateSchema>;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in the form 2026-12-01.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Use a real date.');

export const createInspectionSchema = z.object({
  templateId: z.string().uuid(),
  locationId: z.string().uuid(),
  assetId: z.string().uuid().optional(),
  assigneeId: z.string().uuid().optional(),
  scheduledOn: day.optional(),
});

export const saveInspectionAnswersSchema = z.object({
  version,
  answers: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(40),
        value: z.enum(INSPECTION_ANSWERS).optional(),
        /** Within what the database column (12 whole digits, 6 decimals) can hold. */
        number: z.number().min(-999_999_999_999).max(999_999_999_999).optional(),
        note: z.string().trim().max(1000).optional(),
      }),
    )
    .max(3000)
    .refine((answers) => new Set(answers.map((answer) => answer.key)).size === answers.length, {
      message: 'Send each question once.',
    }),
});

export const completeInspectionSchema = z.object({ version });

export type AnswerInput = {
  key: string;
  value?: InspectionAnswerValue | null;
  number?: number | null;
  note?: string | null;
};

export type InspectionScore = {
  /** Questions that count (not N/A, and a pass or fail kind). */
  counted: number;
  points: number;
  possible: number;
  percent: number | null;
  outcome: 'pass' | 'fail' | 'not_scored';
  /** Required questions with no answer, and failed questions missing the evidence note they need. */
  missing: string[];
  failed: string[];
};

/**
 * Marks an inspection against the form it was started from. Only pass or fail and yes or no questions earn points.
 * A required question left blank blocks completion, so `missing` lists it. A failed question that needs evidence
 * must carry a note.
 */
export function scoreInspection(
  sections: InspectionSection[],
  answers: AnswerInput[],
  scoring: InspectionScoring,
  passMarkPercent: number,
): InspectionScore {
  const byKey = new Map(answers.map((answer) => [answer.key, answer]));
  let counted = 0;
  let points = 0;
  let possible = 0;
  const missing: string[] = [];
  const failed: string[] = [];
  for (const item of sections.flatMap((section) => section.items)) {
    const answer = byKey.get(item.key);
    const blank =
      !answer ||
      (item.kind === 'number'
        ? answer.number == null
        : item.kind === 'text'
          ? !answer.note?.trim()
          : answer.value == null);
    if (blank) {
      if (item.required) missing.push(item.key);
      continue;
    }
    if (item.kind === 'number' || item.kind === 'text' || answer.value === 'na') continue;
    counted += 1;
    possible += item.weight;
    if (answer.value === 'pass' || answer.value === 'yes') {
      points += item.weight;
    } else {
      failed.push(item.key);
      if (item.evidenceOnFail && !answer.note?.trim()) missing.push(item.key);
    }
  }
  if (scoring === 'none' || possible === 0) {
    return { counted, points, possible, percent: null, outcome: 'not_scored', missing, failed };
  }
  const exact = (points / possible) * 100;
  const percent = Math.round(exact * 10) / 10;
  const outcome =
    scoring === 'pass_fail' ? (failed.length === 0 ? 'pass' : 'fail') : exact >= passMarkPercent ? 'pass' : 'fail';
  return { counted, points, possible, percent, outcome, missing: [...new Set(missing)], failed };
}

/** Something to put right that an inspection found. */
export const INSPECTION_ACTION_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type InspectionActionPriority = (typeof INSPECTION_ACTION_PRIORITIES)[number];
export const INSPECTION_ACTION_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export type InspectionActionStatus = (typeof INSPECTION_ACTION_STATUSES)[number];

/** Days allowed to put each priority right, counted from the day the inspection was completed. */
export const INSPECTION_ACTION_DUE_DAYS: Record<InspectionActionPriority, number> = {
  urgent: 1,
  high: 7,
  medium: 14,
  low: 30,
};

export const createInspectionActionSchema = z.object({
  inspectionId: z.string().uuid(),
  itemKey: z.string().trim().min(1).max(40).optional(),
  title: shortText(200),
  description: z.string().trim().max(1000).optional(),
  priority: z.enum(INSPECTION_ACTION_PRIORITIES).default('medium'),
  /** Defaults to the days allowed for the priority. */
  dueOn: day.optional(),
  assigneeId: z.string().uuid().optional(),
});

export const updateInspectionActionSchema = z
  .object({
    version,
    title: shortText(200).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    priority: z.enum(INSPECTION_ACTION_PRIORITIES).optional(),
    dueOn: day.optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    status: z.enum(INSPECTION_ACTION_STATUSES).optional(),
    closedNote: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

/** How often a scheduled inspection comes round. */
export const INSPECTION_SCHEDULE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type InspectionScheduleUnit = (typeof INSPECTION_SCHEDULE_UNITS)[number];

const scheduleFields = {
  name: shortText(120),
  templateId: z.string().uuid(),
  locationId: z.string().uuid(),
  assetId: z.string().uuid().optional(),
  assigneeId: z.string().uuid().optional(),
  unit: z.enum(INSPECTION_SCHEDULE_UNITS),
  interval: z.number().int().min(1).max(365),
  /** The first due day. Later ones are a whole number of intervals from it. */
  startOn: day,
  endsOn: day.optional(),
  /** How many days before it is due that the inspection is raised. */
  leadDays: z.number().int().min(0).max(90).default(7),
};
const endsAfterStart = (value: { startOn: string; endsOn?: string }) => !value.endsOn || value.endsOn >= value.startOn;
const endsMessage = { message: 'The end date cannot be before the start date.', path: ['endsOn'] };

export const createInspectionScheduleSchema = z.object(scheduleFields).refine(endsAfterStart, endsMessage);
export const updateInspectionScheduleSchema = z
  .object({ ...scheduleFields, version, active: z.boolean().default(true) })
  .refine(endsAfterStart, endsMessage);

/** How a checkpoint was reached: a scanned QR code, a tapped NFC tag, or typed in with a note when a label won't read. */
export const ROUND_SCAN_METHODS = ['qr', 'nfc', 'manual'] as const;
export type RoundScanMethod = (typeof ROUND_SCAN_METHODS)[number];
export const ROUND_SCAN_OUTCOMES = ['ok', 'issue'] as const;
export const ROUND_RUN_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export type RoundRunStatus = (typeof ROUND_RUN_STATUSES)[number];

/** What a printed label or NFC tag holds: this prefix and the checkpoint's code. */
export const ROUND_CODE_PREFIX = 'fmstead:chk:';

const checkpointFields = {
  /** Present when editing a checkpoint that already exists, so its printed label keeps working. */
  id: z.string().uuid().optional(),
  label: shortText(120),
  instructions: z.string().trim().max(500).optional(),
  locationId: z.string().uuid().optional(),
  assetId: z.string().uuid().optional(),
  required: z.boolean().default(true),
};
const checkpoints = z.array(z.object(checkpointFields).strict()).min(1).max(100);

const roundFields = {
  name: shortText(120),
  description: z.string().trim().max(500).optional(),
  locationId: z.string().uuid(),
  assigneeId: z.string().uuid().optional(),
  /** In walking order. A checkpoint left out of an update is retired. */
  checkpoints,
};

export const createInspectionRoundSchema = z.object(roundFields).strict();
export const updateInspectionRoundSchema = z
  .object({ ...roundFields, version, active: z.boolean().default(true) })
  .strict();

export const startRoundRunSchema = z.object({}).strict();
export const completeRoundRunSchema = z.object({ version, note: z.string().trim().max(500).optional() }).strict();

/** A scan names the checkpoint by the code on its label. Typing one in by hand (`manual`) needs the checkpoint and a note. */
export const roundScanSchema = z
  .object({
    method: z.enum(ROUND_SCAN_METHODS),
    code: z
      .string()
      .trim()
      .max(100)
      .transform((value) => (value.startsWith(ROUND_CODE_PREFIX) ? value.slice(ROUND_CODE_PREFIX.length) : value))
      .optional(),
    checkpointId: z.string().uuid().optional(),
    outcome: z.enum(ROUND_SCAN_OUTCOMES).default('ok'),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => (v.method === 'manual' ? !!v.checkpointId && !!v.note : !!v.code), {
    message: 'Scan a label, or choose the checkpoint and say why it was not scanned.',
  })
  .refine((v) => v.outcome !== 'issue' || !!v.note, {
    message: 'Say what the problem is.',
    path: ['note'],
  });
