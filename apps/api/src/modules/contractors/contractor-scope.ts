import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';

/**
 * Serialises contractor writes for the organisation and rechecks the member's access and permission inside the
 * transaction, so a role change a moment ago is honoured.
 */
export function withContractorWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'contractors:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'contractors', permission);
    return fn(tx, { ...auth, membership: member, access });
  });
}

export const missingContractor = () =>
  new NotFoundException({ code: 'contractor_not_found', message: 'Contractor not found.' });
export const staleContractor = () =>
  new ConflictException({
    code: 'stale_contractor',
    message: 'This contractor has changed. Refresh it and try again.',
  });
