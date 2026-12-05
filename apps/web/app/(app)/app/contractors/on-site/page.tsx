import type { Metadata } from 'next';
import Link from 'next/link';
import { can, feature } from '@fmstead/shared';
import { siteVisitList } from '@/lib/site-visits';
import { currentUser } from '@/lib/session';
import ModulePage from '../../[module]/page';
import styles from '../../contracts/contracts.module.css';
import { ForceSignOut } from './sign-out-button';

export const metadata: Metadata = { title: 'Contractors on site' };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });

/** Who is on site now and who has been (P2A-03e, `contractors-06-onsite`). */
export default async function OnSitePage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  // Ask for the open visits on their own: the full list is capped at the newest 200, so a long-open visit could fall off it.
  const [now, visits] = await Promise.all([siteVisitList(true), siteVisitList(false)]);
  const past = visits.filter((visit) => visit.signedOutAt !== null).slice(0, 25);
  const manage = can(user, 'contractors.manage');

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors">
              Contractors
            </Link>{' '}
            / On site
          </p>
          <h1 className="page-title">On site now</h1>
          <p className="page-sub">
            {now.length} {now.length === 1 ? 'contractor person' : 'contractor people'} signed in
          </p>
        </div>
      </div>
      <section className="card">
        <div className="card-h">
          <h2 className="card-t">Signed in now</h2>
        </div>
        {now.length === 0 ? (
          <p className="card-b muted">Nobody is signed in to a site.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Signed in now" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Contractor people signed in now</caption>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Company</th>
                  <th scope="col">Site</th>
                  <th scope="col">Signed in</th>
                  <th scope="col">Distance</th>
                  <th scope="col">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {now.map((visit) => (
                  <tr key={visit.id}>
                    <td className="medium">{visit.personName}</td>
                    <td>{visit.contractorName}</td>
                    <td>{visit.locationName}</td>
                    <td>{when(visit.signedInAt)}</td>
                    <td>{visit.inDistanceM === null ? 'Not checked' : `${visit.inDistanceM} m`}</td>
                    <td>{manage && <ForceSignOut id={visit.id} person={visit.personName} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <div className="card-h">
          <h2 className="card-t">Recent visits</h2>
        </div>
        {past.length === 0 ? (
          <p className="card-b muted">No finished visits yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Recent visits" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Recent contractor visits</caption>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Company</th>
                  <th scope="col">Site</th>
                  <th scope="col">In</th>
                  <th scope="col">Out</th>
                </tr>
              </thead>
              <tbody>
                {past.map((visit) => (
                  <tr key={visit.id}>
                    <td>{visit.personName}</td>
                    <td>{visit.contractorName}</td>
                    <td>{visit.locationName}</td>
                    <td>{when(visit.signedInAt)}</td>
                    <td>{visit.signedOutAt ? when(visit.signedOutAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
