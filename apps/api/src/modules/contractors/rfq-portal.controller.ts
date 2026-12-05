import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Tx } from '@fmstead/db';
import {
  declineRfqSchema,
  lineTotalMinor,
  quoteSchema,
  quoteTotalMinor,
  RFQ_MAX_TOTAL_MINOR,
  type PortalRfq,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import type { AuthContext } from '../../core/session';
import { parse } from '../../core/validation';
import { withContractorWrite } from './contractor-scope';
import { acceptingQuotes, loadRfq, missingRfq, rfqInclude, toPortal } from './rfq-records';

/** The company the signed-in contractor works for. Anyone who isn't tied to a company is refused. */
async function myCompanyId(tx: Tx, auth: AuthContext): Promise<string> {
  const { tenantId, id } = auth.membership!;
  const link = await tx.contractorUser.findFirst({
    where: { tenantId, membershipId: id },
    select: { contractorId: true },
  });
  if (!link) {
    throw new ForbiddenException({
      code: 'not_a_contractor',
      message: 'Your account isn’t linked to a contractor company.',
    });
  }
  return link.contractorId;
}

/** A request the company was asked to quote for. One it wasn't asked about doesn't exist for it. */
async function myRfq(tx: Tx, tenantId: string, contractorId: string, id: string) {
  const row = await loadRfq(tx, tenantId, id);
  const asked = row.invitations.some((entry) => entry.contractorId === contractorId);
  if (!asked || row.status === 'draft') throw missingRfq();
  return row;
}

/** The contractor portal's requests for quotes: see what the company was asked, send a quote or say no. */
@Controller('contractor-portal/rfqs')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class RfqPortalController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('quotes.submit')
  list(@Req() req: Request): Promise<PortalRfq[]> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const contractorId = await myCompanyId(tx, req.auth!);
      const rows = await tx.rfq.findMany({
        where: { tenantId, status: { not: 'draft' }, invitations: { some: { contractorId } } },
        include: rfqInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100,
      });
      return rows.map((row) => toPortal(row, contractorId)).filter((row): row is PortalRfq => row !== null);
    });
  }

  @Get(':id')
  @RequirePermission('quotes.submit')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string): Promise<PortalRfq> {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      const contractorId = await myCompanyId(tx, req.auth!);
      return toPortal(await myRfq(tx, tenantId, contractorId, id), contractorId)!;
    });
  }

  /** Sends the company's quote, or replaces the one it sent, while the request is open. */
  @Put(':id/quote')
  @RequirePermission('quotes.submit')
  submit(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<PortalRfq> {
    const input = parse(quoteSchema, body);
    return withContractorWrite(this.db, req.auth!, 'quotes.submit', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contractorId = await myCompanyId(tx, auth);
      const rfq = await myRfq(tx, tenantId, contractorId, id);
      const invitation = rfq.invitations.find((entry) => entry.contractorId === contractorId)!;
      if (invitation.status === 'declined') {
        throw new UnprocessableEntityException('You turned this request down. Ask the organisation to ask you again.');
      }
      if (!acceptingQuotes(rfq)) throw new UnprocessableEntityException('This request isn’t taking quotes now.');
      const company = await tx.contractor.findFirst({
        where: { tenantId, id: contractorId },
        select: { status: true },
      });
      if (company?.status !== 'approved') {
        throw new UnprocessableEntityException('Your company isn’t approved, so it can’t send a quote.');
      }
      const totalMinor = quoteTotalMinor(input.lines);
      if (totalMinor > RFQ_MAX_TOTAL_MINOR) {
        throw new UnprocessableEntityException(
          'The total is more than a quote can hold. Split it into separate requests.',
        );
      }
      const existing = rfq.quotes.find((quote) => quote.contractorId === contractorId);
      const data = {
        leadTimeDays: input.leadTimeDays,
        warrantyMonths: input.warrantyMonths,
        validUntil: input.validUntil ? new Date(input.validUntil + 'T00:00:00Z') : null,
        note: input.note,
        totalMinor,
        submittedAt: new Date(),
      };
      const lines = input.lines.map((line, position) => ({
        tenantId,
        position,
        description: line.description,
        quantity: line.quantity,
        unitMinor: line.unitMinor,
        lineMinor: lineTotalMinor(line),
      }));
      if (existing) {
        await tx.rfqQuote.update({ where: { id: existing.id }, data });
        // A replaced quote is the new lines only, not the old ones with the new added.
        await tx.rfqQuoteLine.deleteMany({ where: { tenantId, quoteId: existing.id } });
      }
      const quoteId =
        existing?.id ??
        (await tx.rfqQuote.create({ data: { tenantId, rfqId: id, contractorId, ...data }, select: { id: true } })).id;
      await tx.rfqQuoteLine.createMany({ data: lines.map((line) => ({ ...line, quoteId })) });
      await tx.rfqInvitation.updateMany({
        where: { tenantId, rfqId: id, contractorId },
        data: { status: 'quoted', respondedAt: new Date() },
      });
      // What the managers saw has changed, so an award made on the old view is refused as stale.
      await tx.rfq.update({ where: { id }, data: { version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        {
          action: existing ? 'rfq.quote_replace' : 'rfq.quote',
          entityType: 'rfq',
          entityId: id,
          changes: { contractorId, totalMinor },
        },
        req.ip,
      );
      return toPortal(await loadRfq(tx, tenantId, id), contractorId)!;
    });
  }

  @Post(':id/decline')
  @RequirePermission('quotes.submit')
  decline(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<PortalRfq> {
    const { note } = parse(declineRfqSchema, body);
    return withContractorWrite(this.db, req.auth!, 'quotes.submit', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contractorId = await myCompanyId(tx, auth);
      const rfq = await myRfq(tx, tenantId, contractorId, id);
      if (!acceptingQuotes(rfq)) throw new UnprocessableEntityException('This request isn’t taking quotes now.');
      if (rfq.quotes.some((quote) => quote.contractorId === contractorId)) {
        throw new UnprocessableEntityException('You have sent a quote. It can’t be turned down now.');
      }
      await tx.rfqInvitation.updateMany({
        where: { tenantId, rfqId: id, contractorId },
        data: { status: 'declined', declineNote: note, respondedAt: new Date() },
      });
      await tx.rfq.update({ where: { id }, data: { version: { increment: 1 } } });
      await audit(
        tx,
        auth,
        { action: 'rfq.decline', entityType: 'rfq', entityId: id, changes: { contractorId } },
        req.ip,
      );
      return toPortal(await loadRfq(tx, tenantId, id), contractorId)!;
    });
  }
}
