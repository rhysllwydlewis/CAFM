import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { portalSiteVisits } from '@/lib/site-visits';
import { currentUser } from '@/lib/session';
import styles from '../../contracts/contracts.module.css';
import { SignInButton } from './sign-in-actions';

export const metadata: Metadata = { title: 'Site sign-in' };

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });

/** A contractor signs in to a site on arrival and out on leaving (P2A-03e, `contractors-05-signin`). */
export default async function SiteSignInPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'site_visits.record')) notFound();
  const overview = await portalSiteVisits();
  const current = overview?.current ?? null;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractor-portal">
              My jobs
            </Link>{' '}
            / Site sign-in
          </p>
          <h1 className="page-title">Site sign-in</h1>
          <p className="page-sub">
            Sign in when you arrive and out when you leave. Sites with a fence check where your phone is.
          </p>
        </div>
      </div>
      {!overview ? (
        <p className="card card-b muted">Your account isn’t linked to a contractor company yet.</p>
      ) : (
        <>
          {current && (
            <p className="card card-b" role="status">
              <strong>You are signed in at {current.locationName}</strong> since {when(current.signedInAt)}
              {current.inDistanceM !== null ? ` (${current.inDistanceM} metres from the site)` : ''}. Sign out when you
              leave.
            </p>
          )}
          <section className="card">
            <div className="card-h">
              <h2 className="card-t">Sites you can sign in to</h2>
            </div>
            {overview.sites.length === 0 ? (
              <p className="card-b muted">No sites yet. They appear once you have a job at a site.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Sites" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Sites you can sign in to</caption>
                  <thead>
                    <tr>
                      <th scope="col">Site</th>
                      <th scope="col">Checks</th>
                      <th scope="col">Induction</th>
                      <th scope="col">
                        <span className="sr-only">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.sites.map((site) => {
                      const here = current?.locationId === site.locationId;
                      return (
                        <tr key={site.locationId}>
                          <td className="medium">{site.name}</td>
                          <td>
                            {site.geoChecked ? (
                              <span className="badge outline">Location checked</span>
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </td>
                          <td>
                            {!site.inductionRequired ? (
                              <span className="muted">Not needed</span>
                            ) : site.inducted ? (
                              <span className="badge success">Current</span>
                            ) : (
                              <span className="badge warning">Needed, not done</span>
                            )}
                          </td>
                          <td>
                            {here ? (
                              <SignInButton mode="out" siteName={site.name} />
                            ) : current ? null : (
                              <SignInButton mode="in" locationId={site.locationId} siteName={site.name} />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="card">
            <div className="card-h">
              <h2 className="card-t">Your recent visits</h2>
            </div>
            {overview.recent.length === 0 ? (
              <p className="card-b muted">No visits yet.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Recent visits" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Your recent visits</caption>
                  <thead>
                    <tr>
                      <th scope="col">Site</th>
                      <th scope="col">In</th>
                      <th scope="col">Out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recent.map((visit) => (
                      <tr key={visit.id}>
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
          <p className="sm muted">
            Your phone shares its position once, when you sign in or out. Only the distance from the site is kept, not
            where you are.
          </p>
        </>
      )}
    </div>
  );
}
