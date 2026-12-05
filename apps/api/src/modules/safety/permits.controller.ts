import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Tx } from '@fmstead/db';
import {
  DEFAULT_FIRE_WATCH_MINUTES,
  createIsolationSchema,
  createPermitSchema,
  listPermitsSchema,
  permitReasonSchema,
  type PermitStatus,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { nextNumber } from '../../core/config';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import {
  detailOf,
  findConflicts,
  fireWatchEnd,
  loadPermit,
  permitInclude,
  toPermitSummary,
  type PermitRow,
} from './permit-records';
import { permitConflict, withSafetyWrite } from './safety-scope';

const dayMs = (value: Date) => value.getTime();

function requireStatus(permit: PermitRow, allowed: PermitStatus[], message: string) {
  if (!allowed.includes(permit.status as PermitStatus)) throw permitConflict(message);
}

function requireInTime(permit: PermitRow, now: Date, needStarted: boolean) {
  if (dayMs(permit.validUntil) <= dayMs(now)) throw permitConflict('This permit has run out of time. Raise a new one.');
  if (needStarted && dayMs(permit.validFrom) > dayMs(now)) throw permitConflict('This permit has not started yet.');
}

async function requireNoConflicts(tx: Tx, tenantId: string, permit: PermitRow) {
  const clashes = await findConflicts(tx, tenantId, permit);
  if (clashes.length > 0) {
    throw permitConflict(
      `Another permit holds this place at the same time: ${clashes.map((c) => c.number).join(', ')}.`,
    );
  }
}

/** A contractor's work needs an approved method statement that is still in date when the permit ends. */
async function requireRams(tx: Tx, tenantId: string, permit: PermitRow) {
  if (!permit.ramsId) {
    if (permit.contractorId) throw permitConflict('A contractor’s permit needs an approved RAMS before it is issued.');
    return;
  }
  const rams = await tx.rams.findFirst({
    where: { tenantId, id: permit.ramsId },
    include: { versions: { where: { status: 'approved' } } },
  });
  const approved = rams?.versions.find((v) => v.version === rams.approvedVersion);
  if (!rams || rams.status === 'retired' || !approved) {
    throw permitConflict('The RAMS linked to this permit is not approved.');
  }
  if (approved.validUntil && approved.validUntil.getTime() + 86_400_000 <= dayMs(permit.validUntil)) {
    throw permitConflict('The RAMS approval lapses before this permit ends.');
  }
}

async function assertLinks(
  tx: Tx,
  tenantId: string,
  input: { locationId: string; workOrderId?: string | null; contractorId?: string | null; ramsId?: string | null },
) {
  const missing = (what: string) => new UnprocessableEntityException(`That ${what} was not found.`);
  if (!(await tx.location.findFirst({ where: { tenantId, id: input.locationId }, select: { id: true } }))) {
    throw missing('location');
  }
  if (
    input.workOrderId &&
    !(await tx.workOrder.findFirst({ where: { tenantId, id: input.workOrderId }, select: { id: true } }))
  ) {
    throw missing('work order');
  }
  if (
    input.contractorId &&
    !(await tx.contractor.findFirst({ where: { tenantId, id: input.contractorId }, select: { id: true } }))
  ) {
    throw missing('contractor');
  }
  if (input.ramsId) {
    const rams = await tx.rams.findFirst({ where: { tenantId, id: input.ramsId }, select: { status: true } });
    if (!rams) throw missing('RAMS');
    if (rams.status === 'retired') throw new UnprocessableEntityException('That RAMS is retired.');
  }
}

/** Permits to work: written permission for dangerous work at one place and time, with isolations (LOTO) recorded. */
@Controller('permits')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('health_safety')
export class PermitsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('safety.read')
  list(@Req() req: Request, @Query() query: unknown) {
    const input = parse(listPermitsSchema, query);
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.permit.findMany({
        where: {
          tenantId,
          ...(input.status ? { status: input.status } : {}),
          ...(input.type ? { type: input.type } : {}),
          ...(input.locationId ? { locationId: input.locationId } : {}),
          ...(input.workOrderId ? { workOrderId: input.workOrderId } : {}),
          ...(input.q
            ? {
                OR: [
                  { title: { contains: input.q, mode: 'insensitive' } },
                  { number: { contains: input.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: permitInclude,
        orderBy: { number: 'asc' },
        take: 500,
      });
      const now = new Date();
      return { items: rows.map((row) => toPermitSummary(row, now)) };
    });
  }

  @Get(':id')
  @RequirePermission('safety.read')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, (tx) => detailOf(tx, tenantId, id));
  }

  @Get(':id/conflicts')
  @RequirePermission('safety.read')
  conflicts(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => ({
      items: await findConflicts(tx, tenantId, await loadPermit(tx, tenantId, id)),
    }));
  }

  @Post()
  @RequirePermission('permit.manage')
  request(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createPermitSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      if (Date.parse(input.validUntil) <= Date.now()) {
        throw new UnprocessableEntityException('The permit would already have ended.');
      }
      await assertLinks(tx, tenantId, input);
      const created = await tx.permit.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'permit'),
          type: input.type,
          title: input.title,
          scope: input.scope,
          locationId: input.locationId,
          workOrderId: input.workOrderId ?? null,
          contractorId: input.contractorId ?? null,
          ramsId: input.ramsId ?? null,
          receiverName: input.receiverName,
          controls: input.controls,
          validFrom: new Date(input.validFrom),
          validUntil: new Date(input.validUntil),
          fireWatchMinutes: input.type === 'hot_works' ? (input.fireWatchMinutes ?? DEFAULT_FIRE_WATCH_MINUTES) : null,
          requestedById: memberId,
        },
        select: { id: true, number: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'permit.request',
          entityType: 'permit',
          entityId: created.id,
          changes: { number: created.number, type: input.type },
        },
        req.ip,
      );
      return detailOf(tx, tenantId, created.id);
    });
  }

  /** Approving is a separate step from asking: whoever requested a permit can't approve it. */
  @Post(':id/approve')
  @RequirePermission('permit.approve')
  approve(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.approve', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['requested'], 'Only a requested permit can be approved.');
      requireInTime(permit, new Date(), false);
      if (permit.requestedById === memberId) {
        throw permitConflict('Someone else has to approve this permit: you requested it.');
      }
      await tx.permit.update({
        where: { id },
        data: { status: 'approved', approvedById: memberId, approvedAt: new Date() },
      });
      await audit(tx, auth, { action: 'permit.approve', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  /** Issuing hands the permit to the receiver. It is refused if another permit holds the place at the same time. */
  @Post(':id/issue')
  @RequirePermission('permit.manage')
  issue(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['approved'], 'Only an approved permit can be issued.');
      requireInTime(permit, new Date(), false);
      await requireNoConflicts(tx, tenantId, permit);
      await requireRams(tx, tenantId, permit);
      if (permit.type === 'electrical_isolation' && permit.isolations.length === 0) {
        throw permitConflict('An electrical isolation permit needs at least one isolation recorded.');
      }
      await tx.permit.update({
        where: { id },
        data: { status: 'issued', issuedById: memberId, issuedAt: new Date() },
      });
      await audit(tx, auth, { action: 'permit.issue', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  /** The receiver accepts once every planned isolation is applied. The issuer can't accept their own permit. */
  @Post(':id/accept')
  @RequirePermission('permit.manage')
  accept(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['issued'], 'Only an issued permit can be accepted.');
      requireInTime(permit, new Date(), true);
      if (permit.issuedById === memberId) {
        throw permitConflict('Someone else has to accept this permit: you issued it.');
      }
      if (permit.isolations.some((i) => i.state === 'planned')) {
        throw permitConflict('Every planned isolation has to be applied before the work starts.');
      }
      await tx.permit.update({
        where: { id },
        data: { status: 'accepted', acceptedById: memberId, acceptedAt: new Date() },
      });
      await audit(tx, auth, { action: 'permit.accept', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  @Post(':id/suspend')
  @RequirePermission('permit.manage')
  suspend(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(permitReasonSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['issued', 'accepted'], 'Only an issued or accepted permit can be suspended.');
      await tx.permit.update({ where: { id }, data: { status: 'suspended', statusNote: input.note } });
      await audit(
        tx,
        auth,
        { action: 'permit.suspend', entityType: 'permit', entityId: id, changes: { note: input.note } },
        req.ip,
      );
      return detailOf(tx, tenantId, id);
    });
  }

  @Post(':id/resume')
  @RequirePermission('permit.manage')
  resume(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['suspended'], 'Only a suspended permit can be resumed.');
      requireInTime(permit, new Date(), false);
      await requireNoConflicts(tx, tenantId, permit);
      await tx.permit.update({
        where: { id },
        data: { status: permit.acceptedAt ? 'accepted' : 'issued', statusNote: null },
      });
      await audit(tx, auth, { action: 'permit.resume', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  /** The work is finished. A hot works permit then stays open for its fire watch. */
  @Post(':id/complete')
  @RequirePermission('permit.manage')
  complete(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['accepted'], 'Only an accepted permit can be marked as work complete.');
      await tx.permit.update({
        where: { id },
        data: { status: 'completed', completedById: memberId, completedAt: new Date() },
      });
      await audit(tx, auth, { action: 'permit.complete', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  /** Closing needs the fire watch to be over and every isolation restored. */
  @Post(':id/close')
  @RequirePermission('permit.manage')
  close(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(permit, ['completed'], 'Only a permit with the work complete can be closed.');
      const watchEnds = fireWatchEnd(permit);
      if (watchEnds && watchEnds.getTime() > Date.now()) {
        throw permitConflict(`The fire watch runs until ${watchEnds.toISOString()}. Close the permit after that.`);
      }
      if (permit.isolations.some((i) => i.state === 'isolated')) {
        throw permitConflict('Every isolation has to be restored before the permit is closed.');
      }
      await tx.permit.update({
        where: { id },
        data: { status: 'closed', closedById: memberId, closedAt: new Date() },
      });
      await audit(tx, auth, { action: 'permit.close', entityType: 'permit', entityId: id, changes: {} }, req.ip);
      return detailOf(tx, tenantId, id);
    });
  }

  @Post(':id/cancel')
  @RequirePermission('permit.manage')
  cancel(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(permitReasonSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(
        permit,
        ['requested', 'approved', 'issued', 'suspended'],
        'Only a permit that has not started work can be cancelled. Suspend or complete the others.',
      );
      if (permit.isolations.some((i) => i.state === 'isolated')) {
        throw permitConflict('Restore every isolation before cancelling the permit.');
      }
      await tx.permit.update({ where: { id }, data: { status: 'cancelled', statusNote: input.note } });
      await audit(
        tx,
        auth,
        { action: 'permit.cancel', entityType: 'permit', entityId: id, changes: { note: input.note } },
        req.ip,
      );
      return detailOf(tx, tenantId, id);
    });
  }

  @Post(':id/isolations')
  @RequirePermission('permit.manage')
  addIsolation(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(createIsolationSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      requireStatus(
        permit,
        ['requested', 'approved', 'issued', 'accepted', 'suspended'],
        'Isolations can’t be added once the work is complete or the permit is closed.',
      );
      if (permit.isolations.some((i) => i.ref.toLowerCase() === input.ref.toLowerCase())) {
        throw permitConflict('This permit already has an isolation with that reference.');
      }
      const created = await tx.permitIsolation.create({
        data: {
          tenantId,
          permitId: id,
          ref: input.ref,
          description: input.description,
          lockNumber: input.lockNumber,
          tagNumber: input.tagNumber,
        },
        select: { id: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'permit.isolation_add',
          entityType: 'permit',
          entityId: id,
          changes: { isolation: created.id, ref: input.ref },
        },
        req.ip,
      );
      return detailOf(tx, tenantId, id);
    });
  }

  @Post(':id/isolations/:isolationId/apply')
  @RequirePermission('permit.manage')
  applyIsolation(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('isolationId', ParseUUIDPipe) isolationId: string,
  ) {
    return this.moveIsolation(req, id, isolationId, 'isolated');
  }

  @Post(':id/isolations/:isolationId/restore')
  @RequirePermission('permit.manage')
  restoreIsolation(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('isolationId', ParseUUIDPipe) isolationId: string,
  ) {
    return this.moveIsolation(req, id, isolationId, 'restored');
  }

  private moveIsolation(req: Request, id: string, isolationId: string, to: 'isolated' | 'restored') {
    return withSafetyWrite(this.db, req.auth!, 'permit.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const permit = await loadPermit(tx, tenantId, id);
      const isolation = permit.isolations.find((i) => i.id === isolationId);
      if (!isolation) throw permitConflict('That isolation is not on this permit.');
      if (to === 'isolated') {
        requireStatus(permit, ['issued', 'accepted', 'suspended'], 'Isolations are applied once the permit is issued.');
        if (isolation.state !== 'planned') throw permitConflict('Only a planned isolation can be applied.');
        await tx.permitIsolation.update({
          where: { id: isolationId },
          data: { state: 'isolated', appliedById: memberId, appliedAt: new Date() },
        });
      } else {
        requireStatus(
          permit,
          ['issued', 'accepted', 'suspended', 'completed'],
          'Isolations are restored while the permit is open.',
        );
        if (isolation.state !== 'isolated') throw permitConflict('Only an applied isolation can be restored.');
        await tx.permitIsolation.update({
          where: { id: isolationId },
          data: { state: 'restored', restoredById: memberId, restoredAt: new Date() },
        });
      }
      await audit(
        tx,
        auth,
        {
          action: to === 'isolated' ? 'permit.isolation_apply' : 'permit.isolation_restore',
          entityType: 'permit',
          entityId: id,
          changes: { isolation: isolationId, ref: isolation.ref },
        },
        req.ip,
      );
      return detailOf(tx, tenantId, id);
    });
  }
}
