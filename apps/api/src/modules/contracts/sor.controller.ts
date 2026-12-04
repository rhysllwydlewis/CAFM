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
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Prisma, type Tx } from '@fmstead/db';
import {
  adjustedRateMinor,
  currencyDigits,
  SOR_MAX_ITEMS_PER_LIBRARY,
  sorImportSchema,
  sorItemSchema,
  sorLibrarySchema,
  sorListSchema,
  updateSorItemSchema,
  updateSorLibrarySchema,
  type SorCostKind,
  type SorImportReport,
  type SorItemView,
  type SorLibraryView,
  type SorSource,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import {
  assertAccess,
  PermissionGuard,
  RequireFeature,
  RequirePermission,
  SessionGuard,
  TenantGuard,
} from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { getWorkOrder } from '../work-orders/work-order-records';
import { assertOrganisationWide, withContractWrite } from './contract-scope';
import { parseSorCsv } from './sor-import';

const missingLibrary = () =>
  new NotFoundException({ code: 'sor_library_not_found', message: 'Schedule of rates not found.' });
const missingItem = () => new NotFoundException({ code: 'sor_item_not_found', message: 'Rate not found.' });

type ItemRow = Prisma.SorItemGetPayload<{ include: { library: { select: { name: true; currency: true } } } }>;

function toItem(row: ItemRow, adjustmentBps?: number): SorItemView {
  return {
    id: row.id,
    libraryId: row.libraryId,
    libraryName: row.library.name,
    code: row.code,
    description: row.description,
    unit: row.unit,
    rateMinor: row.rateMinor,
    currency: row.library.currency,
    trade: row.trade,
    category: row.category,
    costKind: row.costKind as SorCostKind,
    active: row.active,
    ...(adjustmentBps === undefined ? {} : { contractRateMinor: adjustedRateMinor(row.rateMinor, adjustmentBps) }),
  };
}

const withLibrary = { library: { select: { name: true, currency: true } } } as const;

async function loadLibrary(tx: Tx, tenantId: string, id: string) {
  const row = await tx.sorLibrary.findFirst({ where: { tenantId, id } });
  if (!row) throw missingLibrary();
  return row;
}

/** Schedules of rates: libraries of priced work that contracts and jobs are priced from. */
@Controller('sor')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contracts')
export class SorController {
  constructor(private readonly db: PrismaService) {}

  @Get('libraries')
  @RequirePermission('contracts.read')
  libraries(@Req() req: Request, @Query('retired') retired?: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx): Promise<SorLibraryView[]> => {
      const rows = await tx.sorLibrary.findMany({
        where: { tenantId, ...(retired === '1' ? {} : { active: true }) },
        include: { _count: { select: { items: true, contracts: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 200,
      });
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        source: row.source as SorSource,
        edition: row.edition,
        currency: row.currency,
        description: row.description,
        active: row.active,
        version: row.version,
        itemCount: row._count.items,
        contractCount: row._count.contracts,
      }));
    });
  }

  @Post('libraries')
  @RequirePermission('contracts.manage')
  addLibrary(@Req() req: Request, @Body() body: unknown) {
    const input = parse(sorLibrarySchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      if (
        await tx.sorLibrary.findFirst({
          where: { tenantId, name: { equals: input.name, mode: 'insensitive' } },
          select: { id: true },
        })
      ) {
        throw new ConflictException('A schedule of rates with that name already exists.');
      }
      const row = await tx.sorLibrary.create({
        data: {
          tenantId,
          name: input.name,
          source: input.source,
          edition: input.edition ?? null,
          currency: input.currency,
          description: input.description ?? null,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'sor.library_add',
          entityType: 'sor_library',
          entityId: row.id,
          changes: { name: input.name, source: input.source },
        },
        req.ip,
      );
      return { id: row.id, version: row.version };
    });
  }

  @Put('libraries/:id')
  @RequirePermission('contracts.manage')
  changeLibrary(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateSorLibrarySchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadLibrary(tx, tenantId, id);
      if (before.version !== input.version) {
        throw new ConflictException({
          code: 'stale_sor',
          message: 'This schedule has changed. Refresh it and try again.',
        });
      }
      // Rates are in the schedule's currency, which can't change once there are any, or while a contract
      // prices from it (a contract and its schedule share one currency).
      if (input.currency !== before.currency) {
        if ((await tx.sorItem.count({ where: { tenantId, libraryId: id } })) > 0) {
          throw new UnprocessableEntityException('The currency can’t change once the schedule has rates.');
        }
        if ((await tx.contract.count({ where: { tenantId, sorLibraryId: id, status: { not: 'terminated' } } })) > 0) {
          throw new UnprocessableEntityException(
            'The currency can’t change while a contract prices from this schedule.',
          );
        }
      }
      if (
        await tx.sorLibrary.findFirst({
          where: { tenantId, name: { equals: input.name, mode: 'insensitive' }, NOT: { id } },
        })
      ) {
        throw new ConflictException('A schedule of rates with that name already exists.');
      }
      if (
        !input.active &&
        (await tx.contract.count({ where: { tenantId, sorLibraryId: id, status: { not: 'terminated' } } })) > 0
      ) {
        throw new UnprocessableEntityException(
          'A contract still prices from this schedule. Choose another for it first.',
        );
      }
      const row = await tx.sorLibrary.update({
        where: { id },
        data: {
          name: input.name,
          source: input.source,
          edition: input.edition ?? null,
          currency: input.currency,
          description: input.description ?? null,
          active: input.active,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'sor.library_change',
          entityType: 'sor_library',
          entityId: id,
          changes: {
            before: { name: before.name, active: before.active },
            after: { name: input.name, active: input.active },
          },
        },
        req.ip,
      );
      return { id: row.id, version: row.version };
    });
  }

  @Get('libraries/:id/items')
  @RequirePermission('contracts.read')
  items(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const input = parse(sorListSchema, query);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const library = await loadLibrary(tx, tenantId, id);
      const itemCount = await tx.sorItem.count({ where: { tenantId, libraryId: id } });
      // Rates are listed by code, then by id for the same code, and a page carries on after the last one shown.
      const cursor = input.after
        ? await tx.sorItem.findFirst({
            where: { tenantId, libraryId: id, id: input.after },
            select: { id: true, code: true },
          })
        : null;
      const rows = await tx.sorItem.findMany({
        where: {
          tenantId,
          libraryId: id,
          ...(input.retired ? {} : { active: true }),
          AND: [
            ...(input.q
              ? [
                  {
                    OR: [
                      { code: { contains: input.q, mode: 'insensitive' as const } },
                      { description: { contains: input.q, mode: 'insensitive' as const } },
                    ],
                  },
                ]
              : []),
            ...(cursor ? [{ OR: [{ code: { gt: cursor.code } }, { code: cursor.code, id: { gt: cursor.id } }] }] : []),
          ],
        },
        include: withLibrary,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        take: input.limit + 1,
      });
      const page = rows.slice(0, input.limit);
      return {
        library: {
          id: library.id,
          name: library.name,
          source: library.source as SorSource,
          edition: library.edition,
          currency: library.currency,
          description: library.description,
          version: library.version,
          active: library.active,
          itemCount,
        },
        items: page.map((row) => toItem(row)),
        nextCursor: rows.length > input.limit ? page.at(-1)!.id : null,
      };
    });
  }

  @Post('libraries/:id/items')
  @RequirePermission('contracts.manage')
  addItem(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(sorItemSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadLibrary(tx, tenantId, id);
      if ((await tx.sorItem.count({ where: { tenantId, libraryId: id } })) >= SOR_MAX_ITEMS_PER_LIBRARY) {
        throw new UnprocessableEntityException(`A schedule can have up to ${SOR_MAX_ITEMS_PER_LIBRARY} rates.`);
      }
      if (
        await tx.sorItem.findFirst({
          where: { tenantId, libraryId: id, code: { equals: input.code, mode: 'insensitive' } },
          select: { id: true },
        })
      ) {
        throw new ConflictException('That code is already in this schedule.');
      }
      const row = await tx.sorItem.create({
        data: {
          tenantId,
          libraryId: id,
          code: input.code,
          description: input.description,
          unit: input.unit,
          rateMinor: input.rateMinor,
          trade: input.trade ?? null,
          category: input.category ?? null,
          costKind: input.costKind,
        },
        include: withLibrary,
      });
      await audit(
        tx,
        auth,
        {
          action: 'sor.item_add',
          entityType: 'sor_library',
          entityId: id,
          changes: { itemId: row.id, code: input.code, rateMinor: input.rateMinor },
        },
        req.ip,
      );
      return toItem(row);
    });
  }

  @Put('libraries/:id/items/:itemId')
  @RequirePermission('contracts.manage')
  changeItem(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
  ) {
    const input = parse(updateSorItemSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await tx.sorItem.findFirst({ where: { tenantId, libraryId: id, id: itemId } });
      if (!before) throw missingItem();
      // Codes are matched without regard to case, so A101 and a101 can't both be in one schedule.
      if (
        await tx.sorItem.findFirst({
          where: { tenantId, libraryId: id, id: { not: itemId }, code: { equals: input.code, mode: 'insensitive' } },
        })
      ) {
        throw new ConflictException('That code is already in this schedule.');
      }
      const row = await tx.sorItem.update({
        where: { id: itemId },
        data: {
          code: input.code,
          description: input.description,
          unit: input.unit,
          rateMinor: input.rateMinor,
          trade: input.trade ?? null,
          category: input.category ?? null,
          costKind: input.costKind,
          active: input.active,
        },
        include: withLibrary,
      });
      // Jobs already priced from it keep the rate they were given: the cost holds its own copy.
      await audit(
        tx,
        auth,
        {
          action: 'sor.item_change',
          entityType: 'sor_library',
          entityId: id,
          changes: {
            itemId,
            code: input.code,
            before: { rateMinor: before.rateMinor, active: before.active },
            after: { rateMinor: input.rateMinor, active: input.active },
          },
        },
        req.ip,
      );
      return toItem(row);
    });
  }

  /**
   * Adds the rates in a CSV file to a schedule, and updates the ones whose code is already there. Every problem is
   * reported with its line and nothing is saved while there is one. With `dryRun` it only says what would change.
   */
  @Post('libraries/:id/import')
  @RequirePermission('contracts.manage')
  import(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(sorImportSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth): Promise<SorImportReport> => {
      const { tenantId } = auth.membership!;
      const library = await loadLibrary(tx, tenantId, id);
      const { items, errors } = parseSorCsv(input.csv, currencyDigits(library.currency));
      const report: SorImportReport = { created: 0, updated: 0, unchanged: 0, errors, dryRun: input.dryRun };
      if (errors.length) {
        if (input.dryRun) return report;
        throw new UnprocessableEntityException({
          code: 'sor_import_errors',
          message: 'The file has problems. Nothing was imported.',
          report,
        });
      }
      const existing = await tx.sorItem.findMany({ where: { tenantId, libraryId: id } });
      const byCode = new Map(existing.map((row) => [row.code.toLowerCase(), row]));
      const toCreate = items.filter((item) => !byCode.has(item.code.toLowerCase()));
      if (existing.length + toCreate.length > SOR_MAX_ITEMS_PER_LIBRARY) {
        throw new UnprocessableEntityException(`A schedule can have up to ${SOR_MAX_ITEMS_PER_LIBRARY} rates.`);
      }
      const toUpdate: { row: (typeof existing)[number]; item: (typeof items)[number] }[] = [];
      for (const item of items) {
        const row = byCode.get(item.code.toLowerCase());
        if (!row) continue;
        const same =
          row.description === item.description &&
          row.unit === item.unit &&
          row.rateMinor === item.rateMinor &&
          row.trade === item.trade &&
          row.category === item.category &&
          row.costKind === item.costKind &&
          row.active;
        if (same) report.unchanged++;
        else toUpdate.push({ row, item });
      }
      report.created = toCreate.length;
      report.updated = toUpdate.length;
      if (input.dryRun) return report;
      if (toCreate.length) {
        await tx.sorItem.createMany({
          data: toCreate.map((item) => ({
            tenantId,
            libraryId: id,
            code: item.code,
            description: item.description,
            unit: item.unit,
            rateMinor: item.rateMinor,
            trade: item.trade,
            category: item.category,
            costKind: item.costKind,
          })),
        });
      }
      // Updated a thousand at a time in one statement each, so a file that changes every rate still finishes
      // well inside the transaction's time.
      for (let from = 0; from < toUpdate.length; from += 1000) {
        const chunk = toUpdate.slice(from, from + 1000);
        await tx.$executeRaw`
          UPDATE "sor_item" AS s SET
            "description" = v."description",
            "unit" = v."unit",
            "rate_minor" = v."rate_minor",
            "trade" = v."trade",
            "category" = v."category",
            "cost_kind" = v."cost_kind",
            "active" = true,
            "updated_at" = CURRENT_TIMESTAMP
          FROM unnest(
            ${chunk.map(({ row }) => row.id)}::uuid[],
            ${chunk.map(({ item }) => item.description)}::text[],
            ${chunk.map(({ item }) => item.unit)}::text[],
            ${chunk.map(({ item }) => item.rateMinor)}::int[],
            ${chunk.map(({ item }) => item.trade)}::text[],
            ${chunk.map(({ item }) => item.category)}::text[],
            ${chunk.map(({ item }) => item.costKind)}::text[]
          ) AS v("id", "description", "unit", "rate_minor", "trade", "category", "cost_kind")
          WHERE s."id" = v."id" AND s."tenant_id" = ${tenantId}::uuid`;
      }
      await audit(
        tx,
        auth,
        {
          action: 'sor.import',
          entityType: 'sor_library',
          entityId: id,
          changes: { created: report.created, updated: report.updated, unchanged: report.unchanged },
        },
        req.ip,
      );
      return report;
    });
  }

  /**
   * Finds rates to price a job from, by code or words in the description. Given a job, it looks in the schedule the
   * job's contract prices from and shows the contract's rate (with its uplift or discount) beside the schedule's.
   */
  @Get('items')
  @RequirePermission('costs.read')
  search(@Req() req: Request, @Query() query: unknown, @Query('jobId') jobId?: string) {
    const auth = req.auth!;
    const input = parse(sorListSchema, query);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      assertAccess(auth.access, 'contracts', 'costs.read');
      let libraryId = input.libraryId;
      let adjustmentBps: number | undefined;
      let contractLibrary: string | null = null;
      if (jobId) {
        if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new UnprocessableEntityException('Choose a job.');
        const job = await getWorkOrder(tx, auth, jobId);
        const contract = job.contractId
          ? await tx.contract.findFirst({
              where: { tenantId, id: job.contractId },
              select: { sorLibraryId: true, sorAdjustmentBps: true },
            })
          : null;
        if (contract?.sorLibraryId) {
          contractLibrary = contract.sorLibraryId;
          adjustmentBps = contract.sorAdjustmentBps;
          libraryId ??= contractLibrary;
        }
      }
      const rows = await tx.sorItem.findMany({
        where: {
          tenantId,
          active: true,
          library: { active: true },
          ...(libraryId ? { libraryId } : {}),
          ...(input.q
            ? {
                OR: [
                  { code: { contains: input.q, mode: 'insensitive' } },
                  { description: { contains: input.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: withLibrary,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        take: Math.min(input.limit, 50),
      });
      return {
        items: rows.map((row) => toItem(row, row.libraryId === contractLibrary ? adjustmentBps : undefined)),
        contractLibraryId: contractLibrary,
      };
    });
  }
}
