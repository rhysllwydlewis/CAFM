import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { hasAllLocationAccess, withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';

/**
 * Contracts belong to the organisation, not to a place. So they are for people who can see every site: someone limited
 * to some sites would see (and could change) a contract covering places they cannot.
 */
export function assertOrganisationWide(auth: AuthContext) {
  if (!hasAllLocationAccess(auth.membership!, auth.access?.scope)) {
    throw new ForbiddenException({
      code: 'organisation_wide_access_required',
      message: 'Contracts are for people who can see every site.',
    });
  }
}

/**
 * Serialises contract writes for the organisation and rechecks the member's access and permission inside the
 * transaction, so a role change a moment ago is honoured.
 */
export function withContractWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'contracts:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'contracts', permission);
    const current = { ...auth, membership: member, access };
    assertOrganisationWide(current);
    return fn(tx, current);
  });
}

export const missingContract = () =>
  new NotFoundException({ code: 'contract_not_found', message: 'Contract not found.' });
export const missingDate = () => new NotFoundException({ code: 'contract_date_not_found', message: 'Date not found.' });
export const staleContract = () =>
  new ConflictException({
    code: 'stale_contract',
    message: 'This contract has changed. Refresh it and try again.',
  });
