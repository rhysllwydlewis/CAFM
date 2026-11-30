import type { Prisma } from '@fmstead/db';
import type { InspectionSection } from '@fmstead/shared';

type InspectionTemplate = Prisma.InspectionTemplateGetPayload<object>;
type InspectionAnswer = Prisma.InspectionAnswerGetPayload<object>;
type Inspection = Prisma.InspectionGetPayload<object>;

export const memberLabel = { select: { account: { select: { name: true } } } } as const;

/** The form fields a draft holds. Only people who manage inspections are shown it. */
type TemplateDraft = {
  name: string;
  description?: string | null;
  discipline?: string | null;
  scoring: 'none' | 'pass_fail' | 'score';
  passMarkPercent: number;
  sections: InspectionSection[];
};

export function toTemplate(row: InspectionTemplate, inspectionCount: number, withDraft = false) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    discipline: row.discipline,
    scoring: row.scoring,
    passMarkPercent: row.passMarkPercent,
    sections: row.sections as unknown as InspectionSection[],
    active: row.active,
    version: row.version,
    inspectionCount,
    updatedAt: row.updatedAt.toISOString(),
    draft:
      withDraft && row.draft && row.draftSavedAt
        ? { ...(row.draft as unknown as TemplateDraft), savedAt: row.draftSavedAt.toISOString() }
        : null,
  };
}

export function toAnswer(row: InspectionAnswer) {
  return {
    key: row.itemKey,
    value: row.value,
    number: row.numberValue === null ? null : Number(row.numberValue),
    note: row.note,
    answeredAt: row.answeredAt.toISOString(),
  };
}

export function toInspection(
  row: Inspection & { location: { name: string }; assignee?: { account: { name: string } } | null },
  answers?: InspectionAnswer[],
) {
  return {
    id: row.id,
    number: row.number,
    templateId: row.templateId,
    templateName: row.templateName,
    locationId: row.locationId,
    locationName: row.location.name,
    assetId: row.assetId,
    assigneeId: row.assigneeId,
    assigneeName: row.assignee?.account.name ?? null,
    scheduledOn: row.scheduledOn?.toISOString().slice(0, 10) ?? null,
    status: row.status,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    outcome: row.outcome,
    scorePercent: row.scorePercent === null ? null : Number(row.scorePercent),
    scoring: row.scoring,
    passMarkPercent: row.passMarkPercent,
    version: row.version,
    ...(answers ? { sections: row.sections as unknown as InspectionSection[], answers: answers.map(toAnswer) } : {}),
  };
}

type InspectionAction = Prisma.InspectionActionGetPayload<object>;
type InspectionSchedule = Prisma.InspectionScheduleGetPayload<object>;

export const toDay = (value: Date) => value.toISOString().slice(0, 10);

export function toAction(
  row: InspectionAction & {
    assignee?: { account: { name: string } } | null;
    inspection?: { number: string; templateName: string; location: { name: string } };
  },
) {
  return {
    id: row.id,
    inspectionId: row.inspectionId,
    inspectionNumber: row.inspection?.number ?? null,
    locationName: row.inspection?.location.name ?? null,
    itemKey: row.itemKey,
    title: row.title,
    description: row.description,
    priority: row.priority,
    dueOn: toDay(row.dueOn),
    assigneeId: row.assigneeId,
    assigneeName: row.assignee?.account.name ?? null,
    status: row.status,
    closedAt: row.closedAt?.toISOString() ?? null,
    closedNote: row.closedNote,
    version: row.version,
  };
}

export function toSchedule(
  row: InspectionSchedule & {
    template: { name: string };
    location: { name: string };
    assignee?: { account: { name: string } } | null;
  },
  nextDueOn: string | null,
) {
  return {
    id: row.id,
    name: row.name,
    templateId: row.templateId,
    templateName: row.template.name,
    locationId: row.locationId,
    locationName: row.location.name,
    assetId: row.assetId,
    assigneeId: row.assigneeId,
    assigneeName: row.assignee?.account.name ?? null,
    unit: row.unit,
    interval: row.intervalCount,
    startOn: toDay(row.startOn),
    endsOn: row.endsOn ? toDay(row.endsOn) : null,
    leadDays: row.leadDays,
    active: row.active,
    nextDueOn,
    version: row.version,
  };
}

type Round = Prisma.InspectionRoundGetPayload<object>;
type Checkpoint = Prisma.RoundCheckpointGetPayload<object>;
type Run = Prisma.InspectionRoundRunGetPayload<object>;
type Scan = Prisma.RoundScanGetPayload<object>;

/** A checkpoint. Its code is what a label carries, so only people who manage rounds are given it. */
export function toCheckpoint(row: Checkpoint, withCode: boolean) {
  return {
    id: row.id,
    label: row.label,
    instructions: row.instructions,
    locationId: row.locationId,
    assetId: row.assetId,
    required: row.required,
    position: row.position,
    active: row.active,
    ...(withCode ? { code: row.code } : {}),
  };
}

export function toRound(
  row: Round & { location: { name: string }; assignee?: { account: { name: string } } | null },
  extra: { checkpointCount: number; lastWalkedAt: Date | null },
  checkpointRows?: Checkpoint[],
  withCode = false,
) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    locationId: row.locationId,
    locationName: row.location.name,
    assigneeId: row.assigneeId,
    assigneeName: row.assignee?.account.name ?? null,
    active: row.active,
    version: row.version,
    checkpointCount: extra.checkpointCount,
    lastWalkedAt: extra.lastWalkedAt?.toISOString() ?? null,
    ...(checkpointRows ? { checkpoints: checkpointRows.map((c) => toCheckpoint(c, withCode)) } : {}),
  };
}

export type RunSnapshot = { id: string; label: string; required: boolean; position: number };

export function toScan(row: Scan) {
  return {
    id: row.id,
    checkpointId: row.checkpointId,
    method: row.method,
    outcome: row.outcome,
    note: row.note,
    scannedAt: row.scannedAt.toISOString(),
  };
}

export function toRun(
  row: Run & { location: { name: string }; startedBy: { account: { name: string } } },
  scans: Scan[],
) {
  const stops = row.checkpoints as unknown as RunSnapshot[];
  const scanned = new Set(scans.map((s) => s.checkpointId));
  const required = stops.filter((s) => s.required);
  return {
    id: row.id,
    roundId: row.roundId,
    roundName: row.roundName,
    locationId: row.locationId,
    locationName: row.location.name,
    status: row.status,
    startedById: row.startedById,
    startedByName: row.startedBy.account.name,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    endedNote: row.endedNote,
    version: row.version,
    checkpoints: stops.map((s) => ({ ...s, scanned: scanned.has(s.id) })),
    scans: scans.map(toScan),
    requiredCount: required.length,
    requiredScanned: required.filter((s) => scanned.has(s.id)).length,
    issueCount: scans.filter((s) => s.outcome === 'issue').length,
  };
}
