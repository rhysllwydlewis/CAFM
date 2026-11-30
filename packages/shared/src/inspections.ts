import { z } from 'zod';

const shortText = (max: number) => z.string().trim().min(1).max(max);
const version = z.number().int().positive();

/** What a person records against one question on an inspection form. */
export const INSPECTION_ITEM_KINDS = [
  'pass_fail',
  'yes_no',
  'number',
  'text',
  'temperature',
  'choice',
  'date',
  'photo',
  'signature',
  'asset_scan',
] as const;
export type InspectionItemKind = (typeof INSPECTION_ITEM_KINDS)[number];

/** Answered by choosing a value, which is what a rule can look at (and, for a number, whether it is in range). */
export const INSPECTION_VALUE_KINDS = ['pass_fail', 'yes_no', 'choice'] as const;
/** Answered with a number, which can have an expected range. */
export const INSPECTION_NUMBER_KINDS = ['number', 'temperature'] as const;
/** Answered with one or more photos (a signature is a drawing kept the same way). */
export const INSPECTION_FILE_KINDS = ['photo', 'signature'] as const;
/** Only these earn points when a form is scored. */
export const INSPECTION_SCORED_KINDS = ['pass_fail', 'yes_no'] as const;

export const INSPECTION_ITEM_KIND_LABELS: Record<InspectionItemKind, string> = {
  pass_fail: 'Pass / fail / N/A',
  yes_no: 'Yes / no',
  choice: 'Multiple choice',
  number: 'Number + range',
  temperature: 'Temperature reading',
  text: 'Text',
  photo: 'Photo',
  signature: 'Signature',
  asset_scan: 'Asset scan',
  date: 'Date',
};

const includes = <T extends readonly string[]>(list: T, value: string): value is T[number] => list.includes(value);
export const isValueKind = (kind: string) => includes(INSPECTION_VALUE_KINDS, kind);
export const isNumberKind = (kind: string) => includes(INSPECTION_NUMBER_KINDS, kind);
export const isFileKind = (kind: string) => includes(INSPECTION_FILE_KINDS, kind);
export const isScoredKind = (kind: string) => includes(INSPECTION_SCORED_KINDS, kind);

/** Something to put right that an inspection found. */
export const INSPECTION_ACTION_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type InspectionActionPriority = (typeof INSPECTION_ACTION_PRIORITIES)[number];

/** How a finished inspection is marked: not at all, by the share of passed questions, or by weighted points. */
export const INSPECTION_SCORING = ['none', 'pass_fail', 'score'] as const;
export type InspectionScoring = (typeof INSPECTION_SCORING)[number];

export const INSPECTION_ANSWERS = ['pass', 'fail', 'na', 'yes', 'no'] as const;
export type InspectionAnswerValue = (typeof INSPECTION_ANSWERS)[number];

export const INSPECTION_STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

const itemKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{1,40}$/, 'Use lower-case letters, numbers and underscores.');

/**
 * What happens when a question gets a particular answer: a photo or note is needed before the inspection can be
 * completed, an action is raised, or the people who manage inspections are told. `when` is the answer that sets it
 * off: pass, fail or na; yes, no or na; one of a multiple choice question's options; or `out_of_range` for a
 * number outside its expected range.
 */
export const inspectionRuleSchema = z.object({
  when: shortText(60),
  requirePhoto: z.boolean().default(false),
  requireNote: z.boolean().default(false),
  raise: z
    .object({
      priority: z.enum(INSPECTION_ACTION_PRIORITIES),
      /** What kind of job it is (for example "Fire doors"), kept with the action's description. */
      category: z.string().trim().min(1).max(60).optional(),
    })
    .optional(),
  notify: z.boolean().default(false),
});
export type InspectionRule = z.infer<typeof inspectionRuleSchema>;

export const inspectionItemSchema = z.object({
  /** Stable within the template, so answers keep pointing at the right question after the wording changes. */
  key: itemKey,
  label: shortText(300),
  kind: z.enum(INSPECTION_ITEM_KINDS),
  required: z.boolean().default(true),
  /** Points for a pass when the template is scored. */
  weight: z.number().int().min(1).max(100).default(1),
  allowNa: z.boolean().default(true),
  /** A photo or note must be added when the answer is a fail. */
  evidenceOnFail: z.boolean().default(false),
  /** Help for the person answering. */
  guidance: z.string().trim().max(500).optional(),
  /** The choices of a multiple choice question. */
  // At least two for a multiple choice question is checked with the rest of the form, with a message that says so.
  options: z.array(shortText(60)).max(20).optional(),
  /** The expected range of a number or temperature. A reading outside it can set off a rule. */
  min: z.number().min(-1_000_000_000).max(1_000_000_000).optional(),
  max: z.number().min(-1_000_000_000).max(1_000_000_000).optional(),
  unit: z.string().trim().min(1).max(12).optional(),
  /** Show this question only when an earlier question has this answer. */
  showIf: z.object({ key: itemKey, equals: shortText(60) }).optional(),
  rules: z.array(inspectionRuleSchema).max(8).optional(),
});
export type InspectionItem = z.infer<typeof inspectionItemSchema>;

/** The answers a question of this kind can be given for a rule or a show-if to look at. */
export function inspectionItemAnswers(item: Pick<InspectionItem, 'kind' | 'options' | 'allowNa'>): string[] {
  if (item.kind === 'pass_fail') return item.allowNa ? ['pass', 'fail', 'na'] : ['pass', 'fail'];
  if (item.kind === 'yes_no') return item.allowNa ? ['yes', 'no', 'na'] : ['yes', 'no'];
  if (item.kind === 'choice') return item.options ?? [];
  return [];
}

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
    const seen = new Map<string, InspectionItem>();
    sections.forEach((section, s) =>
      section.items.forEach((item, i) => {
        const at = (field: string) => [s, 'items', i, field];
        const problem = (field: string, message: string) => ctx.addIssue({ code: 'custom', path: at(field), message });
        if (seen.has(item.key)) problem('key', `The question key ${item.key} is used twice.`);
        if (item.kind === 'choice') {
          const options = item.options ?? [];
          if (options.length < 2) problem('options', 'Give a multiple choice question at least two options.');
          else if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) {
            problem('options', 'Each option must be different.');
          }
        } else if (item.options) problem('options', 'Only a multiple choice question has options.');
        if (!isNumberKind(item.kind) && (item.min !== undefined || item.max !== undefined || item.unit)) {
          problem('min', 'Only a number or temperature has a range or a unit.');
        }
        if (item.min !== undefined && item.max !== undefined && item.min > item.max) {
          problem('min', 'The lowest value cannot be above the highest.');
        }
        if (item.showIf) {
          const earlier = seen.get(item.showIf.key);
          if (!earlier || !isValueKind(earlier.kind)) {
            problem('showIf', 'Show a question only after an earlier pass or fail, yes or no, or multiple choice one.');
          } else if (!inspectionItemAnswers(earlier).includes(item.showIf.equals)) {
            problem('showIf', `${earlier.label} cannot be answered "${item.showIf.equals}".`);
          }
        }
        const triggers = isNumberKind(item.kind)
          ? item.min !== undefined || item.max !== undefined
            ? ['out_of_range']
            : []
          : inspectionItemAnswers(item);
        const used = new Set<string>();
        (item.rules ?? []).forEach((rule, r) => {
          const ruleProblem = (message: string) => ctx.addIssue({ code: 'custom', path: [...at('rules'), r], message });
          if (!triggers.includes(rule.when)) {
            ruleProblem(
              isNumberKind(item.kind)
                ? 'Set an expected range before adding a rule for a reading outside it.'
                : `A rule can't look for the answer "${rule.when}" on this question.`,
            );
          }
          if (used.has(rule.when)) ruleProblem(`There is already a rule for "${rule.when}".`);
          used.add(rule.when);
          if (!rule.requirePhoto && !rule.requireNote && !rule.raise && !rule.notify) {
            ruleProblem('A rule has to do something: ask for a photo or note, raise an action or notify.');
          }
        });
        seen.set(item.key, item);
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
/** Publishes the saved draft of a form, at the version of the form it was saved against. */
export const publishInspectionTemplateSchema = z.object({ version });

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
        /** One of the answers for a pass or fail or yes or no question, or an option of a multiple choice one. */
        value: z.string().trim().min(1).max(60).optional(),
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
  value?: string | null;
  number?: number | null;
  note?: string | null;
};

export type InspectionScore = {
  /** Questions that count (not N/A, not hidden, and a pass or fail kind). */
  counted: number;
  points: number;
  possible: number;
  percent: number | null;
  outcome: 'pass' | 'fail' | 'not_scored';
  /** Required questions with no answer, and answers missing the photo or note a rule or the question needs. */
  missing: string[];
  failed: string[];
  /** The rules the answers have set off, in the order of the form. */
  ruled: { key: string; rule: InspectionRule }[];
};

/** The questions a person is shown: one with a show-if appears only while that earlier answer is given. */
export function visibleInspectionKeys(sections: InspectionSection[], answers: AnswerInput[]): Set<string> {
  const byKey = new Map(answers.map((answer) => [answer.key, answer]));
  const shown = new Set<string>();
  for (const item of sections.flatMap((section) => section.items)) {
    if (!item.showIf || (shown.has(item.showIf.key) && byKey.get(item.showIf.key)?.value === item.showIf.equals)) {
      shown.add(item.key);
    }
  }
  return shown;
}

/** The answer that can set off a rule on this question: the chosen value, or `out_of_range` for a reading. */
export function inspectionRuleTrigger(item: InspectionItem, answer: AnswerInput | undefined): string | null {
  if (!answer) return null;
  if (isNumberKind(item.kind)) {
    const n = answer.number;
    if (n == null) return null;
    return (item.min !== undefined && n < item.min) || (item.max !== undefined && n > item.max) ? 'out_of_range' : null;
  }
  return isValueKind(item.kind) ? (answer.value ?? null) : null;
}

/**
 * Marks an inspection against the form it was started from. Only pass or fail and yes or no questions earn points.
 * A hidden question (its show-if is not met) is ignored. A required question left blank blocks completion, so
 * `missing` lists it, and so does an answer that a rule or the question says needs a note or a photo. `files` holds
 * the questions that have at least one photo or signature kept.
 */
export function scoreInspection(
  sections: InspectionSection[],
  answers: AnswerInput[],
  scoring: InspectionScoring,
  passMarkPercent: number,
  files: ReadonlySet<string> = new Set(),
): InspectionScore {
  const byKey = new Map(answers.map((answer) => [answer.key, answer]));
  const shown = visibleInspectionKeys(sections, answers);
  let counted = 0;
  let points = 0;
  let possible = 0;
  const missing: string[] = [];
  const failed: string[] = [];
  const ruled: { key: string; rule: InspectionRule }[] = [];
  for (const item of sections.flatMap((section) => section.items)) {
    if (!shown.has(item.key)) continue;
    const answer = byKey.get(item.key);
    const blank = isFileKind(item.kind)
      ? !files.has(item.key)
      : isNumberKind(item.kind)
        ? answer?.number == null
        : isValueKind(item.kind)
          ? answer?.value == null
          : !answer?.note?.trim();
    if (blank) {
      if (item.required) missing.push(item.key);
      continue;
    }
    const rule = item.rules?.find((candidate) => candidate.when === inspectionRuleTrigger(item, answer));
    if (rule) {
      ruled.push({ key: item.key, rule });
      if (rule.requireNote && !answer?.note?.trim()) missing.push(item.key);
      if (rule.requirePhoto && !files.has(item.key)) missing.push(item.key);
    }
    if (!isScoredKind(item.kind) || answer?.value === 'na') continue;
    counted += 1;
    possible += item.weight;
    if (answer?.value === 'pass' || answer?.value === 'yes') {
      points += item.weight;
    } else {
      failed.push(item.key);
      if (item.evidenceOnFail && !answer?.note?.trim()) missing.push(item.key);
    }
  }
  const uniqueMissing = [...new Set(missing)];
  if (scoring === 'none' || possible === 0) {
    return { counted, points, possible, percent: null, outcome: 'not_scored', missing: uniqueMissing, failed, ruled };
  }
  const exact = (points / possible) * 100;
  const percent = Math.round(exact * 10) / 10;
  const outcome =
    scoring === 'pass_fail' ? (failed.length === 0 ? 'pass' : 'fail') : exact >= passMarkPercent ? 'pass' : 'fail';
  return { counted, points, possible, percent, outcome, missing: uniqueMissing, failed, ruled };
}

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
