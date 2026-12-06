import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { can } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { readAdmin } from '@/lib/admin';
import { ConfigHistory, type HistoryRow } from './config-history';

export const metadata: Metadata = { title: 'Configuration history' };

export default async function ConfigHistoryPage() {
  const user = await currentUser();
  if (!can(user, 'settings.manage')) redirect('/app');
  const rows = await readAdmin<HistoryRow[]>('/config/history');
  return <ConfigHistory first={rows} />;
}
