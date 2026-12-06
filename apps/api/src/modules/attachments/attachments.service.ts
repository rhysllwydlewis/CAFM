import { createHash, randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  StreamableFile,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenant, type Tx } from '@fmstead/db';
import { ATTACHMENT_LIMIT, DOCUMENT_VERSION_LIMIT, type AttachmentItem, type InspectionSection } from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PrismaService } from '../../core/prisma.service';
import type { AuthContext } from '../../core/session';
import { requireVisibleAsset, withAssetWrite } from '../assets/asset-scope';
import { requirementScope } from '../compliance/compliance-records';
import { withComplianceWrite } from '../compliance/compliance-scope';
import { missingContractor, withContractorWrite } from '../contractors/contractor-scope';
import { assertOrganisationWide, missingContract, withContractWrite } from '../contracts/contract-scope';
import { inspectionScope, missingInspection, withInspectionWrite } from '../inspections/inspections-scope';
import { assertLibraryAccess, missingDocument, withDocumentWrite } from '../documents/document-scope';
import { getWorkOrder } from '../work-orders/work-order-records';
import { assertCanWorkJob, withWorkOrderWrite } from '../work-orders/work-order-scope';
import { behaviourOf, loadWorkOrderWorkflow } from '../work-orders/work-order-workflow';
import { missingRequest, requestScope, withRequestWrite } from '../helpdesk/request-scope';
import { requestAcceptsComments } from '../helpdesk/request-workflow';
import { type Upload, validateUpload } from './attachment-file';
import { scanAttachment } from './attachment-scanner';
import { AttachmentStore } from './attachment-store';

type Parent = {
  type:
    | 'asset'
    | 'certificate'
    | 'contract'
    | 'contractorDocument'
    /** A version's file of a document in the library. */
    | 'document'
    /** A certificate a contractor added from the portal, which only that company's own people may add files to. */
    | 'portalDocument'
    /** A photo of a job that is with the signed-in contractor's company. */
    | 'portalJob'
    | 'inspection'
    | 'ownRequest'
    | 'staffRequest'
    | 'workOrder';
  id: string;
  /** For an inspection: the question the file answers. */
  key?: string;
};

/** A job's photos and its two signatures share one allowance. */
const WORK_ORDER_FILE_LIMIT = 42;
/** What the caller adds to the file's record, and what it does in the same transaction once the record exists. */
export interface UploadExtras {
  phase?: string;
  caption?: string;
  after?: (tx: Tx, auth: AuthContext, row: { id: string }) => Promise<void>;
}
type Row = Omit<AttachmentItem, 'createdAt'> & { createdAt: Date };
const metadata = { id: true, filename: true, mediaType: true, byteLength: true, createdAt: true } as const;
const item = (row: Row): AttachmentItem => ({ ...row, createdAt: row.createdAt.toISOString() });

function parentWhere(parent: Parent, tenantId: string) {
  if (parent.type === 'asset') return { tenantId, assetId: parent.id };
  if (parent.type === 'workOrder' || parent.type === 'portalJob') return { tenantId, workOrderId: parent.id };
  if (parent.type === 'certificate') return { tenantId, complianceCertificateId: parent.id };
  if (parent.type === 'contract') return { tenantId, contractId: parent.id };
  if (parent.type === 'document') return { tenantId, documentId: parent.id };
  if (parent.type === 'contractorDocument' || parent.type === 'portalDocument') {
    return { tenantId, contractorDocumentId: parent.id };
  }
  if (parent.type === 'inspection') return { tenantId, inspectionId: parent.id, inspectionItemKey: parent.key };
  return { tenantId, requestId: parent.id };
}

const PARENT_LABELS = {
  asset: 'asset',
  certificate: 'compliance_certificate',
  contract: 'contract',
  contractorDocument: 'contractor_document',
  document: 'document',
  portalDocument: 'contractor_document',
  portalJob: 'work_order',
  inspection: 'inspection',
  ownRequest: 'request',
  staffRequest: 'request',
  workOrder: 'work_order',
} as const;
const parentLabel = (parent: Parent) => PARENT_LABELS[parent.type];

async function checkParent(tx: Tx, auth: AuthContext, parent: Parent, writing = false) {
  if (parent.type === 'asset') {
    await requireVisibleAsset(tx, auth, parent.id);
  } else if (parent.type === 'inspection') {
    const inspection = await tx.inspection.findFirst({
      where: { ...inspectionScope(auth), id: parent.id },
      select: { status: true, assigneeId: true, sections: true },
    });
    const items = (inspection?.sections as unknown as InspectionSection[] | undefined)?.flatMap((s) => s.items);
    if (!inspection || !items?.some((item) => item.key === parent.key)) throw missingInspection();
    if (writing) {
      const manager = auth.access?.permissions.has('inspections.manage');
      if (!manager && inspection.assigneeId && inspection.assigneeId !== auth.membership!.id) throw missingInspection();
      if (inspection.status === 'completed' || inspection.status === 'cancelled') {
        throw new UnprocessableEntityException(
          `This inspection is ${inspection.status}, so its photos can't be changed.`,
        );
      }
    }
  } else if (parent.type === 'contract') {
    assertOrganisationWide(auth);
    const contract = await tx.contract.findFirst({
      where: { tenantId: auth.membership!.tenantId, id: parent.id },
      select: { id: true },
    });
    if (!contract) throw missingContract();
  } else if (parent.type === 'document') {
    assertLibraryAccess(auth);
    const document = await tx.document.findFirst({
      where: { tenantId: auth.membership!.tenantId, id: parent.id },
      select: { status: true, checkedOutById: true },
    });
    if (!document) throw missingDocument();
    if (writing) {
      if (document.status === 'archived') {
        throw new UnprocessableEntityException('An archived document can’t be given new versions.');
      }
      if (document.checkedOutById && document.checkedOutById !== auth.membership!.id) {
        throw new UnprocessableEntityException('Someone else has this document checked out.');
      }
    }
  } else if (parent.type === 'contractorDocument') {
    const document = await tx.contractorDocument.findFirst({
      where: { tenantId: auth.membership!.tenantId, id: parent.id },
      select: { id: true },
    });
    if (!document) throw missingContractor();
  } else if (parent.type === 'portalDocument') {
    // Staff acceptance runs under the contractors lock, so take it too before reading the flag: a file can't
    // slip in after the document has been accepted.
    if (writing) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'contractors:' + auth.membership!.tenantId}))`;
    }
    // Only the people of the company the document is for, and only until staff have accepted it.
    const link = await tx.contractorUser.findFirst({
      where: { tenantId: auth.membership!.tenantId, membershipId: auth.membership!.id },
      select: { contractorId: true },
    });
    const document = link
      ? await tx.contractorDocument.findFirst({
          where: { tenantId: auth.membership!.tenantId, id: parent.id, contractorId: link.contractorId },
          select: { pendingCheck: true },
        })
      : null;
    if (!document) throw missingContractor();
    if (writing && !document.pendingCheck) {
      throw new UnprocessableEntityException('This document has been accepted, so its files can’t be changed.');
    }
  } else if (parent.type === 'certificate') {
    // A certificate is only as visible as its requirement's place (and asset).
    const certificate = await tx.complianceCertificate.findFirst({
      where: { tenantId: auth.membership!.tenantId, id: parent.id, requirement: requirementScope(auth) },
      select: { requirement: { select: { active: true } } },
    });
    if (!certificate) throw new NotFoundException('Certificate not found.');
    // Like a new certificate, a file can't be added once the requirement has come off the register.
    if (writing && !certificate.requirement.active) {
      throw new UnprocessableEntityException('This requirement has been removed from the register.');
    }
  } else if (parent.type === 'portalJob') {
    // Only the people of the company the job is with, and a finished or cancelled job takes no new photos.
    const link = await tx.contractorUser.findFirst({
      where: { tenantId: auth.membership!.tenantId, membershipId: auth.membership!.id },
      select: { contractorId: true },
    });
    const job = link
      ? await tx.workOrder.findFirst({
          where: { tenantId: auth.membership!.tenantId, id: parent.id, contractorId: link.contractorId },
          select: { status: true },
        })
      : null;
    if (!job) throw new NotFoundException({ code: 'work_order_not_found', message: 'Work order not found.' });
    // A state the organisation added counts as the built-in status its category matches.
    const behaves = writing
      ? behaviourOf(await loadWorkOrderWorkflow(tx, auth.membership!.tenantId), job.status)
      : null;
    if (behaves && !['assigned', 'accepted', 'travelling', 'on_site', 'paused'].includes(behaves)) {
      throw new UnprocessableEntityException('This job is finished, so photos can’t be added.');
    }
  } else if (parent.type === 'workOrder') {
    const job = await getWorkOrder(tx, auth, parent.id);
    if (writing && ['closed', 'cancelled'].includes(job.status)) {
      throw new UnprocessableEntityException(
        'A closed or cancelled work order’s photos and sign-offs can’t be changed.',
      );
    }
  } else {
    const request = await tx.serviceRequest.findFirst({
      where: { ...requestScope(auth, parent.type === 'ownRequest'), id: parent.id },
      select: { status: true },
    });
    if (!request) throw missingRequest();
    if (writing && !(await requestAcceptsComments(tx, auth.membership!.tenantId, request.status))) {
      throw new UnprocessableEntityException('This request is closed to new photos.');
    }
  }
}

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Types a browser can show safely in place (their type was checked against the file's first bytes at upload). */
const INLINE_MEDIA_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly store: AttachmentStore,
  ) {}

  list(req: Request, parent: Parent) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      await checkParent(tx, auth, parent);
      const rows = await tx.recordAttachment.findMany({
        where: parentWhere(parent, tenantId),
        select: metadata,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map(item);
    });
  }

  async upload(req: Request, parent: Parent, uploaded: Upload | undefined, extras: UploadExtras = {}) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    // Checked before anything is looked up, so someone who may only read learns nothing from the answer.
    if (parent.type === 'workOrder') assertCanWorkJob(auth);
    const where = parentWhere(parent, tenantId);
    const { buffer, ...file } = validateUpload(
      uploaded,
      !['asset', 'certificate', 'contract', 'contractorDocument', 'document', 'portalDocument'].includes(parent.type),
    );
    const checksum = digest(buffer);
    async function existing(tx: Tx, current: AuthContext) {
      await checkParent(tx, current, parent, true);
      // A document's file that was an earlier version is not a replay: uploading it again makes it current again.
      const latest =
        parent.type === 'document'
          ? await tx.documentVersion.findFirst({
              where: { tenantId, documentId: parent.id },
              orderBy: { number: 'desc' },
              select: { attachmentId: true },
            })
          : null;
      const match = await tx.recordAttachment.findFirst({
        where: {
          ...where,
          ...(parent.type === 'document' ? { id: latest?.attachmentId ?? '00000000-0000-0000-0000-000000000000' } : {}),
          checksum,
          filename: file.filename,
          phase: extras.phase ?? null,
          caption: extras.caption ?? null,
        },
        select: metadata,
      });
      const limit =
        parent.type === 'workOrder' || parent.type === 'portalJob'
          ? WORK_ORDER_FILE_LIMIT
          : parent.type === 'document'
            ? DOCUMENT_VERSION_LIMIT
            : ATTACHMENT_LIMIT;
      if (!match && (await tx.recordAttachment.count({ where })) >= limit) {
        throw new UnprocessableEntityException('This record already has the maximum number of attachments.');
      }
      return match;
    }

    const replay = await withTenant(this.db, tenantId, (tx) => existing(tx, auth));
    if (replay) return item(replay);

    const demo = auth.membership!.tenant.demo;
    if (process.env.NODE_ENV === 'production' && !demo && (!this.store.enabled || !process.env.ATTACHMENT_CLAMD_HOST)) {
      throw new ServiceUnavailableException('File uploads are not configured for this organisation.');
    }
    await scanAttachment(buffer);
    const id = randomUUID();
    const useObjectStorage = this.store.enabled && !demo;
    try {
      if (useObjectStorage) await this.store.put(tenantId, id, buffer);
      const save = async (tx: Tx, current: AuthContext) => {
        const match = await existing(tx, current);
        if (match) return match;
        const row = await tx.recordAttachment.create({
          data: { id, ...where, ...file, checksum, phase: extras.phase ?? null, caption: extras.caption ?? null },
          select: metadata,
        });
        if (!useObjectStorage)
          await tx.attachmentContent.create({ data: { id, tenantId, data: Uint8Array.from(buffer) } });
        await audit(
          tx,
          current,
          {
            action: 'attachment.upload',
            entityType: 'attachment',
            entityId: id,
            changes: {
              parent: parentLabel(parent),
              parentId: parent.id,
              ...(parent.key ? { item: parent.key } : {}),
              mediaType: file.mediaType,
              byteLength: file.byteLength,
            },
          },
          req.ip,
        );
        await extras.after?.(tx, current, row);
        return row;
      };
      const row =
        parent.type === 'asset'
          ? await withAssetWrite(this.db, auth, 'assets.manage', save)
          : parent.type === 'document'
            ? await withDocumentWrite(this.db, auth, 'documents.manage', save)
            : parent.type === 'contractorDocument'
              ? await withContractorWrite(this.db, auth, 'contractors.manage', save)
              : parent.type === 'portalDocument' || parent.type === 'portalJob'
                ? await withWorkOrderWrite(this.db, auth, 'work_orders.close', save)
                : parent.type === 'contract'
                  ? await withContractWrite(this.db, auth, 'contracts.manage', save)
                  : parent.type === 'certificate'
                    ? await withComplianceWrite(this.db, auth, 'compliance.manage', save)
                    : parent.type === 'inspection'
                      ? await withInspectionWrite(this.db, auth, 'inspections.perform', save)
                      : parent.type === 'workOrder'
                        ? await withWorkOrderWrite(this.db, auth, ['work_orders.edit', 'work_orders.close'], save)
                        : await withRequestWrite(this.db, auth, 'requests.create', save);
      if (row.id !== id && useObjectStorage) await this.store.removeStaged(tenantId, id);
      return item(row);
    } catch (error) {
      if (useObjectStorage) {
        // A lost commit response must not cause deletion of a committed file.
        const absent = await withTenant(
          this.db,
          tenantId,
          async (tx) => !(await tx.recordAttachment.findFirst({ where: { tenantId, id }, select: { id: true } })),
        ).catch(() => false);
        if (absent) await this.store.removeStaged(tenantId, id);
      }
      throw error;
    }
  }

  async download(req: Request, parent: Parent, id: string, options: { inline?: boolean } = {}) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const file = await withTenant(this.db, tenantId, async (tx) => {
      await checkParent(tx, auth, parent);
      const record = await tx.recordAttachment.findFirst({
        // A contractor's portal reaches a job's photos only, not other files kept on the work order.
        where: {
          id,
          ...parentWhere(parent, tenantId),
          ...(parent.type === 'portalJob' ? { phase: { not: null } } : {}),
        },
        select: {
          filename: true,
          mediaType: true,
          checksum: true,
          byteLength: true,
          storage: { select: { data: true } },
        },
      });
      if (!record) throw new NotFoundException('Attachment not found.');
      return record;
    });
    return this.serve(tenantId, id, file, options);
  }

  /**
   * One stored file for an external share link. There is no session: the caller has already proved the link and
   * its organisation, so this reads one attachment of that organisation and nothing else.
   */
  async downloadForShare(tenantId: string, id: string) {
    const file = await withTenant(this.db, tenantId, async (tx) => {
      const record = await tx.recordAttachment.findFirst({
        where: { tenantId, id },
        select: {
          filename: true,
          mediaType: true,
          checksum: true,
          byteLength: true,
          storage: { select: { data: true } },
        },
      });
      if (!record) throw new NotFoundException('Attachment not found.');
      return record;
    });
    return this.serve(tenantId, id, file, {});
  }

  private async serve(
    tenantId: string,
    id: string,
    file: {
      filename: string;
      mediaType: string;
      checksum: string;
      byteLength: number;
      storage: { data: Uint8Array } | null;
    },
    options: { inline?: boolean },
  ) {
    const data = file.storage ? Buffer.from(file.storage.data) : await this.store.get(tenantId, id, file.byteLength);
    if (data.byteLength !== file.byteLength || digest(data) !== file.checksum) {
      throw new ServiceUnavailableException('File data could not be verified.');
    }
    if (options.inline && !INLINE_MEDIA_TYPES.includes(file.mediaType)) {
      throw new UnsupportedMediaTypeException('This file type can’t be previewed.');
    }
    const encoded = encodeURIComponent(file.filename).replace(
      /['()*]/g,
      (char) => '%' + char.charCodeAt(0).toString(16),
    );
    return new StreamableFile(data, {
      type: file.mediaType,
      disposition: (options.inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encoded,
      length: data.length,
    });
  }

  /** Removes a file from a job. Its bytes go with it: from the database, or from object storage once that commits. */
  async removeFromWorkOrder(
    req: Request,
    jobId: string,
    id: string,
    kind: 'photo' | 'signature',
    inside?: (tx: Tx, auth: AuthContext) => Promise<void>,
  ) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const parent: Parent = { type: 'workOrder', id: jobId };
    const stored = await withWorkOrderWrite(this.db, auth, 'work_orders.edit', async (tx, current) => {
      await checkParent(tx, current, parent, true);
      const record = await tx.recordAttachment.findFirst({
        where: { id, tenantId, workOrderId: jobId },
        select: { id: true, phase: true, mediaType: true, byteLength: true, storage: { select: { id: true } } },
      });
      if (!record || (kind === 'photo') !== (record.phase !== null)) throw new NotFoundException('File not found.');
      await inside?.(tx, current);
      await tx.recordAttachment.delete({ where: { id } });
      await audit(
        tx,
        current,
        {
          action: 'attachment.remove',
          entityType: 'attachment',
          entityId: id,
          changes: {
            parent: 'work_order',
            parentId: jobId,
            mediaType: record.mediaType,
            byteLength: record.byteLength,
          },
        },
        req.ip,
      );
      return !!record.storage;
    });
    if (!stored && this.store.enabled) await this.store.removeStaged(tenantId, id);
  }

  /** Removes a photo or signature from a question of an inspection that is still open. */
  async removeFromInspection(req: Request, inspectionId: string, key: string, id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const parent: Parent = { type: 'inspection', id: inspectionId, key };
    const stored = await withInspectionWrite(this.db, auth, 'inspections.perform', async (tx, current) => {
      await checkParent(tx, current, parent, true);
      const record = await tx.recordAttachment.findFirst({
        where: { id, ...parentWhere(parent, tenantId) },
        select: { id: true, mediaType: true, byteLength: true, storage: { select: { id: true } } },
      });
      if (!record) throw new NotFoundException('File not found.');
      await tx.recordAttachment.delete({ where: { id } });
      await audit(
        tx,
        current,
        {
          action: 'attachment.remove',
          entityType: 'attachment',
          entityId: id,
          changes: {
            parent: 'inspection',
            parentId: inspectionId,
            item: key,
            mediaType: record.mediaType,
            byteLength: record.byteLength,
          },
        },
        req.ip,
      );
      return !!record.storage;
    });
    if (!stored && this.store.enabled) await this.store.removeStaged(tenantId, id);
  }

  /** Removes a document from a contract. Its bytes go with it, from the database or from object storage once that commits. */
  async removeFromContract(req: Request, contractId: string, id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const parent: Parent = { type: 'contract', id: contractId };
    const stored = await withContractWrite(this.db, auth, 'contracts.manage', async (tx, current) => {
      await checkParent(tx, current, parent, true);
      const record = await tx.recordAttachment.findFirst({
        where: { id, ...parentWhere(parent, tenantId) },
        select: { id: true, mediaType: true, byteLength: true, storage: { select: { id: true } } },
      });
      if (!record) throw new NotFoundException('File not found.');
      await tx.recordAttachment.delete({ where: { id } });
      await audit(
        tx,
        current,
        {
          action: 'attachment.remove',
          entityType: 'attachment',
          entityId: id,
          changes: {
            parent: 'contract',
            parentId: contractId,
            mediaType: record.mediaType,
            byteLength: record.byteLength,
          },
        },
        req.ip,
      );
      return !!record.storage;
    });
    if (!stored && this.store.enabled) await this.store.removeStaged(tenantId, id);
    return { ok: true };
  }

  /**
   * Removes files' bytes from object storage once their records have gone with the record they belonged to. For files
   * kept in the database this does nothing, because their bytes went with the rows. It never fails the caller.
   */
  async removeObjects(tenantId: string, ids: readonly string[]) {
    if (!this.store.enabled) return;
    for (const id of ids) await this.store.removeStaged(tenantId, id);
  }

  /** Removes a scan from a contractor's document. Its bytes go with it, from the database or from object storage once that commits. */
  async removeFromContractorDocument(req: Request, documentId: string, id: string) {
    const auth = req.auth!;
    const { tenantId } = auth.membership!;
    const parent: Parent = { type: 'contractorDocument', id: documentId };
    const stored = await withContractorWrite(this.db, auth, 'contractors.manage', async (tx, current) => {
      await checkParent(tx, current, parent, true);
      const record = await tx.recordAttachment.findFirst({
        where: { id, ...parentWhere(parent, tenantId) },
        select: { id: true, mediaType: true, byteLength: true, storage: { select: { id: true } } },
      });
      if (!record) throw new NotFoundException('File not found.');
      await tx.recordAttachment.delete({ where: { id } });
      await audit(
        tx,
        current,
        {
          action: 'attachment.remove',
          entityType: 'attachment',
          entityId: id,
          changes: {
            parent: 'contractor_document',
            parentId: documentId,
            mediaType: record.mediaType,
            byteLength: record.byteLength,
          },
        },
        req.ip,
      );
      return !!record.storage;
    });
    if (!stored && this.store.enabled) await this.store.removeStaged(tenantId, id);
    return { ok: true };
  }

  /** A file's verified bytes, for building a document from it. Null when it cannot be read, so one file never stops the rest. */
  async readFile(tenantId: string, id: string): Promise<Buffer | null> {
    const file = await withTenant(this.db, tenantId, (tx) =>
      tx.recordAttachment.findFirst({
        where: { tenantId, id },
        select: { checksum: true, byteLength: true, storage: { select: { data: true } } },
      }),
    );
    if (!file) return null;
    try {
      const data = file.storage ? Buffer.from(file.storage.data) : await this.store.get(tenantId, id, file.byteLength);
      return data.byteLength === file.byteLength && digest(data) === file.checksum ? data : null;
    } catch {
      return null;
    }
  }
}
