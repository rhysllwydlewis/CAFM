import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { StartWalk } from '@/app/(app)/app/inspections/rounds/[id]/start-walk';
import { inspectionRounds, roundRuns } from '@/lib/inspections';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Building rounds' };

/** The walks the person has open, and the rounds they can start, on the phone. */
export default async function PhoneRoundsPage() {
  const user = await currentUser('/m/rounds');
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/m');
  const [rounds, open] = await Promise.all([inspectionRounds(), roundRuns(true)]);
  const walking = open.filter((run) => run.status === 'in_progress');
  const canWalk = can(user, 'inspections.perform');
  const manager = can(user, 'inspections.manage');
  // A round given to someone else can only be started by them or a manager, so it is not offered to anyone else.
  const startable = rounds.filter(
    (round) =>
      round.active &&
      !walking.some((run) => run.roundId === round.id) &&
      (manager || !round.assigneeId || round.assigneeId === user.membershipId),
  );
  return (
    <>
      <div className="m-head">
        <div className="xs faint medium">
          {walking.length} {walking.length === 1 ? 'walk' : 'walks'} in progress
        </div>
        <h1 className="m-title" style={{ margin: 0 }}>
          Building rounds
        </h1>
      </div>
      <div className="m-body" style={{ overflow: 'visible' }}>
        {walking.map((run) => (
          <Link
            key={run.id}
            href={`/m/rounds/${run.id}`}
            className="m-card"
            style={{ textDecoration: 'none', color: 'inherit', minHeight: 44 }}
          >
            <span className="medium" style={{ fontSize: 17 }}>
              {run.roundName}
            </span>
            <span className="sm faint">
              {run.locationName} · {run.requiredScanned} of {run.requiredCount}{' '}
              {run.requiredCount === 1 ? 'checkpoint' : 'checkpoints'} · continue
            </span>
          </Link>
        ))}
        {startable.map((round) => (
          <div key={round.id} className="m-card">
            <span className="medium" style={{ fontSize: 17 }}>
              {round.name}
            </span>
            <span className="sm faint">
              {round.locationName} · {round.checkpointCount}{' '}
              {round.checkpointCount === 1 ? 'checkpoint' : 'checkpoints'}
            </span>
            {canWalk && <StartWalk roundId={round.id} phone />}
          </div>
        ))}
        {walking.length === 0 && startable.length === 0 && (
          <div className="m-card">
            <div className="medium">No building rounds for you</div>
            <div className="sm faint">A manager adds rounds and gives them out on the web app.</div>
          </div>
        )}
      </div>
    </>
  );
}
