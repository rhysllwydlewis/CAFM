import {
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
import { withTenant } from '@fmstead/db';
import {
  addDays,
  createRemedialSchema,
  REMEDIAL_DEFAULT_DAYS,
  REMEDIAL_OPEN,
  REMEDIAL_SEVERITIES,
  updateRemedialSchema,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { loadRequirement, requirementScope, today, toRemedial } from './compliance-records';
import { missingRemedial, missingRequirement, staleRecord, withComplianceWrite } from './compliance-scope';

const MAX_LIST = 1000;

/** Defects that have to be put right, across the register or added by hand to one requirement. */
@Controller('compliance')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance_basic')
export class ComplianceRemedialsController {
  constructor(private readonly db: PrismaService) {}

  /** `state` is open (open or in progress), closed (done or cancelled) or left out for all. */
  @Get('remedials')
  @RequirePermission('compliance.read')
  list(@Req() req: Request, @Query('state') state?: string, @Query('severity') severity?: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    if (severity && !REMEDIAL_SEVERITIES.some((s) => s === severity)) {
      throw new UnprocessableEntityException('Unknown severity.');
    }
    if (state && state !== 'open' && state !== 'closed') throw new UnprocessableEntityException('Unknown state.');
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.complianceRemedial.findMany({
        where: {
          tenantId,
          requirement: requirementScope(auth),
          ...(severity ? { severity } : {}),
          ...(state === 'open' ? { status: { in: [...REMEDIAL_OPEN] } } : {}),
          ...(state === 'closed' ? { status: { notIn: [...REMEDIAL_OPEN] } } : {}),
        },
        include: {
          requirement: {
            select: {
              id: true,
              type: { select: { name: true } },
              location: { select: { name: true } },
              asset: { select: { name: true } },
            },
          },
        },
        orderBy: [{ dueOn: 'asc' }, { id: 'asc' }],
        take: MAX_LIST,
      });
      const now = today();
      return rows.map((row) => ({
        ...toRemedial(row, now),
        requirement: {
          id: row.requirement.id,
          typeName: row.requirement.type.name,
          locationName: row.requirement.location.name,
          assetName: row.requirement.asset?.name ?? null,
        },
      }));
    });
  }

  @Post('requirements/:id/remedials')
  @RequirePermission('compliance.manage')
  add(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(createRemedialSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const requirement = await loadRequirement(tx, auth, id);
      if (!requirement || !requirement.active) throw missingRequirement();
      const row = await tx.complianceRemedial.create({
        data: {
          tenantId,
          requirementId: id,
          title: input.title,
          description: input.description ?? null,
          severity: input.severity,
          dueOn: new Date(input.dueOn ?? addDays(today(), REMEDIAL_DEFAULT_DAYS[input.severity])),
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_remedial.create',
          entityType: 'compliance_remedial',
          entityId: row.id,
          changes: { requirementId: id, severity: row.severity, title: row.title },
        },
        req.ip,
      );
      return toRemedial(row);
    });
  }

  @Put('remedials/:id')
  @RequirePermission('compliance.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateRemedialSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await tx.complianceRemedial.findFirst({
        where: { tenantId, id, requirement: requirementScope(auth) },
      });
      if (!before) throw missingRemedial();
      if (before.version !== input.version) throw staleRecord('remedial action');
      const closing = !REMEDIAL_OPEN.includes(input.status);
      const row = await tx.complianceRemedial.update({
        where: { id },
        data: {
          status: input.status,
          closedAt: closing ? (before.closedAt ?? new Date()) : null,
          closedNote: closing ? (input.closedNote ?? null) : null,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_remedial.update',
          entityType: 'compliance_remedial',
          entityId: id,
          changes: { before: { status: before.status }, after: { status: row.status } },
        },
        req.ip,
      );
      return toRemedial(row);
    });
  }
}
