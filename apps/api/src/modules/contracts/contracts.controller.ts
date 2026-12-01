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
import { withTenant, type Tx } from '@fmstead/db';
import {
  contractDateSchema,
  contractLocationsSchema,
  contractRatesSchema,
  contractSchema,
  contractSlaSchema,
  contractState,
  criticalDates,
  listContractsSchema,
  localDate,
  UK_TIME_ZONE,
  updateContractDateSchema,
  updateContractSchema,
  type ContractStatus,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { nextNumber } from '../../core/config';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { contractInclude, toDetail, toSummary, type ContractRow } from './contract-records';
import {
  assertOrganisationWide,
  missingContract,
  missingDate,
  staleContract,
  withContractWrite,
} from './contract-scope';

const today = () => localDate(new Date(), UK_TIME_ZONE);
const asDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

async function load(tx: Tx, tenantId: string, id: string): Promise<ContractRow> {
  const row = await tx.contract.findFirst({ where: { tenantId, id }, include: contractInclude });
  if (!row) throw missingContract();
  return row;
}

/** The person who looks after the contract has to be an active member of the organisation. */
async function assertOwner(
  tx: Tx,
  tenantId: string,
  ownerId: string | null | undefined,
  /** Who already looks after it: kept as they are even if they have since left, so other edits are not blocked. */
  current?: string | null,
) {
  if (!ownerId || ownerId === current) return;
  const owner = await tx.membership.findFirst({
    where: { tenantId, id: ownerId, status: 'active' },
    select: { id: true },
  });
  if (!owner) throw new UnprocessableEntityException('Choose a person in the organisation to look after the contract.');
}

/** A draft can become active, and an active contract can end. Nothing goes back, and an ended one stays ended. */
const NEXT: Record<ContractStatus, readonly ContractStatus[]> = {
  draft: ['draft', 'active', 'terminated'],
  active: ['active', 'terminated'],
  terminated: ['terminated'],
};

/** Contracts the organisation holds, with the places they cover, their service levels and the dates to watch. */
@Controller('contracts')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contracts')
export class ContractsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('contracts.read')
  list(@Req() req: Request, @Query() query: unknown) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const input = parse(listContractsSchema, query);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.contract.findMany({
        where: {
          tenantId,
          ...(input.kind ? { kind: input.kind } : {}),
          ...(input.q
            ? {
                OR: [
                  { name: { contains: input.q, mode: 'insensitive' } },
                  { number: { contains: input.q, mode: 'insensitive' } },
                  { counterparty: { contains: input.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: contractInclude,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      const day = today();
      const items = rows.map((row) => toSummary(row, day)).filter((row) => !input.state || row.state === input.state);
      return { items };
    });
  }

  /** The dates that need attention across every contract that is running or about to, nearest first. */
  @Get('critical-dates')
  @RequirePermission('contracts.read')
  dates(@Req() req: Request, @Query('days') days?: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    const horizon = Math.min(Math.max(Number.parseInt(days ?? '120', 10) || 120, 1), 730);
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.contract.findMany({
        where: { tenantId, status: 'active' },
        include: contractInclude,
        take: 500,
      });
      const day = today();
      const items = rows.flatMap((row) => {
        const term = {
          status: row.status as ContractStatus,
          startsOn: dayOf(row.startsOn),
          endsOn: row.endsOn ? dayOf(row.endsOn) : null,
          noticeDays: row.noticeDays,
          breakOn: row.breakOn ? dayOf(row.breakOn) : null,
          autoRenews: row.autoRenews,
        };
        if (contractState(term, day) === 'expired') return [];
        return criticalDates(
          term,
          row.dates.map((d) => ({ id: d.id, label: d.label, on: dayOf(d.on), done: d.done })),
          day,
        )
          .filter((date) => date.daysLeft <= horizon)
          .map((date) => ({ ...date, contractId: row.id, contractNumber: row.number, contractName: row.name }));
      });
      items.sort((a, b) => a.on.localeCompare(b.on) || a.contractNumber.localeCompare(b.contractNumber));
      return { items };
    });
  }

  /** The people who can look after a contract: active members whose role can see contracts. */
  @Get('owner-options')
  @RequirePermission('contracts.read')
  owners(@Req() req: Request) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const roles = await tx.role.findMany({
        where: { tenantId, permissions: { has: 'contracts.read' }, scope: 'all' },
        select: { key: true, name: true },
      });
      const rows = await tx.membership.findMany({
        where: { tenantId, status: 'active', role: { in: roles.map(({ key }) => key) }, locationScoped: false },
        select: { id: true, role: true, account: { select: { name: true } } },
        orderBy: [{ account: { name: 'asc' } }, { id: 'asc' }],
        take: 200,
      });
      const names = new Map(roles.map(({ key, name }) => [key, name]));
      return rows.map(({ id, role, account }) => ({ id, name: account.name, role: names.get(role) ?? role }));
    });
  }

  @Get(':id')
  @RequirePermission('contracts.read')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const auth = req.auth!;
    assertOrganisationWide(auth);
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => toDetail(await load(tx, tenantId, id), today()));
  }

  @Post()
  @RequirePermission('contracts.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(contractSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await assertOwner(tx, tenantId, input.ownerId);
      if (input.status === 'terminated') {
        throw new UnprocessableEntityException('A new contract can’t start out terminated.');
      }
      const row = await tx.contract.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'contract'),
          name: input.name,
          kind: input.kind,
          counterparty: input.counterparty,
          reference: input.reference ?? null,
          status: input.status,
          startsOn: asDate(input.startsOn)!,
          endsOn: asDate(input.endsOn),
          autoRenews: input.autoRenews,
          noticeDays: input.noticeDays,
          breakOn: asDate(input.breakOn),
          annualValueMinor: input.annualValueMinor ?? null,
          currency: input.currency,
          scope: input.scope ?? null,
          ownerId: input.ownerId ?? null,
          escalation: input.escalation,
        },
        select: { id: true, number: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.create',
          entityType: 'contract',
          entityId: row.id,
          changes: { number: row.number, kind: input.kind, counterparty: input.counterparty, status: input.status },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, row.id), today());
    });
  }

  @Put(':id')
  @RequirePermission('contracts.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(updateContractSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await load(tx, tenantId, id);
      if (before.version !== input.version) throw staleContract();
      if (before.status === 'terminated') {
        throw new UnprocessableEntityException('A terminated contract can’t be changed.');
      }
      if (!NEXT[before.status as ContractStatus].includes(input.status)) {
        throw new UnprocessableEntityException('An active contract can’t go back to a draft.');
      }
      if (before.status !== 'draft' && input.kind !== before.kind) {
        throw new UnprocessableEntityException('The kind of a contract can’t change once it is active.');
      }
      // Rates are in the schedule's currency, so the contract can't move to another one while it prices from it.
      if (before.sorLibraryId && input.currency !== before.currency) {
        throw new UnprocessableEntityException(
          'The currency can’t change while the contract prices from a schedule of rates. Clear the schedule first.',
        );
      }
      await assertOwner(tx, tenantId, input.ownerId, before.ownerId);
      await tx.contract.update({
        where: { id },
        data: {
          name: input.name,
          kind: input.kind,
          counterparty: input.counterparty,
          reference: input.reference ?? null,
          status: input.status,
          startsOn: asDate(input.startsOn)!,
          endsOn: asDate(input.endsOn),
          autoRenews: input.autoRenews,
          noticeDays: input.noticeDays,
          breakOn: asDate(input.breakOn),
          annualValueMinor: input.annualValueMinor ?? null,
          currency: input.currency,
          scope: input.scope ?? null,
          ownerId: input.ownerId ?? null,
          escalation: input.escalation,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: input.status !== before.status ? `contract.${input.status}` : 'contract.update',
          entityType: 'contract',
          entityId: id,
          changes: {
            before: {
              status: before.status,
              endsOn: before.endsOn ? dayOf(before.endsOn) : null,
              annualValueMinor: before.annualValueMinor,
            },
            after: {
              status: input.status,
              endsOn: input.endsOn ?? null,
              annualValueMinor: input.annualValueMinor ?? null,
            },
          },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  /** Replaces the times the contract promises for each priority. A priority left out falls back to the organisation's. */
  @Put(':id/service-levels')
  @RequirePermission('contracts.manage')
  serviceLevels(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractSlaSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await load(tx, tenantId, id);
      if (before.version !== input.version) throw staleContract();
      this.assertOpen(before);
      await tx.contractSla.deleteMany({ where: { tenantId, contractId: id } });
      if (input.rows.length) {
        await tx.contractSla.createMany({ data: input.rows.map((row) => ({ tenantId, contractId: id, ...row })) });
      }
      await tx.contract.update({ where: { id }, data: { version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        {
          action: 'contract.service_levels',
          entityType: 'contract',
          entityId: id,
          // What the contract promised before and after, so a change to its commitments can be explained later.
          changes: {
            before: before.slas.map(({ id: _id, contractId: _contract, tenantId: _tenant, ...row }) => row),
            after: input.rows,
          },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  /** Chooses the schedule of rates the contract prices jobs from, and the uplift or discount it agreed on it. */
  @Put(':id/rates')
  @RequirePermission('contracts.manage')
  rates(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractRatesSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await load(tx, tenantId, id);
      if (before.version !== input.version) throw staleContract();
      this.assertOpen(before);
      if (input.libraryId) {
        const library = await tx.sorLibrary.findFirst({ where: { tenantId, id: input.libraryId, active: true } });
        if (!library) throw new UnprocessableEntityException('Choose a schedule of rates from the list.');
        if (library.currency !== before.currency) {
          throw new UnprocessableEntityException(
            `That schedule is in ${library.currency} and the contract is in ${before.currency}.`,
          );
        }
      }
      await tx.contract.update({
        where: { id },
        data: { sorLibraryId: input.libraryId, sorAdjustmentBps: input.adjustmentBps, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.rates',
          entityType: 'contract',
          entityId: id,
          changes: {
            before: { libraryId: before.sorLibraryId, adjustmentBps: before.sorAdjustmentBps },
            after: { libraryId: input.libraryId, adjustmentBps: input.adjustmentBps },
          },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  /** Replaces the places the contract covers. Each covers everything inside it. */
  @Put(':id/locations')
  @RequirePermission('contracts.manage')
  locations(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractLocationsSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await load(tx, tenantId, id);
      if (before.version !== input.version) throw staleContract();
      this.assertOpen(before);
      const covered = new Set(before.locations.map(({ location }) => location.id));
      const found = await tx.location.count({ where: { tenantId, id: { in: input.locationIds } } });
      if (found !== input.locationIds.length) throw new UnprocessableEntityException('Choose places that exist.');
      await tx.contractLocation.deleteMany({ where: { tenantId, contractId: id } });
      if (input.locationIds.length) {
        await tx.contractLocation.createMany({
          data: input.locationIds.map((locationId) => ({ tenantId, contractId: id, locationId })),
        });
      }
      await tx.contract.update({ where: { id }, data: { version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        {
          action: 'contract.locations',
          entityType: 'contract',
          entityId: id,
          changes: {
            added: input.locationIds.filter((locationId) => !covered.has(locationId)),
            removed: [...covered].filter((locationId) => !input.locationIds.includes(locationId)),
          },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  @Post(':id/dates')
  @RequirePermission('contracts.manage')
  addDate(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractDateSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen(await load(tx, tenantId, id));
      if ((await tx.contractDate.count({ where: { tenantId, contractId: id } })) >= 50) {
        throw new ConflictException('A contract can have up to 50 dates of its own.');
      }
      const row = await tx.contractDate.create({
        data: { tenantId, contractId: id, label: input.label, on: asDate(input.on)!, note: input.note ?? null },
        select: { id: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contract.date_add',
          entityType: 'contract',
          entityId: id,
          changes: { dateId: row.id, label: input.label, on: input.on },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  @Put(':id/dates/:dateId')
  @RequirePermission('contracts.manage')
  changeDate(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dateId', ParseUUIDPipe) dateId: string,
    @Body() body: unknown,
  ) {
    const input = parse(updateContractDateSchema, body);
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen(await load(tx, tenantId, id));
      const found = await tx.contractDate.updateMany({
        where: { tenantId, contractId: id, id: dateId },
        data: { label: input.label, on: asDate(input.on)!, note: input.note ?? null, done: input.done },
      });
      if (!found.count) throw missingDate();
      await audit(
        tx,
        auth,
        {
          action: 'contract.date_change',
          entityType: 'contract',
          entityId: id,
          changes: { dateId, label: input.label, on: input.on, done: input.done },
        },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  @Delete(':id/dates/:dateId')
  @RequirePermission('contracts.manage')
  removeDate(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dateId', ParseUUIDPipe) dateId: string,
  ) {
    return withContractWrite(this.db, req.auth!, 'contracts.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      this.assertOpen(await load(tx, tenantId, id));
      const removed = await tx.contractDate.deleteMany({ where: { tenantId, contractId: id, id: dateId } });
      if (!removed.count) throw missingDate();
      await audit(
        tx,
        auth,
        { action: 'contract.date_remove', entityType: 'contract', entityId: id, changes: { dateId } },
        req.ip,
      );
      return toDetail(await load(tx, tenantId, id), today());
    });
  }

  private assertOpen(row: ContractRow) {
    if (row.status === 'terminated') throw new UnprocessableEntityException('A terminated contract can’t be changed.');
  }
}
