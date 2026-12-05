import type { Prisma, Tx } from '@fmstead/db';
import {
  LIVE_PERMIT_STATUSES,
  type IsolationState,
  type PermitConflict,
  type PermitDetail,
  type PermitIsolationView,
  type PermitStatus,
  type PermitSummary,
  type PermitType,
} from '@fmstead/shared';
import { missingPermit } from './safety-scope';

export const permitInclude = {
  location: { select: { id: true, name: true } },
  contractor: { select: { id: true, name: true } },
  workOrder: { select: { id: true, number: true } },
  rams: { select: { id: true, number: true, title: true } },
  isolations: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PermitInclude;
export type PermitRow = Prisma.PermitGetPayload<{ include: typeof permitInclude }>;

const LIVE = new Set<string>(['issued', 'accepted', 'suspended']);

export function toIsolation(row: PermitRow['isolations'][number]): PermitIsolationView {
  return {
    id: row.id,
    ref: row.ref,
    description: row.description,
    lockNumber: row.lockNumber,
    tagNumber: row.tagNumber,
    state: row.state as IsolationState,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    restoredAt: row.restoredAt?.toISOString() ?? null,
  };
}

export function toPermitSummary(row: PermitRow, now = new Date()): PermitSummary {
  return {
    id: row.id,
    number: row.number,
    type: row.type as PermitType,
    title: row.title,
    status: row.status as PermitStatus,
    location: row.location,
    contractor: row.contractor,
    workOrder: row.workOrder,
    rams: row.rams,
    receiverName: row.receiverName,
    validFrom: row.validFrom.toISOString(),
    validUntil: row.validUntil.toISOString(),
    expired: LIVE.has(row.status) && row.validUntil.getTime() <= now.getTime(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const fireWatchEnd = (row: { completedAt: Date | null; fireWatchMinutes: number | null }) =>
  row.completedAt && row.fireWatchMinutes != null
    ? new Date(row.completedAt.getTime() + row.fireWatchMinutes * 60_000)
    : null;

export function toPermitDetail(row: PermitRow, conflicts: PermitConflict[], now = new Date()): PermitDetail {
  return {
    ...toPermitSummary(row, now),
    scope: row.scope,
    controls: row.controls,
    fireWatchMinutes: row.fireWatchMinutes,
    fireWatchEndsAt: fireWatchEnd(row)?.toISOString() ?? null,
    statusNote: row.statusNote,
    requestedAt: row.createdAt.toISOString(),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    issuedAt: row.issuedAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    isolations: row.isolations.map(toIsolation),
    conflicts,
  };
}

export async function loadPermit(tx: Tx, tenantId: string, id: string): Promise<PermitRow> {
  const row = await tx.permit.findFirst({ where: { tenantId, id }, include: permitInclude });
  if (!row) throw missingPermit();
  return row;
}

/** Other permits at the same place whose time overlaps and that still hold it. */
export async function findConflicts(
  tx: Tx,
  tenantId: string,
  permit: { id: string; locationId: string; validFrom: Date; validUntil: Date },
): Promise<PermitConflict[]> {
  const rows = await tx.permit.findMany({
    where: {
      tenantId,
      id: { not: permit.id },
      locationId: permit.locationId,
      status: { in: [...LIVE_PERMIT_STATUSES] },
      validFrom: { lt: permit.validUntil },
      validUntil: { gt: permit.validFrom },
    },
    orderBy: { validFrom: 'asc' },
    take: 20,
  });
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    type: row.type as PermitType,
    status: row.status as PermitStatus,
    validFrom: row.validFrom.toISOString(),
    validUntil: row.validUntil.toISOString(),
  }));
}

export async function detailOf(tx: Tx, tenantId: string, id: string): Promise<PermitDetail> {
  const row = await loadPermit(tx, tenantId, id);
  // A requested permit is checked too, so the approver sees a clash before approving.
  const checked = row.status === 'requested' || (LIVE_PERMIT_STATUSES as readonly string[]).includes(row.status);
  return toPermitDetail(row, checked ? await findConflicts(tx, tenantId, row) : []);
}
