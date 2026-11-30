import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { INSPECTION_TIME_ZONE, nextNumber, Prisma, scopedLocations, withTenant, type Tx } from '@fmstead/db';
import {
  addDays,
  completeInspectionSchema,
  createInspectionSchema,
  INSPECTION_ACTION_DUE_DAYS,
  INSPECTION_STATUSES,
  inspectionItemAnswers,
  isFileKind,
  isNumberKind,
  localDate,
  saveInspectionAnswersSchema,
  scoreInspection,
  type AttachmentItem,
  type InspectionActionPriority,
  type InspectionItem,
  type InspectionRule,
  type InspectionScoring,
  type InspectionSection,
} from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { memberLabel, toAction, toInspection } from './inspections-records';
import {
  missingInspection,
  inspectionScope,
  missingTemplate,
  staleRecord,
  visibleLocation,
  withInspectionWrite,
} from './inspections-scope';

const include = { location: { select: { name: true } }, assignee: memberLabel } as const;

/**
 * Whether this member can carry out inspections at this place: active, with a role that allows it, and with access to
 * the location. Otherwise they would be assigned an inspection they could never open.
 */
async function canInspectAt(tx: Tx, tenantId: string, memberId: string, locationId: string): Promise<boolean> {
  const member = await tx.membership.findFirst({
    where: { tenantId, id: memberId, status: 'active' },
    include: { tenant: true },
  });
  if (!member) return false;
  const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
  if (!access.permissions.has('inspections.perform')) return false;
  return !!(await tx.location.findFirst({
    where: { ...scopedLocations(member, access.scope), id: locationId },
    select: { id: true },
  }));
}

/** Inspections: scheduled or ad hoc checks of a place against a form, answered, scored and completed. */
@Controller('inspections')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('inspections.read')
  list(@Req() req: Request, @Query('status') status?: string, @Query('mine') mine?: string) {
    const auth = req.auth!;
    const { tenantId, id: memberId } = auth.membership!;
    if (status && !(INSPECTION_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException('Unknown status.');
    }
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspection.findMany({
        where: {
          ...inspectionScope(auth),
          ...(status ? { status } : {}),
          ...(mine === '1' ? { assigneeId: memberId } : {}),
        },
        include,
        orderBy: [{ scheduledOn: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
        take: 500,
      });
      return rows.map((row) => toInspection(row));
    });
  }

  @Get(':id')
  @RequirePermission('inspections.read')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.inspection.findFirst({
        where: { ...inspectionScope(auth), id },
        include: {
          ...include,
          answers: true,
          actions: {
            include: { assignee: memberLabel },
            orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      });
      if (!row) throw missingInspection();
      // The photos and signatures kept for each question, so the screen can show and remove them.
      const kept = await tx.recordAttachment.findMany({
        where: { tenantId, inspectionId: id },
        select: {
          id: true,
          filename: true,
          mediaType: true,
          byteLength: true,
          createdAt: true,
          inspectionItemKey: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      // No prototype, so a question keyed `constructor` or `__proto__` is data like any other.
      const files = Object.create(null) as Record<string, AttachmentItem[]>;
      for (const { inspectionItemKey, createdAt, ...file } of kept) {
        (files[inspectionItemKey!] ??= []).push({ ...file, createdAt: createdAt.toISOString() });
      }
      return { ...toInspection(row, row.answers), files, actions: row.actions.map((a) => toAction(a)) };
    });
  }

  @Post()
  @RequirePermission('inspections.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createInspectionSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const template = await tx.inspectionTemplate.findFirst({
        where: { tenantId, id: input.templateId, active: true },
      });
      if (!template) throw missingTemplate();
      await visibleLocation(tx, auth, input.locationId);
      if (input.assetId) {
        const asset = await tx.asset.findFirst({
          where: { tenantId, id: input.assetId, locationId: input.locationId },
          select: { id: true },
        });
        if (!asset) throw new UnprocessableEntityException('That asset is not at this location.');
      }
      if (input.assigneeId && !(await canInspectAt(tx, tenantId, input.assigneeId, input.locationId))) {
        throw new UnprocessableEntityException('That person cannot carry out inspections at this location.');
      }
      const row = await tx.inspection.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'inspection'),
          templateId: template.id,
          templateName: template.name,
          sections: template.sections as Prisma.InputJsonValue,
          scoring: template.scoring,
          passMarkPercent: template.passMarkPercent,
          locationId: input.locationId,
          assetId: input.assetId ?? null,
          assigneeId: input.assigneeId ?? null,
          scheduledOn: input.scheduledOn ? new Date(`${input.scheduledOn}T00:00:00Z`) : null,
          createdById: auth.membership!.id,
        },
        include,
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection.create',
          entityType: 'inspection',
          entityId: row.id,
          changes: { number: row.number, template: row.templateName, locationId: row.locationId },
        },
        req.ip,
      );
      return toInspection(row);
    });
  }

  /** Saves answers. The first save starts the inspection. Only the assignee, or a manager, can record answers. */
  @Put(':id/answers')
  @RequirePermission('inspections.perform')
  saveAnswers(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(saveInspectionAnswersSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const row = await this.open(tx, auth, id, input.version);
      const items = new Map(
        (row.sections as unknown as InspectionSection[]).flatMap((s) => s.items).map((item) => [item.key, item]),
      );
      for (const answer of input.answers) {
        const item = items.get(answer.key);
        if (!item) throw new UnprocessableEntityException(`There is no question ${answer.key} on this form.`);
        checkAnswer(item, answer.value ?? null, answer.number ?? null, answer.note ?? null);
      }
      const existing = new Map(
        (await tx.inspectionAnswer.findMany({ where: { tenantId, inspectionId: id } })).map((a) => [a.itemKey, a]),
      );
      const changed: { key: string; before: { value: string | null; number: number | null; note: string | null } }[] =
        [];
      for (const answer of input.answers) {
        const previous = existing.get(answer.key);
        if (previous) {
          changed.push({
            key: answer.key,
            before: {
              value: previous.value,
              number: previous.numberValue === null ? null : Number(previous.numberValue),
              note: previous.note,
            },
          });
        }
        const data = {
          value: answer.value ?? null,
          numberValue: answer.number ?? null,
          note: answer.note ?? null,
          answeredAt: new Date(),
          answeredById: auth.membership!.id,
        };
        await tx.inspectionAnswer.upsert({
          where: { tenantId_inspectionId_itemKey: { tenantId, inspectionId: id, itemKey: answer.key } },
          create: { tenantId, inspectionId: id, itemKey: answer.key, ...data },
          update: data,
        });
      }
      if (changed.length) {
        await audit(
          tx,
          auth,
          {
            action: 'inspection.answers_changed',
            entityType: 'inspection',
            entityId: id,
            changes: { number: row.number, replaced: changed },
          },
          req.ip,
        );
      }
      const updated = await tx.inspection.update({
        where: { id },
        data: {
          status: 'in_progress',
          startedAt: row.startedAt ?? new Date(),
          assigneeId: row.assigneeId ?? auth.membership!.id,
          version: { increment: 1 },
        },
        include: { ...include, answers: true },
      });
      return toInspection(updated, updated.answers);
    });
  }

  /** Marks and completes. Required questions must be answered, and a failed question that needs evidence needs a note. */
  @Post(':id/complete')
  @RequirePermission('inspections.perform')
  complete(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(completeInspectionSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.perform', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const row = await this.open(tx, auth, id, input.version);
      const answers = await tx.inspectionAnswer.findMany({ where: { tenantId, inspectionId: id } });
      const kept = await tx.recordAttachment.findMany({
        where: { tenantId, inspectionId: id },
        select: { inspectionItemKey: true },
        distinct: ['inspectionItemKey'],
      });
      const score = scoreInspection(
        row.sections as unknown as InspectionSection[],
        answers.map((a) => ({
          key: a.itemKey,
          value: a.value as never,
          number: a.numberValue === null ? null : Number(a.numberValue),
          note: a.note,
        })),
        row.scoring as InspectionScoring,
        row.passMarkPercent,
        new Set(kept.map((file) => file.inspectionItemKey!)),
      );
      if (score.missing.length) {
        throw new UnprocessableEntityException({
          code: 'inspection_incomplete',
          message: 'Answer every required question, and add the note or photo that an answer needs.',
          missing: score.missing,
        });
      }
      const updated = await tx.inspection.update({
        where: { id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          completedById: auth.membership!.id,
          startedAt: row.startedAt ?? new Date(),
          outcome: score.outcome,
          scorePercent: score.percent,
          version: { increment: 1 },
        },
        include: { ...include, answers: true },
      });
      const raised = await raiseActions(
        tx,
        { tenantId, inspectionId: id, memberId: auth.membership!.id },
        row.sections as unknown as InspectionSection[],
        answers,
        score.failed,
        score.ruled,
      );
      const notified = await notifyRules(
        tx,
        auth,
        {
          tenantId,
          inspectionId: id,
          number: row.number,
          templateName: row.templateName,
          locationId: row.locationId,
          completedById: auth.membership!.id,
        },
        row.sections as unknown as InspectionSection[],
        score.ruled,
      );
      await audit(
        tx,
        auth,
        {
          action: 'inspection.complete',
          entityType: 'inspection',
          entityId: id,
          changes: {
            number: row.number,
            outcome: score.outcome,
            scorePercent: score.percent,
            failed: score.failed.length,
            actionsRaised: raised,
            notified,
          },
        },
        req.ip,
      );
      return toInspection(updated, updated.answers);
    });
  }

  @Post(':id/cancel')
  @RequirePermission('inspections.manage')
  cancel(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(completeInspectionSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const row = await this.open(tx, auth, id, input.version);
      const updated = await tx.inspection.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include,
      });
      await audit(
        tx,
        auth,
        { action: 'inspection.cancel', entityType: 'inspection', entityId: id, changes: { number: row.number } },
        req.ip,
      );
      return toInspection(updated);
    });
  }

  /** The inspection if this person can work on it: in their sites, not finished, at the version they saw. */
  private async open(tx: Tx, auth: AuthContext, id: string, version: number) {
    const row = await tx.inspection.findFirst({ where: { ...inspectionScope(auth), id } });
    if (!row) throw missingInspection();
    if (row.version !== version) throw staleRecord('inspection');
    if (row.status === 'completed' || row.status === 'cancelled') {
      throw new UnprocessableEntityException(`This inspection is ${row.status}.`);
    }
    const manager = auth.access?.permissions.has('inspections.manage');
    if (!manager && row.assigneeId && row.assigneeId !== auth.membership!.id) {
      throw missingInspection();
    }
    return row;
  }
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether what was recorded is something this kind of question can hold. */
function checkAnswer(item: InspectionItem, value: string | null, number: number | null, note: string | null) {
  const refuse = (message: string) => {
    throw new UnprocessableEntityException(`${item.label} ${message}`);
  };
  if (isNumberKind(item.kind)) {
    if (value !== null) refuse('takes a number.');
    return;
  }
  if (item.kind === 'text' || item.kind === 'asset_scan' || item.kind === 'date' || isFileKind(item.kind)) {
    if (value !== null || number !== null)
      refuse(isFileKind(item.kind) ? 'takes a photo, not an answer.' : 'takes a note only.');
    if (item.kind === 'date' && note) {
      // An impossible date such as 2026-13-01 is an invalid Date, which can't be turned back into text.
      const parsed = new Date(`${note}T00:00:00Z`);
      const real = ISO_DAY.test(note) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === note;
      if (!real) refuse('takes a real date, such as 2026-12-01.');
    }
    return;
  }
  if (number !== null) refuse('does not take a number.');
  if (value !== null && !inspectionItemAnswers(item).includes(value)) {
    refuse(`accepts: ${inspectionItemAnswers(item).join(', ')}.`);
  }
}

/**
 * Raises an action for each failed question, and for each answer a rule says to raise one for. A failure is due in
 * the days for a medium priority unless its rule gives another, and the note the inspector wrote is the action's
 * description (after the rule's category, if it has one). A question that already has one (added by hand before
 * completing) is left alone. Returns how many were raised.
 */
async function raiseActions(
  tx: Tx,
  input: { tenantId: string; inspectionId: string; memberId: string },
  sections: InspectionSection[],
  answers: { itemKey: string; note: string | null }[],
  failed: string[],
  ruled: { key: string; rule: InspectionRule }[],
): Promise<number> {
  const { tenantId, inspectionId, memberId } = input;
  const raise = new Map<string, { priority: InspectionActionPriority; category?: string }>(
    failed.map((key) => [key, { priority: 'medium' }]),
  );
  for (const { key, rule } of ruled) if (rule.raise) raise.set(key, rule.raise);
  if (!raise.size) return 0;
  const labels = new Map(sections.flatMap((section) => section.items).map((item) => [item.key, item.label]));
  const notes = new Map(answers.map((answer) => [answer.itemKey, answer.note]));
  const today = localDate(new Date(), INSPECTION_TIME_ZONE);
  const { count } = await tx.inspectionAction.createMany({
    data: [...raise].map(([key, { priority, category }]) => ({
      tenantId,
      inspectionId,
      itemKey: key,
      title: `Put right: ${labels.get(key) ?? key}`.slice(0, 200),
      description: [category ? `Category: ${category}.` : '', notes.get(key) ?? ''].filter(Boolean).join(' ') || null,
      priority,
      dueOn: new Date(`${addDays(today, INSPECTION_ACTION_DUE_DAYS[priority])}T00:00:00Z`),
      createdById: memberId,
    })),
    skipDuplicates: true,
  });
  return count;
}

/**
 * Tells the people who manage inspections, and can open this inspection, about each answer whose rule says to notify.
 * The person who completed it is left out, having just seen it. Returns how many notices were made.
 */
async function notifyRules(
  tx: Tx,
  auth: AuthContext,
  input: {
    tenantId: string;
    inspectionId: string;
    number: string;
    templateName: string;
    locationId: string;
    completedById: string;
  },
  sections: InspectionSection[],
  ruled: { key: string; rule: InspectionRule }[],
): Promise<number> {
  const hits = ruled.filter(({ rule }) => rule.notify);
  if (!hits.length) return 0;
  const { tenantId, inspectionId } = input;
  const members = await tx.membership.findMany({
    where: { tenantId, status: 'active', id: { not: input.completedById } },
    include: { tenant: true, account: { select: { email: true } } },
  });
  // Many people share a role, so what a role may do is worked out once, not once for every member.
  const accessByRole = new Map<string, Awaited<ReturnType<typeof loadAccess>>>();
  const recipients: typeof members = [];
  for (const member of members) {
    let access = accessByRole.get(member.role);
    if (!access) {
      access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
      accessByRole.set(member.role, access);
    }
    if (!access.permissions.has('inspections.manage')) continue;
    // Only someone who could open this inspection: its place, and, for a role limited to its own records or its
    // team's, an inspection given to them or their team. Otherwise they would be told of one they get a 404 for.
    const candidate: AuthContext = { ...auth, membership: member, access };
    const sees = await tx.inspection.findFirst({
      where: { ...inspectionScope(candidate), id: inspectionId },
      select: { id: true },
    });
    if (sees) recipients.push(member);
  }
  if (!recipients.length) return 0;
  const labels = new Map(sections.flatMap((section) => section.items).map((item) => [item.key, item.label]));
  const location = await tx.location.findFirst({ where: { tenantId, id: input.locationId }, select: { name: true } });
  const data = hits.flatMap(({ key, rule }) =>
    recipients.map((member) => ({
      tenantId,
      recipientId: member.id,
      recipientEmail: member.account.email,
      eventKey: `inspection.rule:${inspectionId}:${key}:${member.id}`,
      title: 'An inspection needs attention',
      body: `${input.number} (${input.templateName}) at ${location?.name ?? 'a place you manage'}: "${labels.get(key) ?? key}" was answered "${rule.when === 'out_of_range' ? 'outside its range' : rule.when}".`,
    })),
  );
  const created = await tx.notification.createManyAndReturn({ data, skipDuplicates: true, select: { id: true } });
  if (created.length) {
    await tx.outboxMessage.createMany({
      data: created.map(({ id }) => ({ tenantId, topic: 'notification.deliver', payload: { notificationId: id } })),
    });
  }
  return created.length;
}
