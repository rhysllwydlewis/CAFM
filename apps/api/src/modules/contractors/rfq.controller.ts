import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant } from '@fmstead/db';
import {
  awardRfqSchema,
  listRfqsSchema,
  rfqSchema,
  rfqVersionSchema,
  type RfqDetail,
  type RfqSummary,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { nextNumber } from '../../core/config';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { withContractorWrite } from './contractor-scope';
import { detailFor, loadRfq, rfqInclude, staleRfq, summariesFor } from './rfq-records';

/** Requests for quotes: ask several contractor companies to price a piece of work, compare, and award. */
@Controller('rfqs')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class RfqController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('contractors.read')
  list(@Req() req: Request, @Query() query: unknown): Promise<RfqSummary[]> {
    const input = parse(listRfqsSchema, query);
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const rows = await tx.rfq.findMany({
        where: { tenantId, ...(input.status ? { status: input.status } : {}) },
        include: rfqInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 200,
      });
      return summariesFor(tx, req.auth!, rows);
    });
  }

  @Get(':id')
  @RequirePermission('contractors.read')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<RfqDetail> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => detailFor(tx, req.auth!, await loadRfq(tx, tenantId, id)));
  }

  /** Starts a request as a draft and lists the companies to ask. Only approved companies can be asked. */
  @Post()
  @RequirePermission('rfq.manage')
  create(@Req() req: Request, @Body() body: unknown): Promise<RfqDetail> {
    const input = parse(rfqSchema, body);
    return withContractorWrite(this.db, req.auth!, 'rfq.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const companies = await tx.contractor.findMany({
        where: { tenantId, id: { in: input.contractorIds } },
        select: { id: true, status: true, currency: true },
      });
      if (companies.length !== input.contractorIds.length) {
        throw new UnprocessableEntityException('One of the companies isn’t in the directory.');
      }
      if (companies.some((company) => company.status !== 'approved')) {
        throw new UnprocessableEntityException('Only approved contractors can be asked to quote.');
      }
      if (input.workOrderId) {
        const job = await tx.workOrder.findFirst({ where: { tenantId, id: input.workOrderId }, select: { id: true } });
        if (!job) throw new UnprocessableEntityException('That work order isn’t in this organisation.');
      }
      if (input.closesAt && new Date(input.closesAt) <= new Date()) {
        throw new UnprocessableEntityException('The closing time must be in the future.');
      }
      const row = await tx.rfq.create({
        data: {
          tenantId,
          number: await nextNumber(tx, tenantId, 'rfq'),
          title: input.title,
          scope: input.scope,
          workOrderId: input.workOrderId,
          closesAt: input.closesAt ? new Date(input.closesAt) : null,
          createdById: auth.membership!.id,
        },
        select: { id: true, number: true },
      });
      await tx.rfqInvitation.createMany({
        data: input.contractorIds.map((contractorId) => ({ tenantId, rfqId: row.id, contractorId })),
      });
      await audit(
        tx,
        auth,
        {
          action: 'rfq.create',
          entityType: 'rfq',
          entityId: row.id,
          changes: { number: row.number, title: input.title, contractorIds: input.contractorIds },
        },
        req.ip,
      );
      return detailFor(tx, auth, await loadRfq(tx, tenantId, row.id));
    });
  }

  /** Sends the request: the companies can now quote. */
  @Post(':id/open')
  @RequirePermission('rfq.manage')
  open(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<RfqDetail> {
    const { version } = parse(rfqVersionSchema, body);
    return withContractorWrite(this.db, req.auth!, 'rfq.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadRfq(tx, tenantId, id);
      if (before.version !== version) throw staleRfq();
      if (before.status !== 'draft') throw new UnprocessableEntityException('Only a draft can be sent.');
      if (before.closesAt && before.closesAt <= new Date()) {
        throw new UnprocessableEntityException('The closing time has passed. It can’t be sent.');
      }
      // A company that was approved when the draft was made may have been suspended since.
      const unfit = await tx.contractor.count({
        where: {
          tenantId,
          id: { in: before.invitations.map((entry) => entry.contractorId) },
          status: { not: 'approved' },
        },
      });
      if (unfit) throw new UnprocessableEntityException('A company asked to quote is no longer approved.');
      await tx.rfq.update({ where: { id }, data: { status: 'open', version: { increment: 1 } } });
      await audit(tx, auth, { action: 'rfq.open', entityType: 'rfq', entityId: id }, req.ip);
      return detailFor(tx, auth, await loadRfq(tx, tenantId, id));
    });
  }

  @Post(':id/cancel')
  @RequirePermission('rfq.manage')
  cancel(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<RfqDetail> {
    const { version } = parse(rfqVersionSchema, body);
    return withContractorWrite(this.db, req.auth!, 'rfq.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadRfq(tx, tenantId, id);
      if (before.version !== version) throw staleRfq();
      if (before.status !== 'draft' && before.status !== 'open') {
        throw new UnprocessableEntityException('Only a draft or an open request can be cancelled.');
      }
      await tx.rfq.update({ where: { id }, data: { status: 'cancelled', version: { increment: 1 } } });
      await audit(tx, auth, { action: 'rfq.cancel', entityType: 'rfq', entityId: id }, req.ip);
      return detailFor(tx, auth, await loadRfq(tx, tenantId, id));
    });
  }

  /** Awards the work to one quote. The other quotes are marked not awarded, and the request closes. */
  @Post(':id/award')
  @RequirePermission('rfq.manage')
  award(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<RfqDetail> {
    const input = parse(awardRfqSchema, body);
    return withContractorWrite(this.db, req.auth!, 'rfq.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadRfq(tx, tenantId, id);
      if (before.version !== input.version) throw staleRfq();
      if (before.status !== 'open') throw new UnprocessableEntityException('Only an open request can be awarded.');
      const chosen = before.quotes.find((quote) => quote.id === input.quoteId);
      if (!chosen) throw new UnprocessableEntityException('That quote isn’t on this request.');
      const company = await tx.contractor.findFirst({
        where: { tenantId, id: chosen.contractorId },
        select: { status: true },
      });
      if (company?.status !== 'approved') {
        throw new UnprocessableEntityException(
          'That company is no longer approved, so the work can’t be awarded to it.',
        );
      }
      await tx.rfqQuote.updateMany({ where: { tenantId, rfqId: id }, data: { status: 'not_awarded' } });
      await tx.rfqQuote.update({ where: { id: chosen.id }, data: { status: 'awarded' } });
      await tx.rfq.update({
        where: { id },
        data: {
          status: 'awarded',
          awardedQuoteId: chosen.id,
          awardedById: auth.membership!.id,
          awardedAt: new Date(),
          awardNote: input.note,
          version: { increment: 1 },
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'rfq.award',
          entityType: 'rfq',
          entityId: id,
          changes: { quoteId: chosen.id, contractorId: chosen.contractorId, totalMinor: chosen.totalMinor },
        },
        req.ip,
      );
      return detailFor(tx, auth, await loadRfq(tx, tenantId, id));
    });
  }
}
