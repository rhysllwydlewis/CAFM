import { PPM_TIME_ZONE, type Prisma, type Tx } from '@fmstead/db';
import {
  complianceStatus,
  daysBetween,
  localDate,
  REMEDIAL_OPEN,
  type ComplianceAppliesTo,
  type ComplianceCertificateRecord,
  type ComplianceJurisdiction,
  type ComplianceRemedialRecord,
  type ComplianceRequirementDetail,
  type ComplianceRequirementRecord,
  type ComplianceResult,
  type ComplianceResultScheme,
  type ComplianceTypeRecord,
  type RemedialSeverity,
  type RemedialStatus,
} from '@fmstead/shared';
import type { AuthContext } from '../../core/session';
import { assetScope } from '../assets/asset-scope';
import { locationScope } from '../locations/location-tree';

const dayOf = (value: Date) => value.toISOString().slice(0, 10);
export const today = () => localDate(new Date(), PPM_TIME_ZONE);

export function toType(row: Prisma.ComplianceTypeGetPayload<object>, requirements: number): ComplianceTypeRecord {
  return {
    id: row.id,
    name: row.name,
    discipline: row.discipline,
    legislation: row.legislation,
    guidance: row.guidance,
    jurisdictions: row.jurisdictions as ComplianceJurisdiction[],
    appliesTo: row.appliesTo as ComplianceAppliesTo,
    frequencyMonths: row.frequencyMonths,
    warnDays: row.warnDays,
    resultScheme: row.resultScheme as ComplianceResultScheme,
    evidenceNote: row.evidenceNote,
    builtin: row.builtin,
    templateKey: row.templateKey,
    active: row.active,
    version: row.version,
    requirements,
  };
}

type CertificateRow = Prisma.ComplianceCertificateGetPayload<{ include: typeof certificateInclude }>;

export function toCertificate(row: CertificateRow): ComplianceCertificateRecord {
  return {
    id: row.id,
    reference: row.reference,
    issuedOn: dayOf(row.issuedOn),
    expiresOn: row.expiresOn ? dayOf(row.expiresOn) : null,
    result: row.result as ComplianceResult,
    issuedBy: row.issuedBy,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    fileCount: row._count.files,
  };
}

export function toRemedial(row: Prisma.ComplianceRemedialGetPayload<object>, now = today()): ComplianceRemedialRecord {
  const open = REMEDIAL_OPEN.includes(row.status as RemedialStatus);
  return {
    id: row.id,
    requirementId: row.requirementId,
    certificateId: row.certificateId,
    title: row.title,
    description: row.description,
    severity: row.severity as RemedialSeverity,
    dueOn: dayOf(row.dueOn),
    status: row.status as RemedialStatus,
    overdue: open && daysBetween(now, dayOf(row.dueOn)) < 0,
    closedAt: row.closedAt?.toISOString() ?? null,
    closedNote: row.closedNote,
    version: row.version,
  };
}

export const certificateInclude = { _count: { select: { files: true } } } satisfies Prisma.ComplianceCertificateInclude;

export const requirementInclude = {
  type: true,
  location: { select: { id: true, name: true } },
  asset: { select: { id: true, number: true, name: true } },
  responsible: { select: { id: true, account: { select: { name: true } } } },
  certificates: { include: certificateInclude, orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }] },
  remedials: { orderBy: [{ dueOn: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ComplianceRequirementInclude;

type RequirementRow = Prisma.ComplianceRequirementGetPayload<{ include: typeof requirementInclude }>;

export function toRequirement(row: RequirementRow, now = today()): ComplianceRequirementRecord {
  const latest = row.certificates[0] ? toCertificate(row.certificates[0]) : null;
  const openRemedials = row.remedials.filter((r) => REMEDIAL_OPEN.includes(r.status as RemedialStatus)).length;
  const state = complianceStatus(
    {
      notApplicable: row.notApplicable,
      firstDueOn: row.firstDueOn ? dayOf(row.firstDueOn) : null,
      frequencyMonths: row.type.frequencyMonths,
      warnDays: row.type.warnDays,
      latest: latest && { issuedOn: latest.issuedOn, expiresOn: latest.expiresOn, result: latest.result },
      openRemedials,
    },
    now,
  );
  return {
    id: row.id,
    type: {
      id: row.type.id,
      name: row.type.name,
      discipline: row.type.discipline,
      legislation: row.type.legislation,
      resultScheme: row.type.resultScheme as ComplianceResultScheme,
    },
    location: row.location,
    asset: row.asset,
    responsible: row.responsible ? { id: row.responsible.id, name: row.responsible.account.name } : null,
    contractorName: row.contractorName,
    notApplicable: row.notApplicable,
    notApplicableWhy: row.notApplicableWhy,
    firstDueOn: row.firstDueOn ? dayOf(row.firstDueOn) : null,
    notes: row.notes,
    status: state.status,
    statusReason: state.reason,
    dueOn: state.dueOn,
    latestCertificate: latest,
    openRemedials,
    version: row.version,
  };
}

export function toRequirementDetail(row: RequirementRow, now = today()): ComplianceRequirementDetail {
  return {
    ...toRequirement(row, now),
    certificates: row.certificates.map(toCertificate),
    remedials: row.remedials.map((r) => toRemedial(r, now)),
  };
}

/** Requirements in places the person can see (and, for an asset, an asset they can see). */
export function requirementScope(auth: AuthContext): Prisma.ComplianceRequirementWhereInput {
  return {
    tenantId: auth.membership!.tenantId,
    location: locationScope(auth),
    OR: [{ assetId: null }, { asset: assetScope(auth) }],
  };
}

export async function loadRequirement(tx: Tx, auth: AuthContext, id: string) {
  return tx.complianceRequirement.findFirst({
    where: { ...requirementScope(auth), id },
    include: requirementInclude,
  });
}
