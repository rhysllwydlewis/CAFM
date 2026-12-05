import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma, Tx } from '@fmstead/db';
import type { SiteAccessRuleView, SiteInductionView, SiteVisitView } from '@fmstead/shared';
import type { AuthContext } from '../../core/session';
import { locationScope } from '../locations/location-tree';

export const visitInclude = {
  location: { select: { name: true } },
  contractor: { select: { name: true } },
  membership: { select: { account: { select: { name: true } } } },
} satisfies Prisma.SiteVisitInclude;
export type VisitRow = Prisma.SiteVisitGetPayload<{ include: typeof visitInclude }>;

export const inductionInclude = {
  location: { select: { name: true } },
  contractor: { select: { name: true } },
  membership: { select: { account: { select: { name: true } } } },
} satisfies Prisma.SiteInductionInclude;
export type InductionRow = Prisma.SiteInductionGetPayload<{ include: typeof inductionInclude }>;

export function toVisit(row: VisitRow): SiteVisitView {
  return {
    id: row.id,
    locationId: row.locationId,
    locationName: row.location.name,
    contractorId: row.contractorId,
    contractorName: row.contractor.name,
    membershipId: row.membershipId,
    personName: row.membership.account.name,
    signedInAt: row.signedInAt.toISOString(),
    signedOutAt: row.signedOutAt?.toISOString() ?? null,
    inDistanceM: row.inDistanceM,
    outDistanceM: row.outDistanceM,
  };
}

export function toInduction(row: InductionRow): SiteInductionView {
  return {
    id: row.id,
    locationId: row.locationId,
    locationName: row.location.name,
    contractorId: row.contractorId,
    contractorName: row.contractor.name,
    membershipId: row.membershipId,
    personName: row.membership.account.name,
    completedAt: row.completedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    note: row.note,
  };
}

export const toRule = (row: {
  locationId: string;
  latitude: number;
  longitude: number;
  radiusMetres: number;
  inductionRequired: boolean;
  inductionValidDays: number | null;
  version: number;
}): SiteAccessRuleView => ({
  locationId: row.locationId,
  latitude: row.latitude,
  longitude: row.longitude,
  radiusMetres: row.radiusMetres,
  inductionRequired: row.inductionRequired,
  inductionValidDays: row.inductionValidDays,
  version: row.version,
});

export const missingSite = () => new NotFoundException({ code: 'site_not_found', message: 'Site not found.' });
export const missingInduction = () =>
  new NotFoundException({ code: 'site_induction_not_found', message: 'Induction not found.' });
export const missingVisit = () => new NotFoundException({ code: 'site_visit_not_found', message: 'Visit not found.' });

/** A site is a location of kind "site". Anything else, or another organisation's, doesn't exist here. */
export async function loadSite(tx: Tx, tenantId: string, locationId: string, staff?: AuthContext) {
  const site = await tx.location.findFirst({
    // Staff are limited to the sites their role's data scope and grants allow; contractors pass no `staff`.
    where: { tenantId, id: locationId, kind: 'site', ...(staff ? locationScope(staff) : {}) },
    select: { id: true, name: true },
  });
  if (!site) throw missingSite();
  return site;
}

/** The company the signed-in contractor works for. Anyone who isn't tied to a company is refused. */
export async function myCompany(tx: Tx, auth: AuthContext) {
  const { tenantId, id } = auth.membership!;
  const link = await tx.contractorUser.findFirst({
    where: { tenantId, membershipId: id },
    select: { contractorId: true, contractor: { select: { status: true } } },
  });
  if (!link) {
    throw new ForbiddenException({
      code: 'not_a_contractor',
      message: 'Your account isn’t linked to a contractor company.',
    });
  }
  return { contractorId: link.contractorId, status: link.contractor.status };
}

/** Whether the person holds an induction for the site that hasn't run out. */
export async function hasCurrentInduction(
  tx: Tx,
  tenantId: string,
  locationId: string,
  membershipId: string,
  at: Date,
) {
  const count = await tx.siteInduction.count({
    where: { tenantId, locationId, membershipId, OR: [{ expiresAt: null }, { expiresAt: { gt: at } }] },
  });
  return count > 0;
}
