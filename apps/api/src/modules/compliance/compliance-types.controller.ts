import {
  Body,
  ConflictException,
  Controller,
  Delete,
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
import { complianceTypeSchema, updateComplianceTypeSchema } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { toType } from './compliance-records';
import { missingType, staleRecord, withComplianceWrite } from './compliance-scope';

/** The organisation's compliance types: what is checked, the law behind it and how often. Editable, never shared. */
@Controller('compliance/types')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance_basic')
export class ComplianceTypesController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('compliance.read')
  list(@Req() req: Request, @Query('retired') retired?: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.complianceType.findMany({
        where: { tenantId, ...(retired === '1' ? {} : { active: true }) },
        orderBy: [{ discipline: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      });
      const used = await tx.complianceRequirement.groupBy({
        by: ['typeId'],
        where: { tenantId, active: true, typeId: { in: rows.map((row) => row.id) } },
        _count: true,
      });
      const counts = new Map(used.map((row) => [row.typeId, row._count]));
      return rows.map((row) => toType(row, counts.get(row.id) ?? 0));
    });
  }

  @Post()
  @RequirePermission('compliance.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(complianceTypeSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      if (await tx.complianceType.findFirst({ where: { tenantId, name: input.name }, select: { id: true } })) {
        throw new ConflictException('A compliance type with that name already exists.');
      }
      const row = await tx.complianceType.create({
        data: {
          tenantId,
          name: input.name,
          discipline: input.discipline,
          legislation: input.legislation ?? null,
          guidance: input.guidance ?? null,
          jurisdictions: input.jurisdictions,
          appliesTo: input.appliesTo,
          frequencyMonths: input.frequencyMonths,
          warnDays: input.warnDays,
          resultScheme: input.resultScheme,
          evidenceNote: input.evidenceNote ?? null,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_type.create',
          entityType: 'compliance_type',
          entityId: row.id,
          changes: { name: row.name, discipline: row.discipline, frequencyMonths: row.frequencyMonths },
        },
        req.ip,
      );
      return toType(row, 0);
    });
  }

  @Put(':id')
  @RequirePermission('compliance.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateComplianceTypeSchema, body);
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await tx.complianceType.findFirst({ where: { tenantId, id, active: true } });
      if (!before) throw missingType();
      if (before.version !== input.version) throw staleRecord('compliance type');
      const clash = await tx.complianceType.findFirst({
        where: { tenantId, name: input.name, id: { not: id } },
        select: { id: true },
      });
      if (clash) throw new ConflictException('A compliance type with that name already exists.');
      const using = await tx.complianceRequirement.count({ where: { tenantId, typeId: id, active: true } });
      if (using && input.appliesTo !== before.appliesTo) {
        throw new UnprocessableEntityException(
          'Requirements already use this type, so it cannot change between a place and an asset.',
        );
      }
      const row = await tx.complianceType.update({
        where: { id },
        data: {
          name: input.name,
          discipline: input.discipline,
          legislation: input.legislation ?? null,
          guidance: input.guidance ?? null,
          jurisdictions: input.jurisdictions,
          appliesTo: input.appliesTo,
          frequencyMonths: input.frequencyMonths,
          warnDays: input.warnDays,
          resultScheme: input.resultScheme,
          evidenceNote: input.evidenceNote ?? null,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'compliance_type.update',
          entityType: 'compliance_type',
          entityId: id,
          changes: {
            before: { name: before.name, frequencyMonths: before.frequencyMonths, warnDays: before.warnDays },
            after: { name: row.name, frequencyMonths: row.frequencyMonths, warnDays: row.warnDays },
          },
        },
        req.ip,
      );
      return toType(row, using);
    });
  }

  /** A type with active requirements can't be retired. Retiring frees its name. */
  @Delete(':id')
  @RequirePermission('compliance.manage')
  retire(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withComplianceWrite(this.db, req.auth!, 'compliance.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const row = await tx.complianceType.findFirst({ where: { tenantId, id, active: true } });
      if (!row) throw missingType();
      const using = await tx.complianceRequirement.count({ where: { tenantId, typeId: id, active: true } });
      if (using) {
        throw new UnprocessableEntityException(
          `${using} active ${using === 1 ? 'requirement uses' : 'requirements use'} this type. Remove ${using === 1 ? 'it' : 'them'} first.`,
        );
      }
      const suffix = ` (retired ${id.slice(-8)})`;
      await tx.complianceType.update({
        where: { id },
        data: { active: false, name: row.name.slice(0, 120 - suffix.length) + suffix, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        { action: 'compliance_type.retire', entityType: 'compliance_type', entityId: id, changes: { name: row.name } },
        req.ip,
      );
      return { ok: true };
    });
  }
}
