import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { DEFAULT_SEQUENCES } from '@fmstead/config-engine';
import { withTenant } from '@fmstead/db';
import { feature } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';

/** The version of the export file, so an import can tell what it is reading. */
export const CONFIG_EXPORT_FORMAT = 'fmstead-config-1';

/**
 * Configuration as a JSON file, so a template can move between organisations (doc 02 § Admin).
 * It holds settings only: no records, people or secrets.
 */
@Controller('config/export')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ConfigExportController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('settings.manage')
  async export(@Req() req: Request) {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    const withWorkflows = feature(auth.access!.entitlements, 'workflows');
    return withTenant(this.db, tenantId, async (tx) => {
      const [fields, sequences, workflows] = await Promise.all([
        tx.fieldDefinition.findMany({
          where: { tenantId, active: true },
          orderBy: [{ entityType: 'asc' }, { position: 'asc' }, { key: 'asc' }],
        }),
        tx.numberSequence.findMany({ where: { tenantId }, orderBy: { key: 'asc' } }),
        withWorkflows
          ? tx.workflowDefinition.findMany({
              where: { tenantId },
              include: { states: true, transitions: true },
              orderBy: { entityType: 'asc' },
            })
          : Promise.resolve([]),
      ]);
      const saved = new Map(sequences.map((s) => [s.key, s.format]));
      await audit(
        tx,
        auth,
        { action: 'config.exported', entityType: 'config', entityId: tenantId, changes: { fields: fields.length } },
        req.ip,
      );
      return {
        format: CONFIG_EXPORT_FORMAT,
        exportedAt: new Date().toISOString(),
        fields: fields.map((f) => ({
          entityType: f.entityType,
          key: f.key,
          label: f.label,
          type: f.type,
          required: f.required,
          helpText: f.helpText ?? undefined,
          options: f.options ?? undefined,
          min: f.min ?? undefined,
          max: f.max ?? undefined,
          maxLength: f.maxLength ?? undefined,
        })),
        numbering: Object.entries(DEFAULT_SEQUENCES).map(([key, format]) => ({
          key,
          format: saved.get(key) ?? format,
        })),
        workflows: workflows.map((w) => ({
          entityType: w.entityType,
          name: w.name,
          states: [...w.states]
            .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
            .map((s) => ({
              key: s.key,
              label: s.label,
              category: s.category,
              initial: s.initial,
              position: s.position,
            })),
          transitions: [...w.transitions]
            .sort((a, b) => a.fromKey.localeCompare(b.fromKey) || a.toKey.localeCompare(b.toKey))
            .map((t) => ({
              from: t.fromKey,
              to: t.toKey,
              label: t.label,
              permissions: t.permissions,
              requiredFields: t.requiredFields,
              requireReason: t.requireReason,
            })),
        })),
      };
    });
  }
}
