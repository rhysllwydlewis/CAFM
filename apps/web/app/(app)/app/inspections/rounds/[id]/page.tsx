import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionRound } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import { StartWalk } from './start-walk';

export const metadata: Metadata = { title: 'Building round' };

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const round = await inspectionRound((await params).id);
  if (!round) notFound();
  const manage = can(user, 'inspections.manage');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections/rounds">Building rounds</Link>
          <h1 className="page-title">{round.name}</h1>
          <p className="page-sub">
            {round.locationName}. {round.active ? '' : 'Switched off. '}
            {round.description ?? ''}
          </p>
        </div>
        <div className="row g2">
          {manage && (
            <Link className="btn" href={`/app/inspections/rounds/${round.id}/edit`}>
              Edit round
            </Link>
          )}
          {can(user, 'inspections.perform') && round.active && <StartWalk roundId={round.id} />}
        </div>
      </div>
      <section className="card" aria-labelledby="round-stops">
        <div className="card-h">
          <h2 id="round-stops">Stops</h2>
        </div>
        <ol className="card-b stack g2">
          {(round.checkpoints ?? [])
            .filter((stop) => stop.active)
            .map((stop) => (
              <li key={stop.id}>
                {stop.label}
                {stop.required ? '' : ' (optional)'}
                {stop.instructions ? `. ${stop.instructions}` : ''}
                {manage && stop.code && (
                  <>
                    {' '}
                    <span className="muted">
                      Label code: <code>fmstead:chk:{stop.code}</code>
                    </span>
                  </>
                )}
              </li>
            ))}
        </ol>
      </section>
    </div>
  );
}
