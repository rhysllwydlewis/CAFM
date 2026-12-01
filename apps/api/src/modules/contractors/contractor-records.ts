import type { Prisma, Tx } from '@fmstead/db';
import {
  CONTRACTOR_DOCUMENT_TYPES,
  daysBetween,
  documentProblems,
  documentShortName,
  documentStatus,
  WORK_ORDER_FINISHED,
  type ContractorDetail,
  type ContractorDocumentType,
  type ContractorDocumentView,
  type ContractorStatus,
  type ContractorSummary,
  type ContractorUserView,
  type DocumentRequestView,
  type SuspensionReason,
} from '@fmstead/shared';
import { missingContractor } from './contractor-scope';

const iso = (value: Date | null) => value?.toISOString() ?? null;
const dayOf = (value: Date) => value.toISOString().slice(0, 10);

export const contractorInclude = {
  _count: { select: { users: true } },
  banking: { select: { accountLast4: true } },
  documents: { select: { typeKey: true, label: true, expiresOn: true } },
} satisfies Prisma.ContractorInclude;
export type ContractorRow = Prisma.ContractorGetPayload<{ include: typeof contractorInclude }>;

/** How many open jobs each contractor has, in one query. */
export async function openJobCounts(tx: Tx, tenantId: string, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.workOrder.groupBy({
    by: ['contractorId'],
    where: { tenantId, contractorId: { in: ids }, status: { notIn: [...WORK_ORDER_FINISHED] } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.contractorId!, row._count._all]));
}

const NEVER = '9999-12-31';

/**
 * The document to watch among those a contractor must hold: of each required kind the one that lasts longest (an old
 * certificate doesn't matter once a new one is on file), then whichever of those runs out first, if it is close.
 */
function watchOf(row: ContractorRow, today: string): ContractorSummary['watch'] {
  const required = new Set(row.requiredDocuments);
  const latest = new Map<string, { label: string; on: string }>();
  for (const document of row.documents) {
    if (!required.has(document.typeKey)) continue;
    const on = document.expiresOn ? dayOf(document.expiresOn) : NEVER;
    const seen = latest.get(document.typeKey);
    if (!seen || on > seen.on) latest.set(document.typeKey, { label: document.label, on });
  }
  const next = [...latest.values()].filter((item) => item.on !== NEVER).sort((a, b) => a.on.localeCompare(b.on))[0];
  if (!next) return null;
  const status = documentStatus(next.on, today);
  return status === 'current'
    ? null
    : { label: next.label, on: next.on, daysLeft: daysBetween(today, next.on), status };
}

export function toSummary(row: ContractorRow, openJobs: number, today: string): ContractorSummary {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    status: row.status as ContractorStatus,
    suspendedReason: row.suspendedReason as SuspensionReason | null,
    trades: row.trades,
    coverage: row.coverage,
    preferred: row.preferred,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    userCount: row._count.users,
    openJobs,
    watch: watchOf(row, today),
    accreditations: [
      ...new Set(
        row.documents
          .filter(
            ({ typeKey, expiresOn }) =>
              CONTRACTOR_DOCUMENT_TYPES[typeKey as ContractorDocumentType]?.group === 'accreditation' &&
              typeKey !== 'other' &&
              documentStatus(expiresOn ? dayOf(expiresOn) : null, today) !== 'expired',
          )
          .map(({ label }) => documentShortName(label)),
      ),
    ],
    problems: documentProblems(
      row.requiredDocuments,
      row.documents.map(({ typeKey, expiresOn }) => ({ typeKey, expiresOn: expiresOn ? dayOf(expiresOn) : null })),
      today,
    ),
  };
}

export async function loadContractor(tx: Tx, tenantId: string, id: string): Promise<ContractorRow> {
  const row = await tx.contractor.findFirst({ where: { tenantId, id }, include: contractorInclude });
  if (!row) throw missingContractor();
  return row;
}

export async function toDetail(tx: Tx, row: ContractorRow, today: string): Promise<ContractorDetail> {
  const tenantId = row.tenantId;
  const [open, total, links, documents, files, requests, jobs] = await Promise.all([
    openJobCounts(tx, tenantId, [row.id]),
    tx.workOrder.count({ where: { tenantId, contractorId: row.id } }),
    tx.contractorUser.findMany({
      where: { tenantId, contractorId: row.id },
      select: { membership: { select: { id: true, status: true, account: { select: { name: true, email: true } } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    tx.contractorDocument.findMany({
      where: { tenantId, contractorId: row.id },
      orderBy: [{ typeKey: 'asc' }, { expiresOn: 'desc' }, { id: 'asc' }],
    }),
    tx.recordAttachment.groupBy({
      by: ['contractorDocumentId'],
      where: { tenantId, contractorDocument: { contractorId: row.id } },
      _count: { _all: true },
    }),
    tx.contractorDocumentRequest.findMany({
      where: { tenantId, contractorId: row.id },
      orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }],
      take: 50,
    }),
    tx.workOrder.findMany({
      where: { tenantId, contractorId: row.id },
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        fixDueAt: true,
        location: { select: { name: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 10,
    }),
  ]);
  const fileCount = new Map(files.map((entry) => [entry.contractorDocumentId!, entry._count._all]));
  const users: ContractorUserView[] = links.map(({ membership }) => ({
    membershipId: membership.id,
    name: membership.account.name,
    email: membership.account.email,
    status: membership.status,
  }));
  const documentViews: ContractorDocumentView[] = documents.map((document) => {
    const expiresOn = document.expiresOn ? dayOf(document.expiresOn) : null;
    return {
      id: document.id,
      typeKey: document.typeKey,
      label: document.label,
      group: CONTRACTOR_DOCUMENT_TYPES[document.typeKey as ContractorDocumentType]?.group ?? 'accreditation',
      reference: document.reference,
      coverMinor: document.coverMinor,
      issuedOn: document.issuedOn ? dayOf(document.issuedOn) : null,
      expiresOn,
      notes: document.notes,
      status: documentStatus(expiresOn, today),
      daysLeft: expiresOn ? daysBetween(today, expiresOn) : null,
      fileCount: fileCount.get(document.id) ?? 0,
    };
  });
  const requestViews: DocumentRequestView[] = requests.map((request) => ({
    id: request.id,
    typeKey: request.typeKey,
    label: request.label,
    note: request.note,
    dueOn: request.dueOn ? dayOf(request.dueOn) : null,
    requestedAt: request.requestedAt.toISOString(),
    fulfilledAt: iso(request.fulfilledAt),
  }));
  return {
    ...toSummary(row, open.get(row.id) ?? 0, today),
    address: row.address,
    companyNumber: row.companyNumber,
    vatNumber: row.vatNumber,
    rateDayMinor: row.rateDayMinor,
    rateOutOfHoursMinor: row.rateOutOfHoursMinor,
    currency: row.currency,
    paymentTermsDays: row.paymentTermsDays,
    notes: row.notes,
    approvedAt: iso(row.approvedAt),
    suspendedAt: iso(row.suspendedAt),
    version: row.version,
    users,
    hasBanking: row.banking !== null,
    totalJobs: total,
    requiredDocuments: row.requiredDocuments,
    jobs: jobs.map((job) => ({
      id: job.id,
      number: job.number,
      title: job.title,
      location: job.location.name,
      status: job.status,
      fixDueAt: iso(job.fixDueAt),
    })),
    documents: documentViews,
    requests: requestViews,
  };
}
