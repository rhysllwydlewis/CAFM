import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { can, type LegalHoldView, type RetentionPolicyView } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { readAdmin } from '@/lib/admin';
import { RetentionManager } from './retention-manager';

export const metadata: Metadata = { title: 'Data and retention' };

export default async function RetentionPage() {
  const user = await currentUser();
  if (!can(user, 'retention.manage')) redirect('/app');
  const [policies, holds] = await Promise.all([
    readAdmin<RetentionPolicyView[]>('/admin/retention/policies'),
    readAdmin<LegalHoldView[]>('/admin/retention/holds'),
  ]);
  return <RetentionManager policies={policies} holds={holds} canFindPeople={can(user, 'people.manage')} />;
}
