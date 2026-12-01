import type { Prisma, Tx } from '@fmstead/db';
import {
  WORK_ORDER_FINISHED,
  type ContractorDetail,
  type ContractorStatus,
  type ContractorSummary,
  type ContractorUserView,
  type SuspensionReason,
} from '@fmstead/shared';
import { missingContractor } from './contractor-scope';

const iso = (value: Date | null) => value?.toISOString() ?? null;

export const contractorInclude = {
  _count: { select: { users: true } },
  banking: { select: { accountLast4: true } },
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

export function toSummary(row: ContractorRow, openJobs: number): ContractorSummary {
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
  };
}

export async function loadContractor(tx: Tx, tenantId: string, id: string): Promise<ContractorRow> {
  const row = await tx.contractor.findFirst({ where: { tenantId, id }, include: contractorInclude });
  if (!row) throw missingContractor();
  return row;
}

export async function toDetail(tx: Tx, row: ContractorRow): Promise<ContractorDetail> {
  const tenantId = row.tenantId;
  const [open, total, links] = await Promise.all([
    openJobCounts(tx, tenantId, [row.id]),
    tx.workOrder.count({ where: { tenantId, contractorId: row.id } }),
    tx.contractorUser.findMany({
      where: { tenantId, contractorId: row.id },
      select: { membership: { select: { id: true, status: true, account: { select: { name: true, email: true } } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const users: ContractorUserView[] = links.map(({ membership }) => ({
    membershipId: membership.id,
    name: membership.account.name,
    email: membership.account.email,
    status: membership.status,
  }));
  return {
    ...toSummary(row, open.get(row.id) ?? 0),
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
  };
}
