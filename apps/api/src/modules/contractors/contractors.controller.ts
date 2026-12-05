import {
  Body,
  ConflictException,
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
import { announceContractorChanges, evaluateContractors, withTenant, type Tx } from '@fmstead/db';
import {
  bankingSchema,
  contractorSchema,
  contractorChangeSchema,
  contractorUsersSchema,
  documentProblemText,
  documentProblems,
  localDate,
  listContractorsSchema,
  UK_TIME_ZONE,
  updateContractorSchema,
  type BankingView,
  type ContractorStatus,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { nextNumber } from '../../core/config';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { decryptSecret, encryptSecret } from '../../core/totp';
import { parse } from '../../core/validation';
import {
  contractorInclude,
  loadContractor,
  openJobCounts,
  toDetail,
  toSummary,
  visibleJobs,
} from './contractor-records';
import { ranking, scorecards } from './contractor-scorecard';
import { staleContractor, withContractorWrite } from './contractor-scope';

const today = () => localDate(new Date(), UK_TIME_ZONE);
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
/** Makes a typed word safe to put inside a LIKE pattern, where % and _ would otherwise mean something. */
const likeEscape = (value: string) => value.replace(/[\\%_]/g, (char) => '\\' + char);

/** Contractor companies: the directory, their approval and suspension, their people and where to pay them. */
@Controller('contractors')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class ContractorsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('contractors.read')
  list(@Req() req: Request, @Query() query: unknown) {
    const input = parse(listContractorsSchema, query);
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      // Words in a trade match anywhere in it, ignoring case: "elec" finds "Electrical".
      const byTrade = input.q
        ? await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "contractor"
            WHERE tenant_id = ${tenantId}::uuid
              AND EXISTS (SELECT 1 FROM unnest(trades) AS trade WHERE trade ILIKE ${'%' + likeEscape(input.q) + '%'})`
        : [];
      const rows = await tx.contractor.findMany({
        where: {
          tenantId,
          ...(input.status ? { status: input.status } : {}),
          ...(input.preferred ? { preferred: true } : {}),
          ...(input.trade ? { trades: { has: input.trade } } : {}),
          ...(input.area ? { coverage: { has: input.area } } : {}),
          ...(input.q
            ? {
                OR: [
                  { name: { contains: input.q, mode: 'insensitive' } },
                  { number: { contains: input.q, mode: 'insensitive' } },
                  { id: { in: byTrade.map(({ id }) => id) } },
                ],
              }
            : {}),
        },
        include: contractorInclude,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      const open = await openJobCounts(
        tx,
        req.auth!,
        rows.map((row) => row.id),
      );
      // The trades and areas in use, so the directory can offer them as filters.
      const all = await tx.contractor.findMany({
        where: { tenantId },
        select: { trades: true, coverage: true, status: true },
      });
      const counts = { onboarding: 0, approved: 0, suspended: 0, inactive: 0 };
      for (const row of all) counts[row.status as ContractorStatus] += 1;
      return {
        items: rows.map((row) => toSummary(row, open.get(row.id) ?? 0, today())),
        trades: [...new Set(all.flatMap((row) => row.trades))].sort((a, b) => a.localeCompare(b)),
        areas: [...new Set(all.flatMap((row) => row.coverage))].sort((a, b) => a.localeCompare(b)),
        counts,
      };
    });
  }

  /** Every company's scorecard for the last twelve months, best first: the ranking used to pick who to send work to. */
  @Get('scorecards')
  @RequirePermission('contractors.read')
  async ranking(@Req() req: Request, @Query('status') status?: string) {
    const { tenantId } = req.auth!.membership!;
    const known: readonly string[] = ['onboarding', 'approved', 'suspended', 'inactive'];
    if (status !== undefined && !known.includes(status))
      throw new UnprocessableEntityException({ code: 'invalid_status', message: 'Unknown status.' });
    const items = await withTenant(this.db, tenantId, (tx) => ranking(tx, tenantId, visibleJobs(req.auth!), status));
    return { items };
  }

  /** People who could be given to a contractor: active members with the contractor role not yet with a company. */
  @Get('user-options')
  @RequirePermission('contractors.manage')
  userOptions(@Req() req: Request) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.membership.findMany({
        where: { tenantId, status: 'active', role: 'contractor', contractorUser: null },
        select: { id: true, account: { select: { name: true, email: true } } },
        orderBy: [{ account: { name: 'asc' } }, { id: 'asc' }],
        take: 200,
      });
      return rows.map(({ id, account }) => ({ membershipId: id, name: account.name, email: account.email }));
    });
  }

  @Get(':id')
  @RequirePermission('contractors.read')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) =>
      toDetail(tx, await loadContractor(tx, tenantId, id), today(), req.auth!),
    );
  }

  @Get(':id/scorecard')
  @RequirePermission('contractors.read')
  scorecard(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      await loadContractor(tx, tenantId, id);
      return (await scorecards(tx, tenantId, [id], visibleJobs(req.auth!))).get(id)!;
    });
  }

  @Post()
  @RequirePermission('contractors.manage')
  create(@Req() req: Request, @Body() body: unknown) {
    const input = parse(contractorSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await this.assertNameFree(tx, tenantId, input.name);
      const row = await tx.contractor.create({
        data: { tenantId, number: await nextNumber(tx, tenantId, 'contractor'), ...input },
        select: { id: true, number: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.create',
          entityType: 'contractor',
          entityId: row.id,
          changes: { number: row.number, name: input.name },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, row.id), today(), auth);
    });
  }

  @Put(':id')
  @RequirePermission('contractors.manage')
  update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, ...input } = parse(updateContractorSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadContractor(tx, tenantId, id);
      if (before.version !== version) throw staleContractor();
      await this.assertNameFree(tx, tenantId, input.name, id);
      // The cover on an insurance is in minor units of the contractor's currency, so it can't be reread in another.
      if (
        input.currency !== before.currency &&
        (await tx.contractorDocument.count({ where: { tenantId, contractorId: id, coverMinor: { not: null } } })) > 0
      ) {
        throw new UnprocessableEntityException(
          'The currency can’t change while an insurance has its cover recorded. Remove the cover first.',
        );
      }
      await tx.contractor.update({ where: { id }, data: { ...input, version: { increment: 1 } } });
      // A change to the documents it must hold can suspend it, or bring it back.
      await announceContractorChanges(tx, tenantId, await evaluateContractors(tx, tenantId, today(), id));
      await audit(
        tx,
        auth,
        {
          action: 'contractor.update',
          entityType: 'contractor',
          entityId: id,
          changes: {
            before: {
              name: before.name,
              preferred: before.preferred,
              trades: before.trades,
              requiredDocuments: before.requiredDocuments,
            },
            after: {
              name: input.name,
              preferred: input.preferred,
              trades: input.trades,
              requiredDocuments: input.requiredDocuments,
            },
          },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  /** Approves a contractor so they can be given jobs. */
  @Post(':id/approve')
  @RequirePermission('contractors.manage')
  approve(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.move(
      req,
      id,
      body,
      'contractor.approve',
      ['onboarding', 'inactive'],
      async () => ({
        status: 'approved',
        approvedAt: new Date(),
        suspendedReason: null,
        suspendedAt: null,
      }),
      true,
    );
  }

  /** Stops new jobs going to a contractor. Their open jobs carry on. */
  @Post(':id/suspend')
  @RequirePermission('contractors.manage')
  suspend(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.move(req, id, body, 'contractor.suspend', ['approved'], async () => ({
      status: 'suspended',
      suspendedReason: 'manual',
      suspendedAt: new Date(),
    }));
  }

  /** Lets a suspended contractor be given jobs again. */
  @Post(':id/reinstate')
  @RequirePermission('contractors.manage')
  reinstate(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.move(
      req,
      id,
      body,
      'contractor.reinstate',
      ['suspended'],
      async () => ({ status: 'approved', suspendedReason: null, suspendedAt: null }),
      true,
    );
  }

  /** Retires a contractor who is no longer used. They stay on record, with their jobs. */
  @Post(':id/deactivate')
  @RequirePermission('contractors.manage')
  deactivate(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.move(req, id, body, 'contractor.deactivate', ['onboarding', 'approved', 'suspended'], async () => ({
      status: 'inactive',
      suspendedReason: null,
      suspendedAt: null,
    }));
  }

  @Get(':id/banking')
  @RequirePermission('contractors.banking')
  banking(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx): Promise<BankingView | null> => {
      await loadContractor(tx, tenantId, id);
      const row = await tx.contractorBanking.findFirst({ where: { tenantId, contractorId: id } });
      if (!row) return null;
      let details: Omit<BankingView, 'updatedAt'>;
      try {
        details = JSON.parse(decryptSecret(row.detailsCipher)) as Omit<BankingView, 'updatedAt'>;
      } catch {
        // The key changed since they were saved: they can't be read, and have to be entered again.
        throw new UnprocessableEntityException(
          'The saved bank details can’t be read any more. Enter them again to replace them.',
        );
      }
      // Seeing the details is itself recorded, so it can be explained later.
      await audit(
        tx,
        req.auth!,
        { action: 'contractor.banking_view', entityType: 'contractor', entityId: id, changes: {} },
        req.ip,
      );
      return { ...details, updatedAt: row.updatedAt.toISOString() };
    });
  }

  @Put(':id/banking')
  @RequirePermission('contractors.banking')
  setBanking(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(bankingSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.banking', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadContractor(tx, tenantId, id);
      const detailsCipher = encryptSecret(JSON.stringify(input));
      const data = { detailsCipher, accountLast4: input.accountNumber.slice(-4), updatedById: auth.membership!.id };
      await tx.contractorBanking.upsert({
        where: { tenantId_contractorId: { tenantId, contractorId: id } },
        create: { tenantId, contractorId: id, ...data },
        update: data,
      });
      // The details themselves never go in the audit log.
      await audit(
        tx,
        auth,
        {
          action: 'contractor.banking_change',
          entityType: 'contractor',
          entityId: id,
          changes: { accountLast4: data.accountLast4 },
        },
        req.ip,
      );
      return { ok: true };
    });
  }

  /** Replaces the people who work for the contractor. */
  @Put(':id/users')
  @RequirePermission('contractors.manage')
  setUsers(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractorUsersSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadContractor(tx, tenantId, id);
      if (before.status === 'inactive') {
        throw new UnprocessableEntityException('An inactive contractor can’t be given people.');
      }
      const current = await tx.contractorUser.findMany({ where: { tenantId, contractorId: id } });
      const have = new Set(current.map((link) => link.membershipId));
      // People already with the contractor stay as they are, even if they have since been deactivated or changed
      // role. Only a person being added has to be an active member with the contractor role, and free.
      const added = input.membershipIds.filter((membershipId) => !have.has(membershipId));
      const members = await tx.membership.findMany({
        where: { tenantId, id: { in: added }, status: 'active', role: 'contractor' },
        select: { id: true, contractorUser: { select: { contractorId: true } } },
      });
      if (members.length !== added.length) {
        throw new UnprocessableEntityException('Choose people in the organisation who have the contractor role.');
      }
      if (members.some(({ contractorUser }) => contractorUser && contractorUser.contractorId !== id)) {
        throw new ConflictException('One of those people already works for another contractor.');
      }
      const keep = new Set(input.membershipIds);
      const removed = current.filter((link) => !keep.has(link.membershipId));
      if (removed.length) {
        await tx.contractorUser.deleteMany({ where: { tenantId, id: { in: removed.map((link) => link.id) } } });
      }
      if (added.length) {
        await tx.contractorUser.createMany({
          data: added.map((membershipId) => ({ tenantId, contractorId: id, membershipId })),
        });
      }
      await audit(
        tx,
        auth,
        {
          action: 'contractor.users',
          entityType: 'contractor',
          entityId: id,
          changes: { added, removed: removed.map((link) => link.membershipId) },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  private async assertNameFree(tx: Tx, tenantId: string, name: string, except?: string) {
    const clash = await tx.contractor.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' }, ...(except ? { NOT: { id: except } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException('A contractor with that name already exists.');
  }

  /** A change of status: checks where the contractor is now, makes the change and says why. */
  private move(
    req: Request,
    id: string,
    body: unknown,
    action: string,
    from: readonly ContractorStatus[],
    change: () => Promise<Record<string, unknown>>,
    needsDocuments = false,
  ) {
    const input = parse(contractorChangeSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadContractor(tx, tenantId, id);
      if (before.version !== input.version) throw staleContractor();
      if (!from.includes(before.status as ContractorStatus)) {
        throw new UnprocessableEntityException(`That can’t be done to a contractor who is ${before.status}.`);
      }
      if (needsDocuments) {
        const problems = documentProblems(
          before.requiredDocuments,
          before.documents.map(({ typeKey, expiresOn }) => ({
            typeKey,
            expiresOn: expiresOn ? dayOf(expiresOn) : null,
          })),
          today(),
        );
        if (problems.length) throw new UnprocessableEntityException(documentProblemText(problems));
      }
      const data = await change();
      await tx.contractor.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        {
          action,
          entityType: 'contractor',
          entityId: id,
          changes: { from: before.status, to: String(data.status), note: input.note },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }
}
