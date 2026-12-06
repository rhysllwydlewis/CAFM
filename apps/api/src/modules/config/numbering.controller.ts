import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { z } from 'zod';
import { DEFAULT_SEQUENCES, formatNumber, validateFormat } from '@fmstead/config-engine';
import { type Prisma, type Tx, withTenant } from '@fmstead/db';
import { audit } from '../../core/audit';
import { PermissionGuard, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { recordVersion } from '../../core/config';
import type { AuthContext } from '../../core/session';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';

/** Saves a reference number format and records the version; shared by the editor, rollback and import. */
export async function setSequence(
  tx: Tx,
  auth: AuthContext,
  key: string,
  format: string,
  action: string,
  ip?: string,
  extra: Record<string, number> = {},
) {
  const tenantId = auth.membership!.tenantId;
  const before = await tx.numberSequence.findUnique({ where: { tenantId_key: { tenantId, key } } });
  const row = await tx.numberSequence.upsert({
    where: { tenantId_key: { tenantId, key } },
    create: { tenantId, key, format },
    update: { format },
  });
  const version = await recordVersion(tx, auth, 'number_sequence', row.id, { key, format });
  await audit(
    tx,
    auth,
    {
      action,
      entityType: 'number_sequence',
      entityId: row.id,
      changes: {
        before: { format: before?.format ?? DEFAULT_SEQUENCES[key] },
        after: { format },
        version,
        ...extra,
      } as Prisma.InputJsonValue,
    },
    ip,
  );
  return { key, format, nextValue: row.nextValue };
}

/** Numbering formats for records such as work orders (doc 02 § 0). */
@Controller('config/numbering')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
export class NumberingController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('settings.manage')
  async list(@Req() req: Request) {
    const tenantId = req.auth!.membership!.tenantId;
    const rows = await withTenant(this.db, tenantId, (tx) => tx.numberSequence.findMany({ where: { tenantId } }));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return Object.entries(DEFAULT_SEQUENCES).map(([key, format]) => {
      const row = byKey.get(key);
      const f = row?.format ?? format;
      return {
        key,
        format: f,
        nextValue: row?.nextValue ?? 1,
        example: formatNumber(f, row?.nextValue ?? 1, new Date(), { SITE: 'CDF' }),
      };
    });
  }

  @Put(':key')
  @RequirePermission('settings.manage')
  async setFormat(@Param('key') key: string, @Body() body: unknown, @Req() req: Request) {
    if (!Object.hasOwn(DEFAULT_SEQUENCES, key)) throw new UnprocessableEntityException({ code: 'unknown_sequence' });
    const { format } = parse(z.object({ format: z.string().trim() }), body);
    const problem = validateFormat(format);
    if (problem) throw new UnprocessableEntityException({ code: 'invalid_format', message: problem });
    const auth = req.auth!;
    return withTenant(this.db, auth.membership!.tenantId, (tx) =>
      setSequence(tx, auth, key, format, 'numbering.updated', req.ip),
    );
  }

  /** Puts a reference number format back as it was at an earlier version. The rollback is itself a new version. */
  @Post(':id/rollback')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  async rollback(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    const { version } = parse(z.object({ version: z.number().int().positive() }), body);
    const auth = req.auth!;
    const tenantId = auth.membership!.tenantId;
    return withTenant(this.db, tenantId, async (tx) => {
      const target = await tx.configVersion.findFirst({
        where: { tenantId, kind: 'number_sequence', entityId: id, version },
      });
      if (!target) throw new NotFoundException({ code: 'version_not_found' });
      const { key, format } = z.object({ key: z.string(), format: z.string() }).parse(target.data);
      if (!Object.hasOwn(DEFAULT_SEQUENCES, key) || validateFormat(format))
        throw new UnprocessableEntityException({ code: 'invalid_format' });
      return setSequence(tx, auth, key, format, 'numbering.rolled_back', req.ip, { toVersion: version });
    });
  }
}
