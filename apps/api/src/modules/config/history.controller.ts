import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { diffSnapshots } from '@fmstead/config-engine';
import { withTenant } from '@fmstead/db';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

/**
 * The kinds of configuration that keep versions (see `recordVersion`), with the words the history
 * screen uses. `rollback` is the path that puts a version back, when the kind has one.
 */
const KINDS = {
  field_definition: {
    label: 'Custom field',
    rollback: (id: string, _data: unknown) => `/api/config/fields/${id}/rollback`,
  },
  workflow_definition: {
    label: 'Workflow',
    rollback: (_id: string, data: unknown) => {
      const type = (data as { entityType?: unknown } | null)?.entityType;
      return typeof type === 'string' ? `/api/config/workflows/${type}/rollback` : null;
    },
  },
  number_sequence: { label: 'Reference numbers', rollback: () => null },
  asset_class: { label: 'Asset class', rollback: () => null },
  request_type: { label: 'Request type', rollback: () => null },
  request_priority: { label: 'Request priority', rollback: () => null },
  request_mailbox: { label: 'Request mailbox', rollback: () => null },
  notification_template: { label: 'Notification template', rollback: () => null },
} as const;
type Kind = keyof typeof KINDS;

const listQuery = z.object({
  kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** A short name for a snapshot, from whichever field the kind keeps one in. */
function nameOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  for (const key of ['label', 'name', 'key', 'address', 'event']) {
    const value = record[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return null;
}

/** Every stored change to configuration, newest first, with who made it and what it changed. */
@Controller('config/history')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class ConfigHistoryController {
  constructor(private readonly db: PrismaService) {}

  /** The latest versions across all configuration, or one kind. */
  @Get()
  @RequirePermission('settings.manage')
  async list(@Query() query: unknown, @Req() req: Request) {
    const { kind, limit } = parse(listQuery, query);
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.configVersion.findMany({
        where: { tenantId, kind: kind ?? { in: Object.keys(KINDS) } },
        orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
        take: limit,
      });
      const by = await memberNames(tx, tenantId, rows);
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        kindLabel: KINDS[row.kind as Kind]?.label ?? row.kind,
        entityId: row.entityId,
        version: row.version,
        name: nameOf(row.data),
        createdAt: row.createdAt,
        createdBy: row.createdByMembership ? (by.get(row.createdByMembership) ?? null) : null,
      }));
    });
  }

  /** Every version of one record, newest first, each with what it changed from the one before. */
  @Get(':kind/:entityId')
  @RequirePermission('settings.manage')
  async versions(
    @Param('kind') kindParam: string,
    @Param('entityId', ParseUUIDPipe) entityId: string,
    @Req() req: Request,
  ) {
    const kind = parse(listQuery.shape.kind.unwrap(), kindParam);
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.configVersion.findMany({
        where: { tenantId, kind, entityId },
        orderBy: { version: 'asc' },
      });
      if (rows.length === 0) throw new NotFoundException();
      const by = await memberNames(tx, tenantId, rows);
      const newest = rows[rows.length - 1]!.version;
      const out = rows.map((row, i) => ({
        version: row.version,
        current: row.version === newest,
        name: nameOf(row.data),
        createdAt: row.createdAt,
        createdBy: row.createdByMembership ? (by.get(row.createdByMembership) ?? null) : null,
        changes: diffSnapshots(rows[i - 1]?.data, row.data),
        data: row.data,
      }));
      return {
        kind,
        kindLabel: KINDS[kind].label,
        entityId,
        rollbackPath: KINDS[kind].rollback(entityId, rows[rows.length - 1]!.data),
        versions: out.reverse(),
      };
    });
  }
}

async function memberNames(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  tenantId: string,
  rows: { createdByMembership: string | null }[],
) {
  const ids = [...new Set(rows.flatMap((r) => (r.createdByMembership ? [r.createdByMembership] : [])))];
  const members = ids.length
    ? await tx.membership.findMany({
        where: { tenantId, id: { in: ids } },
        select: { id: true, account: { select: { name: true } } },
      })
    : [];
  return new Map(members.map((m) => [m.id, m.account.name]));
}
