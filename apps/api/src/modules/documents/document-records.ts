import { NotFoundException } from '@nestjs/common';
import type { Prisma, Tx } from '@fmstead/db';
import {
  documentDateState,
  localDate,
  UK_TIME_ZONE,
  type DocumentDetail,
  type DocumentLinkItem,
  type DocumentLinkType,
  type DocumentListItem,
} from '@fmstead/shared';
import type { AuthContext } from '../../core/session';
import { requireVisibleAsset } from '../assets/asset-scope';
import { requestScope } from '../helpdesk/request-scope';
import { getWorkOrder } from '../work-orders/work-order-records';
import { missingDocument } from './document-scope';

export const today = () => localDate(new Date(), UK_TIME_ZONE);
export const asDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00Z`) : null);
const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

export const listInclude = {
  type: { select: { name: true } },
  versions: {
    orderBy: { number: 'desc' },
    take: 1,
    select: { attachment: { select: { filename: true } } },
  },
  _count: { select: { versions: true } },
} satisfies Prisma.DocumentInclude;
type ListRow = Prisma.DocumentGetPayload<{ include: typeof listInclude }>;

/** The names of the people who hold or added things, looked up once for a page of documents. */
export async function namesOf(tx: Tx, tenantId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const rows = await tx.membership.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, account: { select: { name: true } } },
  });
  return new Map(rows.map((row) => [row.id, row.account.name]));
}

export function toListItem(row: ListRow, names: Map<string, string>): DocumentListItem {
  const now = today();
  const expiresOn = day(row.expiresOn);
  const reviewOn = day(row.reviewOn);
  return {
    id: row.id,
    title: row.title,
    folderId: row.folderId,
    typeId: row.typeId,
    typeName: row.type?.name ?? null,
    reference: row.reference,
    status: row.status as 'active' | 'archived',
    expiresOn,
    reviewOn,
    expiry: documentDateState(expiresOn, now),
    review: documentDateState(reviewOn, now),
    checkedOutByName: row.checkedOutById ? (names.get(row.checkedOutById) ?? 'Someone') : null,
    versionCount: row._count.versions,
    currentFilename: row.versions[0]?.attachment.filename ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function loadDocument(tx: Tx, tenantId: string, id: string) {
  const row = await tx.document.findFirst({ where: { tenantId, id }, include: listInclude });
  if (!row) throw missingDocument();
  return row;
}

export async function toDetail(tx: Tx, tenantId: string, id: string): Promise<DocumentDetail> {
  const row = await loadDocument(tx, tenantId, id);
  const [versions, links] = await Promise.all([
    tx.documentVersion.findMany({
      where: { tenantId, documentId: id },
      orderBy: { number: 'desc' },
      include: { attachment: { select: { filename: true, mediaType: true, byteLength: true } } },
    }),
    tx.documentLink.findMany({ where: { tenantId, documentId: id }, orderBy: { createdAt: 'asc' } }),
  ]);
  const names = await namesOf(tx, tenantId, [row.checkedOutById, ...versions.map((v) => v.createdById)]);
  const labels = await linkLabels(tx, tenantId, links);
  return {
    ...toListItem(row, names),
    issuer: row.issuer,
    description: row.description,
    checkedOutById: row.checkedOutById,
    checkedOutAt: row.checkedOutAt?.toISOString() ?? null,
    version: row.version,
    versions: versions.map((v) => ({
      id: v.id,
      number: v.number,
      attachmentId: v.attachmentId,
      filename: v.attachment.filename,
      mediaType: v.attachment.mediaType,
      byteLength: v.attachment.byteLength,
      note: v.note,
      createdAt: v.createdAt.toISOString(),
      createdByName: v.createdById ? (names.get(v.createdById) ?? null) : null,
    })),
    links: links.map((link) => ({
      id: link.id,
      recordType: link.recordType as DocumentLinkType,
      recordId: link.recordId,
      label: labels.get(link.recordType + ':' + link.recordId) ?? null,
    })),
  };
}

type Linkable = { recordType: string; recordId: string };

/** "AST-00214 Boiler 1" style labels for what a document is linked to. A record that has gone has no label. */
async function linkLabels(tx: Tx, tenantId: string, links: Linkable[]) {
  const ids = (type: DocumentLinkType) => links.filter((l) => l.recordType === type).map((l) => l.recordId);
  const where = (type: DocumentLinkType) => ({ tenantId, id: { in: ids(type) } });
  const [assets, locations, contracts, contractors, jobs, requests] = await Promise.all([
    tx.asset.findMany({ where: where('asset'), select: { id: true, number: true, name: true } }),
    tx.location.findMany({ where: where('location'), select: { id: true, name: true } }),
    tx.contract.findMany({ where: where('contract'), select: { id: true, number: true, name: true } }),
    tx.contractor.findMany({ where: where('contractor'), select: { id: true, number: true, name: true } }),
    tx.workOrder.findMany({ where: where('work_order'), select: { id: true, number: true, title: true } }),
    tx.serviceRequest.findMany({ where: where('request'), select: { id: true, number: true, title: true } }),
  ]);
  const labels = new Map<string, string>();
  for (const a of assets) labels.set(`asset:${a.id}`, `${a.number} ${a.name}`);
  for (const l of locations) labels.set(`location:${l.id}`, l.name);
  for (const c of contracts) labels.set(`contract:${c.id}`, `${c.number} ${c.name}`);
  for (const c of contractors) labels.set(`contractor:${c.id}`, `${c.number} ${c.name}`);
  for (const j of jobs) labels.set(`work_order:${j.id}`, `${j.number} ${j.title}`);
  for (const r of requests) labels.set(`request:${r.id}`, `${r.number} ${r.title}`);
  return labels;
}

/** Checks a record exists, and that the person may see it, before a document is linked to it. */
export async function requireLinkTarget(tx: Tx, auth: AuthContext, type: DocumentLinkType, id: string) {
  const { tenantId } = auth.membership!;
  const found = async () => {
    if (type === 'asset') return !!(await requireVisibleAsset(tx, auth, id));
    if (type === 'work_order') return !!(await getWorkOrder(tx, auth, id));
    if (type === 'request')
      return !!(await tx.serviceRequest.findFirst({ where: { ...requestScope(auth, false), id } }));
    const model = { location: tx.location, contract: tx.contract, contractor: tx.contractor }[type];
    return !!(await (model as typeof tx.location).findFirst({ where: { tenantId, id }, select: { id: true } }));
  };
  const ok = await found().catch((error: unknown) => {
    if (error instanceof NotFoundException) return false;
    throw error;
  });
  if (!ok) throw new NotFoundException({ code: 'link_target_not_found', message: 'That record was not found.' });
}

export type { DocumentLinkItem };
