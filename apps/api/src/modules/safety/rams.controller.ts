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
import { withTenant, type Tx } from '@fmstead/db';
import {
  createRamsSchema,
  listRamsSchema,
  ramsDecisionSchema,
  updateRamsDraftSchema,
  type RamsContent,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { nextNumber } from '../../core/config';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { loadRams, ramsListInclude, toDetail, toSummary } from './rams-records';
import { ramsConflict, withSafetyWrite } from './safety-scope';

const asDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);

const versionData = (content: RamsContent) => ({
  activity: content.activity,
  hazards: content.hazards,
  methodSteps: content.methodSteps,
  ppe: content.ppe,
  emergency: content.emergency,
  validUntil: asDate(content.validUntil),
});

function assertNotRetired(rams: { status: string }) {
  if (rams.status === 'retired') throw ramsConflict('A retired RAMS can’t be changed.');
}

async function assertPlace(tx: Tx, tenantId: string, contractorId?: string | null, locationId?: string | null) {
  if (
    contractorId &&
    !(await tx.contractor.findFirst({ where: { tenantId, id: contractorId }, select: { id: true } }))
  ) {
    throw new UnprocessableEntityException('That contractor was not found.');
  }
  if (locationId && !(await tx.location.findFirst({ where: { tenantId, id: locationId }, select: { id: true } }))) {
    throw new UnprocessableEntityException('That location was not found.');
  }
}

/** Risk assessments and method statements: written, versioned, submitted and approved before work starts. */
@Controller('rams')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('health_safety')
export class RamsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('safety.read')
  list(@Req() req: Request, @Query() query: unknown) {
    const input = parse(listRamsSchema, query);
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.rams.findMany({
        where: {
          tenantId,
          ...(input.status ? { status: input.status } : {}),
          ...(input.contractorId ? { contractorId: input.contractorId } : {}),
          ...(input.q
            ? {
                OR: [
                  { title: { contains: input.q, mode: 'insensitive' } },
                  { number: { contains: input.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: ramsListInclude,
        orderBy: { number: 'asc' },
        take: 500,
      });
      return { items: rows.map(toSummary) };
    });
  }

  @Get(':id')
  @RequirePermission('safety.read')
  get(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => toDetail(await loadRams(tx, tenantId, id)));
  }

  @Post()
  @RequirePermission('rams.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(createRamsSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'rams.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      await assertPlace(tx, tenantId, input.contractorId, input.locationId);
      const created = await tx.rams.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'rams'),
          title: input.title,
          contractorId: input.contractorId ?? null,
          locationId: input.locationId ?? null,
          createdById: memberId,
        },
        select: { id: true, number: true },
      });
      await tx.ramsVersion.create({ data: { tenantId, ramsId: created.id, version: 1, ...versionData(input) } });
      await audit(
        tx,
        auth,
        { action: 'rams.create', entityType: 'rams', entityId: created.id, changes: { number: created.number } },
        req.ip,
      );
      return toDetail(await loadRams(tx, tenantId, created.id));
    });
  }

  /** Changes the newest version while it is still a draft. */
  @Put(':id/draft')
  @RequirePermission('rams.manage')
  editDraft(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateRamsDraftSchema, body);
    return withSafetyWrite(this.db, req.auth!, 'rams.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const rams = await loadRams(tx, tenantId, id);
      assertNotRetired(rams);
      const draft = rams.versions[0]!;
      if (draft.status !== 'draft') throw ramsConflict('Only a draft can be changed. Start a new version instead.');
      if (input.title && input.title !== rams.title && rams.approvedVersion) {
        throw ramsConflict('The title can’t change once a version has been approved.');
      }
      await tx.ramsVersion.update({ where: { id: draft.id }, data: versionData(input) });
      if (input.title && input.title !== rams.title) {
        await tx.rams.update({ where: { id }, data: { title: input.title } });
      } else {
        await tx.rams.update({ where: { id }, data: { updatedAt: new Date() } });
      }
      await audit(
        tx,
        auth,
        { action: 'rams.edit', entityType: 'rams', entityId: id, changes: { version: draft.version } },
        req.ip,
      );
      return toDetail(await loadRams(tx, tenantId, id));
    });
  }

  /** Starts the next version as a copy of the newest, once nothing is waiting to be reviewed or edited. */
  @Post(':id/versions')
  @RequirePermission('rams.manage')
  newVersion(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'rams.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const rams = await loadRams(tx, tenantId, id);
      assertNotRetired(rams);
      const latest = rams.versions[0]!;
      if (latest.status === 'draft' || latest.status === 'submitted') {
        throw ramsConflict('The newest version is still being written or reviewed.');
      }
      const next = latest.version + 1;
      await tx.ramsVersion.create({
        data: {
          tenantId,
          ramsId: id,
          version: next,
          activity: latest.activity,
          hazards: latest.hazards ?? [],
          methodSteps: latest.methodSteps,
          ppe: latest.ppe,
          emergency: latest.emergency,
          validUntil: latest.validUntil,
        },
      });
      await tx.rams.update({
        where: { id },
        data: { latestVersion: next, status: rams.approvedVersion ? 'approved' : 'draft' },
      });
      await audit(
        tx,
        auth,
        { action: 'rams.new_version', entityType: 'rams', entityId: id, changes: { version: next } },
        req.ip,
      );
      return toDetail(await loadRams(tx, tenantId, id));
    });
  }

  @Post(':id/submit')
  @RequirePermission('rams.manage')
  submit(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'rams.manage', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const rams = await loadRams(tx, tenantId, id);
      assertNotRetired(rams);
      const draft = rams.versions[0]!;
      if (draft.status !== 'draft') throw ramsConflict('Only a draft can be submitted.');
      await tx.ramsVersion.update({
        where: { id: draft.id },
        data: { status: 'submitted', submittedAt: new Date(), submittedById: memberId },
      });
      await tx.rams.update({ where: { id }, data: { status: rams.approvedVersion ? 'approved' : 'submitted' } });
      await audit(
        tx,
        auth,
        { action: 'rams.submit', entityType: 'rams', entityId: id, changes: { version: draft.version } },
        req.ip,
      );
      return toDetail(await loadRams(tx, tenantId, id));
    });
  }

  /** Approves or sends back the submitted version. Whoever submitted it can't decide it. */
  @Post(':id/decision')
  @RequirePermission('rams.approve')
  decide(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(ramsDecisionSchema, body);
    if (input.decision === 'reject' && !input.note) {
      throw new BadRequestException(['Say what needs to change when sending a RAMS back.']);
    }
    return withSafetyWrite(this.db, req.auth!, 'rams.approve', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const rams = await loadRams(tx, tenantId, id);
      assertNotRetired(rams);
      const pending = rams.versions[0]!;
      if (pending.status !== 'submitted') throw ramsConflict('There is nothing waiting to be reviewed.');
      if (pending.submittedById === memberId) {
        throw ramsConflict('Someone else has to review this RAMS: you submitted it.');
      }
      const approve = input.decision === 'approve';
      await tx.ramsVersion.update({
        where: { id: pending.id },
        data: {
          status: approve ? 'approved' : 'rejected',
          decidedAt: new Date(),
          decidedById: memberId,
          decisionNote: input.note,
        },
      });
      if (approve && rams.approvedVersion) {
        await tx.ramsVersion.updateMany({
          where: { tenantId, ramsId: id, version: rams.approvedVersion },
          data: { status: 'superseded' },
        });
      }
      await tx.rams.update({
        where: { id },
        data: {
          approvedVersion: approve ? pending.version : rams.approvedVersion,
          status: approve || rams.approvedVersion ? 'approved' : 'rejected',
        },
      });
      await audit(
        tx,
        auth,
        {
          action: approve ? 'rams.approve' : 'rams.reject',
          entityType: 'rams',
          entityId: id,
          changes: { version: pending.version, note: input.note },
        },
        req.ip,
      );
      return toDetail(await loadRams(tx, tenantId, id));
    });
  }

  @Post(':id/retire')
  @RequirePermission('rams.approve')
  retire(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withSafetyWrite(this.db, req.auth!, 'rams.approve', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const rams = await loadRams(tx, tenantId, id);
      if (rams.status === 'retired') throw ramsConflict('This RAMS is already retired.');
      await tx.rams.update({ where: { id }, data: { status: 'retired' } });
      await audit(tx, auth, { action: 'rams.retire', entityType: 'rams', entityId: id, changes: {} }, req.ip);
      return toDetail(await loadRams(tx, tenantId, id));
    });
  }
}
