import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ADMIN_USERS_PAGE_SIZE, can, type AdminUsersPage, type SiteAccessOverview } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { readAdmin } from '@/lib/admin';
import { UsersManager, type PendingInvite, type RoleOption } from './users-manager';

export const metadata: Metadata = { title: 'Users and licences' };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; all?: string }>;
}) {
  const [{ q, all }, user] = await Promise.all([searchParams, currentUser()]);
  if (!can(user, 'people.manage')) redirect(can(user, 'settings.manage') ? '/app/admin' : '/app');
  const query = (q ?? '').trim().slice(0, 100);
  const includeDeactivated = all === '1';
  const params = new URLSearchParams({
    status: includeDeactivated ? 'all' : 'active',
    limit: String(ADMIN_USERS_PAGE_SIZE),
    ...(query ? { q: query } : {}),
  });
  // The table is one page of the search; the pickers on this screen start from the first people in name order.
  const [page, pickers, siteAccess] = await Promise.all([
    readAdmin<AdminUsersPage>('/admin/users?' + params),
    readAdmin<AdminUsersPage>('/admin/users?status=active&limit=25'),
    readAdmin<SiteAccessOverview>('/admin/site-access'),
  ]);
  // Invitations carry no site, so a delegated admin leaves them to organisation-wide admins.
  const canInvite = can(user, 'people.invite') && !siteAccess.delegated;
  const [roles, invites] = await Promise.all([
    can(user, 'roles.read')
      ? readAdmin<RoleOption[]>('/roles')
      : Promise.resolve([
          ...new Map(
            [...page.users, ...pickers.users].map((u) => [u.role, { key: u.role, name: u.roleLabel }]),
          ).values(),
        ] as RoleOption[]),
    canInvite ? readAdmin<PendingInvite[]>('/people/invites') : Promise.resolve([] as PendingInvite[]),
  ]);
  return (
    <UsersManager
      page={page}
      pickers={pickers.users}
      query={query}
      includeDeactivated={includeDeactivated}
      roles={roles.map(({ key, name }) => ({ key, name }))}
      invites={invites}
      canInvite={canInvite}
      selfMembershipId={user.membershipId}
      siteAccess={siteAccess}
      canEditSiteAccess={siteAccess.delegated || can(user, 'locations.manage')}
      canViewAs={can(user, 'people.impersonate')}
    />
  );
}
