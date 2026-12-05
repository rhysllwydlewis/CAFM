import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';

/**
 * Serialises safety writes for the organisation and rechecks the member's access and permission inside the
 * transaction, so a role change a moment ago is honoured and two people can't decide one RAMS at once.
 */
export function withSafetyWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'safety:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'health_safety', permission);
    return fn(tx, { ...auth, membership: member, access });
  });
}

export const missingRams = () => new NotFoundException({ code: 'rams_not_found', message: 'RAMS not found.' });
export const ramsConflict = (message: string) => new ConflictException({ code: 'rams_state', message });

export const missingPermit = () => new NotFoundException({ code: 'permit_not_found', message: 'Permit not found.' });
export const permitConflict = (message: string) => new ConflictException({ code: 'permit_state', message });
