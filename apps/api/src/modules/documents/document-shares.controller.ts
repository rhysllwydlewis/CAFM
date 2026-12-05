import {
  Body,
  Controller,
  Delete,
  Get,
  GoneException,
  Header,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { hashToken, newToken, withTenant, type Tx } from '@fmstead/db';
import {
  DOCUMENT_SHARE_LIMIT,
  documentShareSchema,
  resolveEntitlements,
  type DocumentShareItem,
  type SharedDocument,
} from '@fmstead/shared';
import { audit } from '../../core/audit';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { PrismaService } from '../../core/prisma.service';
import { parse } from '../../core/validation';
import { AttachmentsService } from '../attachments/attachments.service';
import { namesOf } from './document-records';
import { assertLibraryAccess, missingDocument, withDocumentWrite } from './document-scope';

const DAY_MS = 86_400_000;

const stateOf = (row: { expiresAt: Date; revokedAt: Date | null }): DocumentShareItem['state'] =>
  row.revokedAt ? 'revoked' : row.expiresAt <= new Date() ? 'expired' : 'active';

async function listShares(tx: Tx, tenantId: string, documentId: string): Promise<DocumentShareItem[]> {
  // Live links are never cut off by the history cap, so staff can always find and withdraw them.
  const [live, history] = await Promise.all([
    tx.documentShare.findMany({
      where: { tenantId, documentId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    tx.documentShare.findMany({
      where: { tenantId, documentId, OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: new Date() } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
  ]);
  const rows = [...live, ...history].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
  );
  const names = await namesOf(
    tx,
    tenantId,
    rows.map((row) => row.createdById),
  );
  return rows.map((row) => ({
    id: row.id,
    recipient: row.recipient,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    state: stateOf(row),
    downloadCount: row.downloadCount,
    lastDownloadAt: row.lastDownloadAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdById ? (names.get(row.createdById) ?? 'Someone') : null,
  }));
}

/** Staff side of external sharing: make a link for a document, see who has one, and withdraw it. */
@Controller('documents/:id/shares')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('documents')
export class DocumentSharesController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @RequirePermission('documents.share')
  list(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId } = req.auth!.membership!;
    return withTenant(this.db, tenantId, async (tx) => {
      assertLibraryAccess(req.auth!);
      if (!(await tx.document.findFirst({ where: { tenantId, id }, select: { id: true } }))) throw missingDocument();
      return listShares(tx, tenantId, id);
    });
  }

  /** The link is returned once, here. Only its hash is kept, so nobody can be shown it again. */
  @Post()
  @RequirePermission('documents.share')
  create(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(documentShareSchema, body);
    return withDocumentWrite(this.db, req.auth!, 'documents.share', async (tx, auth) => {
      const { tenantId, id: memberId } = auth.membership!;
      const doc = await tx.document.findFirst({
        where: { tenantId, id },
        select: { status: true, _count: { select: { versions: true } } },
      });
      if (!doc) throw missingDocument();
      if (doc.status !== 'active') throw new UnprocessableEntityException('Restore this document before sharing it.');
      if (!doc._count.versions) throw new UnprocessableEntityException('Add a file before sharing this document.');
      const live = await tx.documentShare.count({
        where: { tenantId, documentId: id, revokedAt: null, expiresAt: { gt: new Date() } },
      });
      if (live >= DOCUMENT_SHARE_LIMIT) {
        throw new UnprocessableEntityException(
          `A document can have up to ${DOCUMENT_SHARE_LIMIT} live links. Withdraw one first.`,
        );
      }
      const { token, tokenHash } = newToken();
      const expiresAt = new Date(Date.now() + input.expiresInDays * DAY_MS);
      const row = await tx.documentShare.create({
        data: { tenantId, documentId: id, recipient: input.recipient, tokenHash, expiresAt, createdById: memberId },
      });
      await audit(
        tx,
        auth,
        {
          action: 'document.share_add',
          entityType: 'document',
          entityId: id,
          changes: { shareId: row.id, recipient: input.recipient, expiresAt: expiresAt.toISOString() },
        },
        req.ip,
      );
      const shares = await listShares(tx, tenantId, id);
      return { token, share: shares.find((share) => share.id === row.id)!, shares };
    });
  }

  @Delete(':shareId')
  @RequirePermission('documents.share')
  revoke(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return withDocumentWrite(this.db, req.auth!, 'documents.share', async (tx, auth) => {
      const { tenantId } = auth.membership!;
      const share = await tx.documentShare.findFirst({ where: { tenantId, documentId: id, id: shareId } });
      if (!share) throw missingDocument();
      if (!share.revokedAt) {
        await tx.documentShare.update({ where: { id: shareId }, data: { revokedAt: new Date() } });
        await audit(
          tx,
          auth,
          {
            action: 'document.share_revoke',
            entityType: 'document',
            entityId: id,
            changes: { shareId, recipient: share.recipient },
          },
          req.ip,
        );
      }
      return listShares(tx, tenantId, id);
    });
  }
}

const unknownLink = () => new NotFoundException({ code: 'link_not_found', message: 'This link isn’t valid.' });
const goneLink = () =>
  new GoneException({ code: 'link_unusable', message: 'This link has expired or been withdrawn. Ask for a new one.' });

/**
 * The page and download someone outside the organisation opens from the link. There is no session: the token is the
 * only key, it is stored as a hash, and it opens one document's current file until it expires or is withdrawn.
 */
@Controller('shared-documents')
export class SharedDocumentsController {
  constructor(
    private readonly db: PrismaService,
    private readonly files: AttachmentsService,
  ) {}

  private async locate(token: string): Promise<{ id: string; tenantId: string }> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw unknownLink();
    const [found] = await this.db.$queryRaw<
      { id: string; tenant_id: string }[]
    >`SELECT id, tenant_id FROM find_document_share(${hashToken(token)})`;
    if (!found) throw unknownLink();
    return { id: found.id, tenantId: found.tenant_id };
  }

  /** The link, its document's current file and the organisation, checked as usable now. */
  private async open(tx: Tx, id: string, tenantId: string) {
    const share = await tx.documentShare.findUniqueOrThrow({
      where: { id },
      include: {
        tenant: { select: { name: true, status: true, plan: true, entitlements: true } },
        document: {
          select: {
            title: true,
            status: true,
            versions: {
              orderBy: { number: 'desc' },
              take: 1,
              select: {
                attachmentId: true,
                attachment: { select: { filename: true, mediaType: true, byteLength: true } },
              },
            },
          },
        },
      },
    });
    const { tenant, document } = share;
    const version = document.versions[0];
    if (
      tenant.status !== 'active' ||
      !resolveEntitlements(tenant.plan, tenant.entitlements).features.includes('documents') ||
      document.status !== 'active' ||
      !version
    ) {
      throw unknownLink();
    }
    if (share.revokedAt || share.expiresAt <= new Date()) throw goneLink();
    return { share, tenantId, title: document.title, tenantName: tenant.name, version };
  }

  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  async view(@Param('token') token: string): Promise<SharedDocument> {
    const { id, tenantId } = await this.locate(token);
    return withTenant(this.db, tenantId, async (tx) => {
      const opened = await this.open(tx, id, tenantId);
      const { attachment } = opened.version;
      return {
        title: opened.title,
        filename: attachment.filename,
        mediaType: attachment.mediaType,
        byteLength: attachment.byteLength,
        organisationName: opened.tenantName,
        expiresAt: opened.share.expiresAt.toISOString(),
      };
    });
  }

  @Get(':token/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  async download(@Param('token') token: string) {
    const { id, tenantId } = await this.locate(token);
    const attachmentId = await withTenant(this.db, tenantId, async (tx) => {
      const opened = await this.open(tx, id, tenantId);
      await tx.documentShare.update({
        where: { id },
        data: { downloadCount: { increment: 1 }, lastDownloadAt: new Date() },
      });
      return opened.version.attachmentId;
    });
    return this.files.downloadForShare(tenantId, attachmentId);
  }
}
