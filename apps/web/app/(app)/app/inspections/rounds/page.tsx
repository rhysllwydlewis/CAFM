import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionRounds, roundRuns } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import styles from '../inspections.module.css';

export const metadata: Metadata = { title: 'Building rounds' };

const stamp = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/London',
});

export default async function RoundsPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const [rounds, open] = await Promise.all([inspectionRounds(), roundRuns(true)]);
  const walking = open.filter((run) => run.status === 'in_progress');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">Building rounds</h1>
          <p className="page-sub">Routes of checkpoints, each stop proved by scanning its label.</p>
        </div>
        {can(user, 'inspections.manage') && (
          <Link href="/app/inspections/rounds/new" className="btn primary">
            Add a round
          </Link>
        )}
      </div>
      {walking.length > 0 && (
        <section className="card" aria-labelledby="walks-open">
          <div className="card-h">
            <h2 id="walks-open">Your walks in progress</h2>
          </div>
          <ul className="card-b stack g2">
            {walking.map((run) => (
              <li key={run.id}>
                <Link href={`/app/inspections/rounds/walks/${run.id}`} className="row">
                  {run.roundName}
                </Link>
                <div className="muted">
                  {run.requiredScanned} of {run.requiredCount} required stops scanned
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="card">
        {rounds.length === 0 ? (
          <p className="card-b muted">No building rounds yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Rounds" tabIndex={0}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Round</th>
                  <th scope="col">Place</th>
                  <th scope="col">Stops</th>
                  <th scope="col">Last walked</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((round) => (
                  <tr key={round.id}>
                    <td>
                      <Link href={`/app/inspections/rounds/${round.id}`}>{round.name}</Link>
                    </td>
                    <td>{round.locationName}</td>
                    <td>{round.checkpointCount}</td>
                    <td>{round.lastWalkedAt ? stamp.format(new Date(round.lastWalkedAt)) : 'Not yet'}</td>
                    <td>{round.active ? 'On' : 'Off'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
