import type { Prisma, Tx } from '@fmstead/db';
import type { Hazard, RamsDetail, RamsStatus, RamsSummary, RamsVersionStatus, RamsVersionView } from '@fmstead/shared';
import { missingRams } from './safety-scope';

const dayOf = (value: Date) => value.toISOString().slice(0, 10);

/** What the list needs: no confirmations, which can grow with every person at the company. */
export const ramsListInclude = {
  contractor: { select: { id: true, name: true } },
  location: { select: { id: true, name: true } },
  versions: { orderBy: { version: 'desc' } },
} satisfies Prisma.RamsInclude;
type RamsListRow = Prisma.RamsGetPayload<{ include: typeof ramsListInclude }>;

export const ramsInclude = {
  ...ramsListInclude,
  acknowledgements: {
    orderBy: { acknowledgedAt: 'desc' },
    include: { contractor: { select: { id: true, name: true } } },
  },
} satisfies Prisma.RamsInclude;
export type RamsRow = Prisma.RamsGetPayload<{ include: typeof ramsInclude }>;
type VersionRow = RamsRow['versions'][number];

export function toVersion(row: VersionRow): RamsVersionView {
  return {
    id: row.id,
    version: row.version,
    status: row.status as RamsVersionStatus,
    activity: row.activity,
    hazards: row.hazards as unknown as Hazard[],
    methodSteps: row.methodSteps,
    ppe: row.ppe,
    emergency: row.emergency,
    validUntil: row.validUntil ? dayOf(row.validUntil) : null,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
  };
}

export function toSummary(row: RamsListRow): RamsSummary {
  const approved = row.versions.find((v) => v.version === row.approvedVersion);
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status as RamsStatus,
    contractor: row.contractor,
    location: row.location,
    latestVersion: row.latestVersion,
    approvedVersion: row.approvedVersion,
    approvedUntil: approved?.validUntil ? dayOf(approved.validUntil) : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const toDetail = (row: RamsRow): RamsDetail => ({
  ...toSummary(row),
  versions: row.versions.map(toVersion),
  acknowledgements: row.acknowledgements
    .filter((entry) => entry.version === row.approvedVersion)
    .map((entry) => ({
      version: entry.version,
      contractor: entry.contractor,
      personName: entry.personName,
      acknowledgedAt: entry.acknowledgedAt.toISOString(),
    })),
});

export async function loadRams(tx: Tx, tenantId: string, id: string): Promise<RamsRow> {
  const row = await tx.rams.findFirst({ where: { tenantId, id }, include: ramsInclude });
  if (!row) throw missingRams();
  return row;
}
