import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { requestRecord } from '@/lib/helpdesk';
import { RequestDetail } from '../../helpdesk/request-detail';

export const metadata: Metadata = { title: 'My request' };

/** One of the signed-in person's own requests, opened from My requests inside the app menu. */
export default async function MyRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser('/app/my-requests/' + encodeURIComponent(id));
  if (!can(user, 'requests.create') || !feature(user.entitlements, 'helpdesk')) notFound();
  const record = await requestRecord(id, true);
  if (!record) notFound();
  return <RequestDetail record={record} own inApp canManage={false} />;
}
