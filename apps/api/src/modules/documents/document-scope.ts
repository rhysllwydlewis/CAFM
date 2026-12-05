import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { hasAllLocationAccess, withTenant, type PrismaClient, type Tx } from '@fmstead/db';
import type { Permission } from '@fmstead/shared';
import { loadAccess } from '../../core/access';
import { assertAccess } from '../../core/auth.guards';
import type { AuthContext } from '../../core/session';

/**
 * The library is shared by the whole organisation, and a document can be linked to records at any site, so it is
 * for people who can see every site. Like contracts, this is checked in the API, not just hidden in the UI.
 */
export function assertLibraryAccess(auth: AuthContext) {
  if (!hasAllLocationAccess(auth.membership!, auth.access?.scope)) {
    throw new ForbiddenException({
      code: 'organisation_wide_access_required',
      message: 'The document library is for people who can see every site.',
    });
  }
}

/**
 * Serialises document writes for the organisation and rechecks the member's access and permission inside the
 * transaction, so a role change a moment ago is honoured.
 */
export function withDocumentWrite<T>(
  db: PrismaClient,
  auth: AuthContext,
  permission: Permission,
  fn: (tx: Tx, current: AuthContext) => Promise<T>,
): Promise<T> {
  const { tenantId, id } = auth.membership!;
  return withTenant(db, tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'documents:' + tenantId}))`;
    const member = await tx.membership.findFirst({
      where: { id, tenantId, status: 'active', tenant: { status: 'active' } },
      include: { tenant: true },
    });
    if (!member) throw new ForbiddenException({ code: 'organisation_required' });
    const access = await loadAccess(tx, tenantId, member.role, member.tenant.plan);
    assertAccess(access, 'documents', permission);
    const current = { ...auth, membership: member, access };
    assertLibraryAccess(current);
    return fn(tx, current);
  });
}

export const missingDocument = () =>
  new NotFoundException({ code: 'document_not_found', message: 'Document not found.' });
export const missingFolder = () => new NotFoundException({ code: 'folder_not_found', message: 'Folder not found.' });
export const missingDocumentType = () =>
  new NotFoundException({ code: 'document_type_not_found', message: 'Document type not found.' });
export const staleDocument = () =>
  new ConflictException({
    code: 'stale_document',
    message: 'This document has changed. Refresh it and try again.',
  });
