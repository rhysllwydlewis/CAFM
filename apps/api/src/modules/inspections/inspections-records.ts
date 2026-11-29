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
