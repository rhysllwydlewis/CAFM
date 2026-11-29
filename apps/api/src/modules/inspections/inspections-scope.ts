import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { withTenant, type Prisma, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';
import { dataScope, visibleMembers } from '../../core/data-scope';
import { locationScope } from '../locations/location-tree';

/**
 * An inspection is visible when its location is. Someone whose role is limited to their own records (or their
 * team's) sees only the inspections assigned to them (or their team), as for work orders (doc 03).
 */
export function inspectionScope(auth: AuthContext): Prisma.InspectionWhereInput {
  return {
    tenantId: auth.membership!.tenantId,
    location: locationScope(auth),
    ...(dataScope(auth) === 'all' ? {} : { assignee: visibleMembers(auth) }),
  };
}

/**
 * An action is visible when its inspection's location is. Someone limited to their own records (or their team's)
 * sees the actions on inspections given to them and the actions given to them, even on another person's inspection.
 */
export function actionScope(auth: AuthContext): Prisma.InspectionActionWhereInput {
  const { tenantId } = auth.membership!;
  const { assignee, ...rest } = inspectionScope(auth);
  return {
    tenantId,
    inspection: rest,
    ...(assignee ? { OR: [{ assignee }, { inspection: { assignee } }] } : {}),
  };
}

/**
 * Serialises inspection writes for the organisation and rechecks the member's access and permission inside the
 * transaction. Which places a person can inspect is checked per record with `visibleLocation`.
 */
export function withInspectionWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'inspections:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'compliance', permission);
    return fn(tx, { ...auth, membership: member, access });
  });
}

/** A location this person can see, or 404. */
export async function visibleLocation(tx: Tx, auth: AuthContext, id: string) {
  const row = await tx.location.findFirst({ where: { ...locationScope(auth), id }, select: { id: true, name: true } });
  if (!row) throw new NotFoundException({ code: 'location_not_found', message: 'Location not found.' });
  return row;
}

export const missingTemplate = () =>
  new NotFoundException({ code: 'inspection_template_not_found', message: 'Inspection form not found.' });
export const missingInspection = () =>
  new NotFoundException({ code: 'inspection_not_found', message: 'Inspection not found.' });
export const staleRecord = (what: string) =>
  new ConflictException({
    code: 'stale_inspection',
    message: `This ${what} has changed. Refresh it and try again.`,
  });

/** Whether this member's role lets them carry out inspections. */
export async function canPerform(tx: Tx, tenantId: string, memberId: string): Promise<boolean> {
  const member = await tx.membership.findFirst({
    where: { tenantId, id: memberId, status: 'active' },
    select: { role: true },
  });
  if (!member) return false;
  const role = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key: member.role } } });
  return !!role?.permissions.includes('inspections.perform');
}
