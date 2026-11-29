import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { can, type AdminUsersPage, type Team } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { readAdmin } from '@/lib/admin';
import { TeamsManager } from './teams-manager';

export const metadata: Metadata = { title: 'Teams' };

export default async function AdminTeamsPage() {
  const user = await currentUser();
  if (!can(user, 'people.read')) redirect('/app');
  const canManage = can(user, 'people.manage');
  const [teams, people] = await Promise.all([
    readAdmin<Team[]>('/teams'),
    canManage
      ? readAdmin<AdminUsersPage>('/admin/users?status=active&limit=25')
      : Promise.resolve({ users: [], total: 0, nextCursor: null, roles: [] } as AdminUsersPage),
  ]);
  return (
    <TeamsManager
      teams={teams}
      people={people.users.map((p) => ({ id: p.membershipId, name: p.name, roleLabel: p.roleLabel }))}
      canManage={canManage}
    />
  );
}
