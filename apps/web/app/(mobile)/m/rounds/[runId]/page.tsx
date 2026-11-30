import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { WalkForm } from '@/app/(app)/app/inspections/rounds/walks/[runId]/walk-form';
import { roundRun } from '@/lib/inspections';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Round walk' };

/** A building round walked on the phone: each stop a card, the progress above, the tabs below. */
export default async function PhoneWalkPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const user = await currentUser('/m/rounds/' + runId);
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/m');
  const run = await roundRun(runId);
  if (!run) notFound();
  const mayWalk =
    run.status === 'in_progress' &&
    can(user, 'inspections.perform') &&
    (can(user, 'inspections.manage') || run.startedById === user.membershipId);
  return (
    <>
      <div className="m-head">
        <div className="xs faint medium">
          {run.locationName} · {run.requiredScanned} of {run.requiredCount}{' '}
          {run.requiredCount === 1 ? 'checkpoint' : 'checkpoints'}
          {run.status === 'completed' ? ' · Finished' : run.status === 'abandoned' ? ' · Stopped' : ''}
        </div>
        <h1 className="m-title" style={{ margin: 0 }}>
          {run.roundName}
        </h1>
      </div>
      <div className="m-body" style={{ overflow: 'visible' }}>
        <WalkForm run={run} editable={mayWalk} owner={user.membershipId} phone />
      </div>
    </>
  );
}
