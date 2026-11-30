import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { roundRun } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { WalkForm } from './walk-form';

export const metadata: Metadata = { title: 'Round walk' };

export default async function WalkPage({ params }: { params: Promise<{ runId: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const run = await roundRun((await params).runId);
  if (!run) notFound();
  const mayWalk =
    run.status === 'in_progress' &&
    can(user, 'inspections.perform') &&
    (can(user, 'inspections.manage') || run.startedById === user.membershipId);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href={`/app/inspections/rounds/${run.roundId}`}>{run.roundName}</Link>
          <h1 className="page-title">Walk of {run.roundName}</h1>
          <p className="page-sub">
            {run.locationName}. {run.requiredScanned} of {run.requiredCount} required stops scanned
            {run.issueCount ? `, ${run.issueCount} with a problem` : ''}.{' '}
            {run.status === 'completed' ? 'Finished.' : run.status === 'abandoned' ? 'Stopped.' : ''}
          </p>
        </div>
      </div>
      <WalkForm run={run} editable={mayWalk} owner={user.membershipId} />
    </div>
  );
}
