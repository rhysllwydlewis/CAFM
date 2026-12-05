import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UnprocessableEntityException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { withTenant, type Prisma } from '@fmstead/db';
import {
  DOCUMENT_LINK_TYPES,
  DOCUMENT_VERSION_LIMIT,
  documentFolderSchema,
  documentLinkSchema,
  documentDetailProblems,
  documentSchema,
  documentTypeSchema,
  documentVersionNoteSchema,
  updateDocumentSchema,
  updateDocumentTypeSchema,
  type DocumentLinkType,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { type Upload, uploadOptions } from '../attachments/attachment-file';
import { AttachmentsService } from '../attachments/attachments.service';
import {
  asDate,
  listInclude,
  loadDocument,
  namesOf,
  requireLinkTarget,
  toDetail,
  toListItem,
} from './document-records';
import {
  assertLibraryAccess,
  missingDocument,
  missingDocumentType,
  missingFolder,
  staleDocument,
  withDocumentWrite,
} from './document-scope';

const MAX_LISTED = 200;
const MAX_FOLDERS = 500;
const MAX_TYPES = 100;
const MAX_LINKS = 50;
const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

/** The document library: folders, document types, documents with versions, and links to records. */
@Controller('documents')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('documents')
export class DocumentsController {
  constructor(
    private readonly db: PrismaService,
    private readonly files: AttachmentsService,
  ) {}

  private read<T>(req: Request, fn: (tx: Prisma.TransactionClient, tenantId: string) => Promise<T>) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      assertLibraryAccess(req.auth!);
      return fn(tx, tenantId);
    });
  }

  // Folders

  @Get('folders')
  @RequirePermission('documents.read')
  folders(@Req() req: Request) {
    return this.read(req, async (tx, tenantId) => {
      const rows = await tx.documentFolder.findMany({
        where: { tenantId },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: MAX_FOLDERS,
        select: { id: true, parentId: true, name: true, version: true, _count: { select: { documents: true } } },
      });
      return rows.map(({ _count, ...row }) => ({ ...row, documentCount: _count.documents }));
    });
  }

  @Post('folders')
  @RequirePermission('documents.manage')
  addFolder(@Req() req: Request, @Body() body: unknown) {
    const input = parse(documentFolderSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      if (input.parentId && !(await tx.documentFolder.findFirst({ where: { tenantId, id: input.parentId } }))) {
        throw missingFolder();
      }
      if ((await tx.documentFolder.count({ where: { tenantId } })) >= MAX_FOLDERS) {
        throw new UnprocessableEntityException(`An organisation can have up to ${MAX_FOLDERS} folders.`);
      }
      const clash = await tx.documentFolder.findFirst({
        where: { tenantId, parentId: input.parentId ?? null, name: { equals: input.name, mode: 'insensitive' } },
      });
      if (clash) throw new UnprocessableEntityException('A folder with that name is already there.');
      const row = await tx.documentFolder.create({
        data: { tenantId, name: input.name, parentId: input.parentId ?? null },
        select: { id: true, parentId: true, name: true, version: true },
      });
      await audit(
        tx,
        auth,
        { action: 'document.folder_add', entityType: 'document_folder', entityId: row.id, changes: { name: row.name } },
        req.ip,
      );
      return { ...row, documentCount: 0 };
    });
  }

  @Delete('folders/:id')
  @RequirePermission('documents.manage')
  removeFolder(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const folder = await tx.documentFolder.findFirst({
        where: { tenantId, id },
        select: { name: true, _count: { select: { documents: true, children: true } } },
      });
      if (!folder) throw missingFolder();
      if (folder._count.documents || folder._count.children) {
        throw new UnprocessableEntityException('Move or remove what is in this folder first.');
      }
      await tx.documentFolder.delete({ where: { id } });
      await audit(
        tx,
        auth,
        {
          action: 'document.folder_remove',
          entityType: 'document_folder',
          entityId: id,
          changes: { name: folder.name },
        },
        req.ip,
      );
      return { removed: true };
    });
  }

  // Document types

  @Get('types')
  @RequirePermission('documents.read')
  types(@Req() req: Request) {
    return this.read(req, (tx, tenantId) =>
      tx.documentType.findMany({
        where: { tenantId },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: MAX_TYPES,
        select: {
          id: true,
          key: true,
          name: true,
          requireExpiry: true,
          requireReview: true,
          requiredFields: true,
          version: true,
        },
      }),
    );
  }

  @Post('types')
  @RequirePermission('documents.manage')
  addType(@Req() req: Request, @Body() body: unknown) {
    const input = parse(documentTypeSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      if (await tx.documentType.findFirst({ where: { tenantId, key: input.key } })) {
        throw new UnprocessableEntityException('There is already a document type with that key.');
      }
      if ((await tx.documentType.count({ where: { tenantId } })) >= MAX_TYPES) {
        throw new UnprocessableEntityException(`An organisation can have up to ${MAX_TYPES} document types.`);
      }
      const row = await tx.documentType.create({
        data: { tenantId, ...input },
        select: {
          id: true,
          key: true,
          name: true,
          requireExpiry: true,
          requireReview: true,
          requiredFields: true,
          version: true,
        },
      });
      await audit(
        tx,
        auth,
        { action: 'document.type_add', entityType: 'document_type', entityId: row.id, changes: { key: row.key } },
        req.ip,
      );
      return row;
    });
  }

  @Put('types/:id')
  @RequirePermission('documents.manage')
  changeType(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, ...input } = parse(updateDocumentTypeSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const done = await tx.documentType.updateMany({
        where: { tenantId, id, version },
        data: { ...input, version: { increment: 1 } },
      });
      if (!done.count) {
        if (!(await tx.documentType.findFirst({ where: { tenantId, id } }))) throw missingDocumentType();
        throw staleDocument();
      }
      await audit(
        tx,
        auth,
        { action: 'document.type_change', entityType: 'document_type', entityId: id, changes: { name: input.name } },
        req.ip,
      );
      return tx.documentType.findFirstOrThrow({
        where: { tenantId, id },
        select: {
          id: true,
          key: true,
          name: true,
          requireExpiry: true,
          requireReview: true,
          requiredFields: true,
          version: true,
        },
      });
    });
  }

  // Documents

  @Get()
  @RequirePermission('documents.read')
  list(
    @Req() req: Request,
    @Query('folderId') folderId?: string,
    @Query('typeId') typeId?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('due') due?: string,
  ) {
    const uuid = (value?: string) => (value && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined);
    return this.read(req, async (tx, tenantId) => {
      const soon = new Date(Date.now() + 30 * 86_400_000);
      const where: Prisma.DocumentWhereInput = {
        tenantId,
        status: status === 'archived' ? 'archived' : 'active',
        ...(folderId === 'none' ? { folderId: null } : uuid(folderId) ? { folderId } : {}),
        ...(uuid(typeId) ? { typeId } : {}),
        AND: [
          ...(q?.trim()
            ? [
                {
                  OR: [
                    { title: { contains: q.trim().slice(0, 100), mode: 'insensitive' as const } },
                    { reference: { contains: q.trim().slice(0, 100), mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
          ...(due === '1' ? [{ OR: [{ expiresOn: { lte: soon } }, { reviewOn: { lte: soon } }] }] : []),
        ],
      };
      const rows = await tx.document.findMany({
        where,
        include: listInclude,
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        take: MAX_LISTED,
      });
      const names = await namesOf(
        tx,
        tenantId,
        rows.map((row) => row.checkedOutById),
      );
      return rows.map((row) => toListItem(row, names));
    });
  }

  /** The documents linked to one record, for its own page. */
  @Get('for/:recordType/:recordId')
  @RequirePermission('documents.read')
  forRecord(
    @Req() req: Request,
    @Param('recordType') recordType: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
  ) {
    if (!(DOCUMENT_LINK_TYPES as readonly string[]).includes(recordType)) throw missingDocument();
    return this.read(req, async (tx, tenantId) => {
      await requireLinkTarget(tx, req.auth!, recordType as DocumentLinkType, recordId);
      const rows = await tx.document.findMany({
        where: { tenantId, status: 'active', links: { some: { recordType, recordId } } },
        include: listInclude,
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        take: MAX_LISTED,
      });
      const names = await namesOf(
        tx,
        tenantId,
        rows.map((row) => row.checkedOutById),
      );
      return rows.map((row) => toListItem(row, names));
    });
  }

  @Get(':id')
  @RequirePermission('documents.read')
  one(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.read(req, (tx, tenantId) => toDetail(tx, tenantId, id));
  }

  /** Looks up the folder and type a document names, and checks its details against the type's rules. */
  private async checkDetails(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: { folderId?: string | null; typeId?: string | null } & Parameters<typeof documentDetailProblems>[1],
  ) {
    if (input.folderId && !(await tx.documentFolder.findFirst({ where: { tenantId, id: input.folderId } }))) {
      throw missingFolder();
    }
    const type = input.typeId ? await tx.documentType.findFirst({ where: { tenantId, id: input.typeId } }) : null;
    if (input.typeId && !type) throw missingDocumentType();
    const problems = documentDetailProblems(type, input);
    if (problems.length) throw new UnprocessableEntityException(problems);
  }

  @Post()
  @RequirePermission('documents.manage')
  add(@Req() req: Request, @Body() body: unknown) {
    const input = parse(documentSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await this.checkDetails(tx, tenantId, input);
      const row = await tx.document.create({
        data: {
          tenantId,
          title: input.title,
          folderId: input.folderId ?? null,
          typeId: input.typeId ?? null,
          reference: input.reference,
          issuer: input.issuer,
          description: input.description,
          expiresOn: asDate(input.expiresOn),
          reviewOn: asDate(input.reviewOn),
          createdById: auth.membership!.id,
        },
        select: { id: true },
      });
      await audit(
        tx,
        auth,
        {
          action: 'document.add',
          entityType: 'document',
          entityId: row.id,
          changes: { title: input.title, type: input.typeId ?? null },
        },
        req.ip,
      );
      return toDetail(tx, tenantId, row.id);
    });
  }

  @Put(':id')
  @RequirePermission('documents.manage')
  change(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, status, ...input } = parse(updateDocumentSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const before = await loadDocument(tx, tenantId, id);
      this.assertNotHeldByOther(before.checkedOutById, auth.membership!.id);
      await this.checkDetails(tx, tenantId, input);
      const done = await tx.document.updateMany({
        where: { tenantId, id, version },
        data: {
          title: input.title,
          folderId: input.folderId ?? null,
          typeId: input.typeId ?? null,
          reference: input.reference,
          issuer: input.issuer,
          description: input.description,
          expiresOn: asDate(input.expiresOn),
          reviewOn: asDate(input.reviewOn),
          status,
          version: { increment: 1 },
        },
      });
      if (!done.count) throw staleDocument();
      await audit(
        tx,
        auth,
        {
          action:
            status === before.status ? 'document.change' : `document.${status === 'archived' ? 'archive' : 'restore'}`,
          entityType: 'document',
          entityId: id,
          changes: {
            before: { title: before.title, expiresOn: day(before.expiresOn), reviewOn: day(before.reviewOn) },
            after: { title: input.title, expiresOn: input.expiresOn ?? null, reviewOn: input.reviewOn ?? null },
          },
        },
        req.ip,
      );
      return toDetail(tx, tenantId, id);
    });
  }

  private assertNotHeldByOther(holder: string | null, me: string) {
    if (holder && holder !== me) {
      throw new UnprocessableEntityException('Someone else has this document checked out.');
    }
  }

  // Check-out and check-in

  @Post(':id/check-out')
  @RequirePermission('documents.manage')
  checkOut(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const row = await loadDocument(tx, tenantId, id);
      if (row.status === 'archived')
        throw new UnprocessableEntityException('An archived document can’t be checked out.');
      if (row.checkedOutById === auth.membership!.id) return toDetail(tx, tenantId, id);
      this.assertNotHeldByOther(row.checkedOutById, auth.membership!.id);
      await tx.document.update({
        where: { id },
        data: { checkedOutById: auth.membership!.id, checkedOutAt: new Date(), version: { increment: 1 } },
      });
      await audit(tx, auth, { action: 'document.check_out', entityType: 'document', entityId: id }, req.ip);
      return toDetail(tx, tenantId, id);
    });
  }

  /** Releases a document. The person who holds it, or someone who can manage documents when it was left behind. */
  @Post(':id/check-in')
  @RequirePermission('documents.manage')
  checkIn(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const row = await loadDocument(tx, tenantId, id);
      if (!row.checkedOutById) return toDetail(tx, tenantId, id);
      await tx.document.update({
        where: { id },
        data: { checkedOutById: null, checkedOutAt: null, version: { increment: 1 } },
      });
      await audit(
        tx,
        auth,
        {
          action: row.checkedOutById === auth.membership!.id ? 'document.check_in' : 'document.check_in_forced',
          entityType: 'document',
          entityId: id,
          changes: { heldBy: row.checkedOutById },
        },
        req.ip,
      );
      return toDetail(tx, tenantId, id);
    });
  }

  // Versions and files

  /** A new version. A file upload, so PUT: the CSRF guard allows only JSON in a POST. */
  @Put(':id/versions')
  @RequirePermission('documents.manage')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async addVersion(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    const { tenantId } = req.auth!.membership!;
    await this.files.upload(req, { type: 'document', id }, file, {
      after: async (tx, auth, row) => {
        const last = await tx.documentVersion.aggregate({
          where: { tenantId, documentId: id },
          _max: { number: true },
        });
        const number = (last._max.number ?? 0) + 1;
        if (number > DOCUMENT_VERSION_LIMIT) {
          throw new UnprocessableEntityException(`A document can have up to ${DOCUMENT_VERSION_LIMIT} versions.`);
        }
        await tx.documentVersion.create({
          data: { tenantId, documentId: id, number, attachmentId: row.id, createdById: auth.membership!.id },
        });
        await tx.document.update({ where: { id }, data: { version: { increment: 1 } } });
        await audit(
          tx,
          auth,
          { action: 'document.version_add', entityType: 'document', entityId: id, changes: { number } },
          req.ip,
        );
      },
    });
    return withTenant(this.db, tenantId, (tx) => toDetail(tx, tenantId, id));
  }

  @Put(':id/versions/:versionId')
  @RequirePermission('documents.manage')
  noteVersion(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body() body: unknown,
  ) {
    const { note } = parse(documentVersionNoteSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const done = await tx.documentVersion.updateMany({
        where: { tenantId, documentId: id, id: versionId },
        data: { note },
      });
      if (!done.count) throw missingDocument();
      await audit(
        tx,
        auth,
        { action: 'document.version_note', entityType: 'document', entityId: id, changes: { versionId } },
        req.ip,
      );
      return toDetail(tx, tenantId, id);
    });
  }

  @Get(':id/versions/:versionId/file')
  @RequirePermission('documents.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  async download(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    const { tenantId } = req.auth!.membership!;
    const version = await this.read(req, (tx) =>
      tx.documentVersion.findFirst({
        where: { tenantId, documentId: id, id: versionId },
        select: { attachmentId: true },
      }),
    );
    if (!version) throw missingDocument();
    return this.files.download(req, { type: 'document', id }, version.attachmentId);
  }

  @Get(':id/versions/:versionId/preview')
  @RequirePermission('documents.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'")
  async preview(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    const { tenantId } = req.auth!.membership!;
    const version = await this.read(req, (tx) =>
      tx.documentVersion.findFirst({
        where: { tenantId, documentId: id, id: versionId },
        select: { attachmentId: true },
      }),
    );
    if (!version) throw missingDocument();
    return this.files.download(req, { type: 'document', id }, version.attachmentId, { inline: true });
  }

  // Links

  @Post(':id/links')
  @RequirePermission('documents.manage')
  addLink(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(documentLinkSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      await loadDocument(tx, tenantId, id);
      await requireLinkTarget(tx, auth, input.recordType, input.recordId);
      if (await tx.documentLink.findFirst({ where: { tenantId, documentId: id, ...input } })) {
        return toDetail(tx, tenantId, id);
      }
      if ((await tx.documentLink.count({ where: { tenantId, documentId: id } })) >= MAX_LINKS) {
        throw new UnprocessableEntityException(`A document can be linked to up to ${MAX_LINKS} records.`);
      }
      await tx.documentLink.create({ data: { tenantId, documentId: id, ...input } });
      await audit(
        tx,
        auth,
        { action: 'document.link_add', entityType: 'document', entityId: id, changes: input },
        req.ip,
      );
      return toDetail(tx, tenantId, id);
    });
  }

  @Delete(':id/links/:linkId')
  @RequirePermission('documents.manage')
  removeLink(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return withDocumentWrite(this.db, req.auth!, 'documents.manage', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const link = await tx.documentLink.findFirst({ where: { tenantId, documentId: id, id: linkId } });
      if (!link) throw missingDocument();
      await tx.documentLink.delete({ where: { id: linkId } });
      await audit(
        tx,
        auth,
        {
          action: 'document.link_remove',
          entityType: 'document',
          entityId: id,
          changes: { recordType: link.recordType, recordId: link.recordId },
        },
        req.ip,
      );
      return toDetail(tx, tenantId, id);
    });
  }
}
