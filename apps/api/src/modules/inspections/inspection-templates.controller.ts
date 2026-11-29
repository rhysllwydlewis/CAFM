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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Prisma, withTenant } from '@fmstead/db';
import { inspectionTemplateSchema, updateInspectionTemplateSchema } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { toTemplate } from './inspections-records';
import { missingTemplate, staleRecord, withInspectionWrite } from './inspections-scope';

/** The organisation's inspection and audit forms. */
@Controller('inspections/templates')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionTemplatesController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('inspections.read')
  list(@Req() req: Request, @Query('retired') retired?: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.inspectionTemplate.findMany({
        where: { tenantId, ...(retired === '1' ? {} : { active: true }) },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const used = await tx.inspection.groupBy({
        by: ['templateId'],
        where: { tenantId, templateId: { in: rows.map((row) => row.id) } },
        _count: true,
      });
      const counts = new Map(used.map((row) => [row.templateId, row._count]));
      return rows.map((row) => toTemplate(row, counts.get(row.id) ?? 0));
    });
  }

  @Post()
  @RequirePermission('inspections.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(inspectionTemplateSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      if (await tx.inspectionTemplate.findFirst({ where: { tenantId, name: input.name }, select: { id: true } })) {
        throw new ConflictException('An inspection form with that name already exists.');
      }
      const row = await tx.inspectionTemplate.create({
        data: {
          tenantId,
          name: input.name,
          description: input.description ?? null,
          discipline: input.discipline ?? null,
          scoring: input.scoring,
          passMarkPercent: input.passMarkPercent,
          sections: input.sections as unknown as Prisma.InputJsonValue,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_template.create',
          entityType: 'inspection_template',
          entityId: row.id,
          changes: { name: row.name, scoring: row.scoring },
        },
        req.ip,
      );
      return toTemplate(row, 0);
    });
  }

  @Put(':id')
  @RequirePermission('inspections.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateInspectionTemplateSchema, body);
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const before = await tx.inspectionTemplate.findFirst({ where: { tenantId, id, active: true } });
      if (!before) throw missingTemplate();
      if (before.version !== input.version) throw staleRecord('inspection form');
      const clash = await tx.inspectionTemplate.findFirst({
        where: { tenantId, name: input.name, id: { not: id } },
        select: { id: true },
      });
      if (clash) throw new ConflictException('An inspection form with that name already exists.');
      const row = await tx.inspectionTemplate.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description ?? null,
          discipline: input.discipline ?? null,
          scoring: input.scoring,
          passMarkPercent: input.passMarkPercent,
          sections: input.sections as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_template.update',
          entityType: 'inspection_template',
          entityId: id,
          changes: {
            before: { name: before.name, scoring: before.scoring },
            after: { name: row.name, scoring: row.scoring },
          },
        },
        req.ip,
      );
      const count = await tx.inspection.count({ where: { tenantId, templateId: id } });
      return toTemplate(row, count);
    });
  }

  /** Retiring a form keeps the inspections already done from it, and frees its name. */
  @Delete(':id')
  @RequirePermission('inspections.manage')
  retire(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withInspectionWrite(this.db, req.auth!, 'inspections.manage', async (tx, auth) => {
      const tenantId = auth.membership!.tenantId;
      const row = await tx.inspectionTemplate.findFirst({ where: { tenantId, id, active: true } });
      if (!row) throw missingTemplate();
      const suffix = ` (retired ${id.slice(-8)})`;
      await tx.inspectionTemplate.update({
        where: { id },
        data: { active: false, name: row.name.slice(0, 120 - suffix.length) + suffix, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        {
          action: 'inspection_template.retire',
          entityType: 'inspection_template',
          entityId: id,
          changes: { name: row.name },
        },
        req.ip,
      );
      return { ok: true };
    });
  }
}
