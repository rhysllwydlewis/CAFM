import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { withTenant } from '@fmstead/db';
import { PUBLIC_API_PAGE_SIZE } from '@fmstead/shared';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { ApiKeyGuard, RequireScope } from './api-key.guard';

const pageSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(PUBLIC_API_PAGE_SIZE).default(PUBLIC_API_PAGE_SIZE),
    after: z.string().uuid().optional(),
  })
  .strict();

/** Public API, version 1 (P2A-09). Read-only, authenticated with an API key, and limited to its organisation. */
@Controller('v1')
@UseGuards(ApiKeyGuard)
export class PublicApiController {
  constructor(private readonly db: PrismaService) {}

  /** Who the key belongs to and what it can read. */
  @Get('me')
  me(@Req() req: Request) {
    const key = req.apiKey!;
    return { organisation: key.tenantName, key: key.keyName, scopes: key.scopes };
  }

  @Get('assets')
  @RequireScope('assets:read')
  assets(@Req() req: Request, @Query() query: unknown) {
    const { limit, after } = parse(pageSchema, query);
    const { tenantId } = req.apiKey!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.asset.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        select: {
          id: true,
          number: true,
          name: true,
          status: true,
          make: true,
          model: true,
          serial: true,
          criticality: true,
          locationId: true,
          updatedAt: true,
        },
      });
      const page = rows.slice(0, limit);
      return {
        data: page.map((a) => ({ ...a, updatedAt: a.updatedAt.toISOString() })),
        next: rows.length > limit ? page[page.length - 1]!.id : null,
      };
    });
  }
}
