import type { Prisma } from '@fmstead/db';
import type { InspectionSection } from '@fmstead/shared';

type InspectionTemplate = Prisma.InspectionTemplateGetPayload<object>;
type InspectionAnswer = Prisma.InspectionAnswerGetPayload<object>;
type Inspection = Prisma.InspectionGetPayload<object>;

export const memberLabel = { select: { account: { select: { name: true } } } } as const;

export function toTemplate(row: InspectionTemplate, inspectionCount: number) {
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
