import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';
import { locationScope } from '../locations/location-tree';

/**
 * Serialises compliance writes for the organisation (so two people can't both add the same requirement) and rechecks
 * the member's access and permission inside the transaction. Which places a person can change is checked per record
 * with `visibleLocation`.
 */
export function withComplianceWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'compliance:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'compliance_basic', permission);
    return fn(tx, { ...auth, membership: member, access });
  });
}

/** A location this person can see, or 404. Writes use it too, so people limited to some sites can't touch others. */
export async function visibleLocation(tx: Tx, auth: AuthContext, id: string) {
  const row = await tx.location.findFirst({ where: { ...locationScope(auth), id }, select: { id: true, name: true } });
  if (!row) throw new NotFoundException({ code: 'location_not_found', message: 'Location not found.' });
  return row;
}

export const missingType = () =>
  new NotFoundException({ code: 'compliance_type_not_found', message: 'Compliance type not found.' });
export const missingRequirement = () =>
  new NotFoundException({ code: 'compliance_requirement_not_found', message: 'Compliance requirement not found.' });
export const missingRemedial = () =>
  new NotFoundException({ code: 'compliance_remedial_not_found', message: 'Remedial action not found.' });
export const staleRecord = (what: string) =>
  new ConflictException({
    code: 'stale_compliance',
    message: `This ${what} has changed. Refresh it and try again.`,
  });
