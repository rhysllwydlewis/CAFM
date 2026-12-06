import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Tx } from '@fmstead/db';
import {
  RETENTION_DATA_TYPES,
  placeLegalHoldSchema,
  releaseLegalHoldSchema,
  updateRetentionSchema,
  type LegalHoldEntityType,
  type LegalHoldView,
  type RetentionPolicyView,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

/** Most released holds the list shows after the active ones. */
const HISTORY_LIMIT = 200;

/** Whether a record of this kind exists in the signed-in organisation (row security already limits the lookup). */
async function recordExists(tx: Tx, tenantId: string, type: LegalHoldEntityType, id: string): Promise<boolean> {
  const where = { id, tenantId };
  const select = { id: true };
  switch (type) {
    case 'request':
      return !!(await tx.serviceRequest.findFirst({ where, select }));
    case 'work_order':
      return !!(await tx.workOrder.findFirst({ where, select }));
    case 'asset':
      return !!(await tx.asset.findFirst({ where, select }));
    case 'contractor':
      return !!(await tx.contractor.findFirst({ where, select }));
    case 'document':
      return !!(await tx.document.findFirst({ where, select }));
  }
}

async function names(tx: Tx, tenantId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const rows = await tx.membership.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, account: { select: { name: true } } },
  });
  return new Map(rows.map((r) => [r.id, r.account.name]));
}

/** Data retention periods and legal holds (doc 09, doc 03 admin). Holds block deletion and purges of a record. */
@Controller('admin/retention')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class RetentionController {
  constructor(private readonly db: PrismaService) {}

  @Get('policies')
  @RequirePermission('retention.manage')
  policies(@Req() req: Request): Promise<RetentionPolicyView[]> {
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const saved = await tx.retentionPolicy.findMany({ where: { tenantId } });
      const byType = new Map(saved.map((p) => [p.dataType, p]));
      return RETENTION_DATA_TYPES.map((t) => {
        const row = byType.get(t.key);
        return {
          dataType: t.key,
          label: t.label,
          minDays: t.minDays,
          retentionDays: row ? row.retentionDays : t.defaultDays,
          custom: !!row,
          updatedAt: row ? row.updatedAt.toISOString() : null,
        };
      });
    });
  }

  @Put('policies/:dataType')
  @RequirePermission('retention.manage')
  async setPolicy(
    @Req() req: Request,
    @Param('dataType') dataType: string,
    @Body() body: unknown,
  ): Promise<RetentionPolicyView> {
    const type = RETENTION_DATA_TYPES.find((t) => t.key === dataType);
    if (!type) throw new NotFoundException('That kind of data has no retention setting.');
    const { retentionDays } = parse(updateRetentionSchema, body);
    if (retentionDays !== null && retentionDays < type.minDays) {
      throw new UnprocessableEntityException(
        `${type.label} must be kept for at least ${type.minDays} days. Use ${type.minDays} or more, or keep it indefinitely.`,
      );
    }
    const auth = req.auth!;
    const { tenantId, id: memberId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const before = await tx.retentionPolicy.findUnique({ where: { tenantId_dataType: { tenantId, dataType } } });
      const row = await tx.retentionPolicy.upsert({
        where: { tenantId_dataType: { tenantId, dataType } },
        create: { tenantId, dataType, retentionDays, updatedById: memberId },
        update: { retentionDays, updatedById: memberId },
      });
      await audit(
        tx,
        auth,
        {
          action: 'retention.policy_updated',
          entityType: 'retention_policy',
          entityId: row.id,
          changes: {
            dataType,
            before: before ? before.retentionDays : type.defaultDays,
            after: retentionDays,
          },
        },
        req.ip,
      );
      return {
        dataType: type.key,
        label: type.label,
        minDays: type.minDays,
        retentionDays: row.retentionDays,
        custom: true,
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  @Get('holds')
  @RequirePermission('retention.manage')
  holds(@Req() req: Request): Promise<LegalHoldView[]> {
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      // Every active hold, then the most recent released history, so an active hold is never pushed out of the list.
      const [active, history] = await Promise.all([
        tx.legalHold.findMany({
          where: { tenantId, releasedAt: null },
          orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
        }),
        tx.legalHold.findMany({
          where: { tenantId, releasedAt: { not: null } },
          orderBy: [{ releasedAt: 'desc' }, { id: 'desc' }],
          take: HISTORY_LIMIT,
        }),
      ]);
      const rows = [...active, ...history];
      const people = await names(
        tx,
        tenantId,
        rows.flatMap((r) => [r.placedById, r.releasedById]),
      );
      return rows.map((r) => ({
        id: r.id,
        entityType: r.entityType as LegalHoldEntityType,
        entityId: r.entityId,
        reason: r.reason,
        placedBy: r.placedById ? (people.get(r.placedById) ?? null) : null,
        placedAt: r.placedAt.toISOString(),
        releasedAt: r.releasedAt?.toISOString() ?? null,
        releasedBy: r.releasedById ? (people.get(r.releasedById) ?? null) : null,
        releaseReason: r.releaseReason,
      }));
    });
  }

  @Post('holds')
  @RequirePermission('retention.manage')
  async place(@Req() req: Request, @Body() body: unknown): Promise<{ id: string }> {
    const input = parse(placeLegalHoldSchema, body);
    const { tenantId, id: memberId } = req.auth!.membership!;
    try {
      return await this.placeHold(req, input, tenantId, memberId);
    } catch (error) {
      // Two people placing a hold on the same record at once: the database allows only one active hold per record.
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('That record is already on hold.');
      throw error;
    }
  }

  private placeHold(
    req: Request,
    input: ReturnType<typeof placeLegalHoldSchema.parse>,
    tenantId: string,
    memberId: string,
  ): Promise<{ id: string }> {
    const auth = req.auth!;
    return withTenant(this.db, tenantId, async (tx) => {
      // Shares a lock with the nightly purge, so a hold can't be placed on a record that is being deleted.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legal-hold:${tenantId}:${input.entityType}:${input.entityId}`}))`;
      if (!(await recordExists(tx, tenantId, input.entityType, input.entityId))) {
        throw new NotFoundException('That record was not found.');
      }
      const active = await tx.legalHold.findFirst({
        where: { tenantId, entityType: input.entityType, entityId: input.entityId, releasedAt: null },
        select: { id: true },
      });
      if (active) throw new ConflictException('That record is already on hold.');
      const row = await tx.legalHold.create({ data: { tenantId, ...input, placedById: memberId } });
      await audit(
        tx,
        auth,
        {
          action: 'retention.hold_placed',
          entityType: input.entityType,
          entityId: input.entityId,
          changes: { holdId: row.id, reason: input.reason },
        },
        req.ip,
      );
      return { id: row.id };
    });
  }

  @Post('holds/:id/release')
  @RequirePermission('retention.manage')
  async release(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ): Promise<{ id: string }> {
    const { reason } = parse(releaseLegalHoldSchema, body);
    const auth = req.auth!;
    const { tenantId, id: memberId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const hold = await tx.legalHold.findFirst({ where: { id, tenantId } });
      if (!hold) throw new NotFoundException('That hold was not found.');
      if (hold.releasedAt) throw new ConflictException('That hold has already been released.');
      // Conditional on the hold still being active, so two people releasing at once can't overwrite the first release.
      const released = await tx.legalHold.updateMany({
        where: { id, tenantId, releasedAt: null },
        data: { releasedAt: new Date(), releasedById: memberId, releaseReason: reason },
      });
      if (released.count === 0) throw new ConflictException('That hold has already been released.');
      await audit(
        tx,
        auth,
        {
          action: 'retention.hold_released',
          entityType: hold.entityType,
          entityId: hold.entityId,
          changes: { holdId: id, reason },
        },
        req.ip,
      );
      return { id };
    });
  }
}
