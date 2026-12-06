import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { hashToken, newToken, withTenant, type Tx } from '@fmstead/db';
import {
  API_KEY_LIMIT,
  API_KEY_PREFIX,
  createApiKeySchema,
  type ApiKeyItem,
  type ApiKeyScope,
  type CreatedApiKey,
} from '@fmstead/shared';
import { assertNotDemoLocked } from '../../core/access-rules';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

const DAY_MS = 86_400_000;
/** Characters of the key kept in plain view: the "fms_" and a few more, enough to tell keys apart. */
const PREFIX_LENGTH = 10;

type Row = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: Date | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  createdById: string | null;
};

function toItem(row: Row, names: Map<string, string>): ApiKeyItem {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes as ApiKeyScope[],
    state: row.revokedAt ? 'revoked' : row.expiresAt && row.expiresAt <= new Date() ? 'expired' : 'active',
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdById ? (names.get(row.createdById) ?? null) : null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

async function namesOf(tx: Tx, tenantId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const rows = await tx.membership.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, account: { select: { name: true } } },
  });
  return new Map(rows.map((r) => [r.id, r.account.name]));
}

/** API keys for the public API (P2A-09). Administrators make and revoke them; the key itself is shown once. */
@Controller('admin/api-keys')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('api')
export class ApiKeysController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('api.manage')
  list(@Req() req: Request): Promise<ApiKeyItem[]> {
    const tenantId = req.auth!.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.apiKey.findMany({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const names = await namesOf(
        tx,
        tenantId,
        rows.map((r) => r.createdById),
      );
      return rows.map((r) => toItem(r, names));
    });
  }

  @Post()
  @RequirePermission('api.manage')
  async create(@Req() req: Request, @Body() body: unknown): Promise<CreatedApiKey> {
    const input = parse(createApiKeySchema, body);
    const auth = req.auth!;
    const { tenantId, id: memberId, tenant } = auth.membership!;
    // In the demo, nobody can make a key that could reach the shared data from outside (doc 06).
    assertNotDemoLocked(tenant.demo);
    const { token } = newToken();
    const key = `${API_KEY_PREFIX}${token}`;
    return withTenant(this.db, tenantId, async (tx) => {
      const live = await tx.apiKey.count({
        where: { tenantId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      });
      if (live >= API_KEY_LIMIT) {
        throw new ConflictException(
          `An organisation can have ${API_KEY_LIMIT} live keys. Revoke one you no longer use.`,
        );
      }
      const row = await tx.apiKey.create({
        data: {
          tenantId,
          name: input.name,
          prefix: key.slice(0, PREFIX_LENGTH),
          tokenHash: hashToken(key),
          scopes: input.scopes,
          expiresAt: input.expiresInDays === null ? null : new Date(Date.now() + input.expiresInDays * DAY_MS),
          createdById: memberId,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'api_key.created',
          entityType: 'api_key',
          entityId: row.id,
          // Never the key, only what it can do.
          changes: { name: row.name, scopes: input.scopes, expiresAt: row.expiresAt?.toISOString() ?? null },
        },
        req.ip,
      );
      const names = await namesOf(tx, tenantId, [memberId]);
      return { key, item: toItem(row, names) };
    });
  }

  @Delete(':id')
  @RequirePermission('api.manage')
  async revoke(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<ApiKeyItem> {
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    assertNotDemoLocked(auth.membership!.tenant.demo);
    return withTenant(this.db, tenantId, async (tx) => {
      const row = await tx.apiKey.findFirst({ where: { id, tenantId } });
      if (!row) throw new NotFoundException('That API key does not exist.');
      const saved = row.revokedAt ? row : await tx.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
      if (!row.revokedAt) {
        await audit(
          tx,
          auth,
          { action: 'api_key.revoked', entityType: 'api_key', entityId: id, changes: { name: row.name } },
          req.ip,
        );
      }
      const names = await namesOf(tx, tenantId, [saved.createdById]);
      return toItem(saved, names);
    });
  }
}
