import {
  Body,
  ConflictException,
  Controller,
  Delete,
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
import { announceContractorChanges, evaluateContractors } from '@fmstead/db';
import {
  CONTRACTOR_DOCUMENT_TYPES,
  contractorDocumentSchema,
  documentRequestSchema,
  localDate,
  UK_TIME_ZONE,
  updateContractorDocumentSchema,
  type ContractorDocumentType,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { queueTenantEmail } from '../../core/mail';
import { PrismaService } from '../../core/prisma.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { parse } from '../../core/validation';
import { loadContractor, toDetail } from './contractor-records';
import { withContractorWrite } from './contractor-scope';

const today = () => localDate(new Date(), UK_TIME_ZONE);
const asDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);
const nameOf = (typeKey: string, label?: string | null) =>
  typeKey === 'other' ? (label ?? 'Document') : CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType].label;
const missingDocument = () =>
  new NotFoundException({ code: 'contractor_document_not_found', message: 'Document not found.' });

/** A contractor's insurances and accreditations, and the requests for them. */
@Controller('contractors/:id')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class ContractorDocumentsController {
  constructor(
    private readonly db: PrismaService,
    private readonly files: AttachmentsService,
  ) {}

  @Post('documents')
  @RequirePermission('contractors.manage')
  add(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(contractorDocumentSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contractor = await loadContractor(tx, tenantId, id);
      if (contractor.status === 'inactive') {
        throw new UnprocessableEntityException('An inactive contractor can’t be given documents.');
      }
      if ((await tx.contractorDocument.count({ where: { tenantId, contractorId: id } })) >= 100) {
        throw new UnprocessableEntityException('A contractor can have up to 100 documents.');
      }
      const label = nameOf(input.typeKey, input.label);
      const row = await tx.contractorDocument.create({
        data: {
          tenantId,
          contractorId: id,
          typeKey: input.typeKey,
          label,
          reference: input.reference,
          coverMinor: input.coverMinor ?? null,
          issuedOn: asDate(input.issuedOn),
          expiresOn: asDate(input.expiresOn),
          notes: input.notes,
          createdById: auth.membership!.id,
        },
        select: { id: true },
      });
      // A request for this kind of document is answered by it.
      await tx.contractorDocumentRequest.updateMany({
        where: {
          tenantId,
          contractorId: id,
          typeKey: input.typeKey,
          fulfilledAt: null,
          ...(input.typeKey === 'other' ? { label } : {}),
        },
        data: { fulfilledAt: new Date() },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_add',
          entityType: 'contractor',
          entityId: id,
          changes: { documentId: row.id, type: input.typeKey, expiresOn: input.expiresOn ?? null },
        },
        req.ip,
      );
      await announceContractorChanges(tx, tenantId, await evaluateContractors(tx, tenantId, today(), id));
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  @Put('documents/:documentId')
  @RequirePermission('contractors.manage')
  change(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() body: unknown,
  ) {
    const input = parse(updateContractorDocumentSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadContractor(tx, tenantId, id);
      const before = await tx.contractorDocument.findFirst({ where: { tenantId, contractorId: id, id: documentId } });
      if (!before) throw missingDocument();
      await tx.contractorDocument.update({
        where: { id: documentId },
        data: {
          typeKey: input.typeKey,
          label: nameOf(input.typeKey, input.label),
          reference: input.reference,
          coverMinor: input.coverMinor ?? null,
          issuedOn: asDate(input.issuedOn),
          expiresOn: asDate(input.expiresOn),
          notes: input.notes,
        },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_change',
          entityType: 'contractor',
          entityId: id,
          changes: {
            documentId,
            before: { type: before.typeKey, expiresOn: before.expiresOn?.toISOString().slice(0, 10) ?? null },
            after: { type: input.typeKey, expiresOn: input.expiresOn ?? null },
          },
        },
        req.ip,
      );
      await announceContractorChanges(tx, tenantId, await evaluateContractors(tx, tenantId, today(), id));
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  /** Accepts a certificate the contractor sent from the portal. From then on it counts like any other document. */
  @Post('documents/:documentId/accept')
  @RequirePermission('contractors.manage')
  accept(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadContractor(tx, tenantId, id);
      const before = await tx.contractorDocument.findFirst({ where: { tenantId, contractorId: id, id: documentId } });
      if (!before) throw missingDocument();
      if (!before.pendingCheck) throw new ConflictException('This document has already been accepted.');
      await tx.contractorDocument.update({ where: { id: documentId }, data: { pendingCheck: false } });
      await tx.contractorDocumentRequest.updateMany({
        where: {
          tenantId,
          contractorId: id,
          typeKey: before.typeKey,
          fulfilledAt: null,
          ...(before.typeKey === 'other' ? { label: before.label } : {}),
        },
        data: { fulfilledAt: new Date() },
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_accept',
          entityType: 'contractor',
          entityId: id,
          changes: {
            documentId,
            type: before.typeKey,
            expiresOn: before.expiresOn?.toISOString().slice(0, 10) ?? null,
          },
        },
        req.ip,
      );
      await announceContractorChanges(tx, tenantId, await evaluateContractors(tx, tenantId, today(), id));
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  @Delete('documents/:documentId')
  @RequirePermission('contractors.manage')
  async remove(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    const { tenantId } = req.auth!.membership!;
    const { detail, objects } = await withContractorWrite(
      this.db,
      req.auth!,
      'contractors.manage',
      async (tx, auth) => {
        await loadContractor(tx, tenantId, id);
        const before = await tx.contractorDocument.findFirst({ where: { tenantId, contractorId: id, id: documentId } });
        if (!before) throw missingDocument();
        // The scans go with the document. Those kept in object storage need their bytes removed once this commits.
        const scans = await tx.recordAttachment.findMany({
          where: { tenantId, contractorDocumentId: documentId },
          select: { id: true, storage: { select: { id: true } } },
        });
        await tx.contractorDocument.delete({ where: { id: documentId } });
        await audit(
          tx,
          auth,
          {
            action: 'contractor.document_remove',
            entityType: 'contractor',
            entityId: id,
            changes: { documentId, type: before.typeKey, files: scans.length },
          },
          req.ip,
        );
        await announceContractorChanges(tx, tenantId, await evaluateContractors(tx, tenantId, today(), id));
        return {
          detail: await toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth),
          objects: scans.filter((scan) => !scan.storage).map((scan) => scan.id),
        };
      },
    );
    await this.files.removeObjects(tenantId, objects);
    return detail;
  }

  /** Asks the contractor for a document. It stays open until a document of that kind is added. */
  @Post('requests')
  @RequirePermission('contractors.manage')
  request(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(documentRequestSchema, body);
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const contractor = await loadContractor(tx, tenantId, id);
      if (!contractor.contactEmail) {
        throw new UnprocessableEntityException(`${contractor.name} has no contact email to send the request to.`);
      }
      const label = nameOf(input.typeKey, input.label);
      // One open request per kind of document, so the same email isn't sent twice.
      if (
        await tx.contractorDocumentRequest.findFirst({
          where: { tenantId, contractorId: id, typeKey: input.typeKey, label, fulfilledAt: null },
          select: { id: true },
        })
      ) {
        throw new ConflictException(`${label} has already been asked for. Cancel that request first to ask again.`);
      }
      const row = await tx.contractorDocumentRequest.create({
        data: {
          tenantId,
          contractorId: id,
          typeKey: input.typeKey,
          label,
          note: input.note,
          dueOn: asDate(input.dueOn),
          requestedById: auth.membership!.id,
        },
        select: { id: true },
      });
      await queueTenantEmail(tx, tenantId, {
        to: contractor.contactEmail,
        subject: `${auth.membership!.tenant.name} needs your ${label.toLowerCase()}`,
        text: [
          `${auth.membership!.tenant.name} has asked ${contractor.name} for a copy of your ${label.toLowerCase()}.`,
          input.dueOn ? `Please send it by ${input.dueOn}.` : 'Please send it as soon as you can.',
          input.note ? `\n${input.note}` : '',
          '\nSend it to your usual contact there.',
        ].join('\n'),
        capture: auth.membership!.tenant.demo,
      });
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_request',
          entityType: 'contractor',
          entityId: id,
          changes: { requestId: row.id, type: input.typeKey, dueOn: input.dueOn ?? null },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }

  @Delete('requests/:requestId')
  @RequirePermission('contractors.manage')
  cancelRequest(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ) {
    return withContractorWrite(this.db, req.auth!, 'contractors.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadContractor(tx, tenantId, id);
      const removed = await tx.contractorDocumentRequest.deleteMany({
        where: { tenantId, contractorId: id, id: requestId, fulfilledAt: null },
      });
      if (!removed.count) throw new NotFoundException('Request not found, or already answered.');
      await audit(
        tx,
        auth,
        {
          action: 'contractor.document_request_cancel',
          entityType: 'contractor',
          entityId: id,
          changes: { requestId },
        },
        req.ip,
      );
      return toDetail(tx, await loadContractor(tx, tenantId, id), today(), auth);
    });
  }
}
