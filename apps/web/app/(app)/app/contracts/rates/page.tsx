import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, SOR_SOURCE_LABELS } from '@fmstead/shared';
import { sorLibraries } from '@/lib/sor';
import { currentUser } from '@/lib/session';
import { LibraryForm } from '../library-form';
import styles from '../contracts.module.css';

export const metadata: Metadata = { title: 'Schedules of rates' };

/** The schedules of rates an organisation keeps, for contracts and jobs to be priced from. */
export default async function RatesPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.read')) notFound();
  const libraries = await sorLibraries();
  const manage = can(user, 'contracts.manage');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link>
          </p>
          <h1 className="page-title">Schedules of rates</h1>
          <p className="page-sub">
            Priced work, such as an NHF or M3 schedule or your own, that contracts and jobs are priced from.
          </p>
        </div>
      </div>
      {libraries === null ? (
        <p className="muted">Schedules of rates are for people who can see every site.</p>
      ) : (
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Your schedules</h2>
          </div>
          {libraries.length === 0 ? (
            <p className="card-b muted">None yet.{manage && ' Add the first below.'}</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="Schedules of rates" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Schedules of rates</caption>
                <thead>
                  <tr>
                    <th scope="col">Schedule</th>
                    <th scope="col">Source</th>
                    <th scope="col">Rates</th>
                    <th scope="col">Contracts using it</th>
                  </tr>
                </thead>
                <tbody>
                  {libraries.map((library) => (
                    <tr key={library.id}>
                      <td>
                        <Link href={`/app/contracts/rates/${library.id}`}>{library.name}</Link>
                        {library.edition && <div className="sm muted">{library.edition}</div>}
                      </td>
                      <td>{SOR_SOURCE_LABELS[library.source]}</td>
                      <td>{library.itemCount}</td>
                      <td>{library.contractCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {libraries !== null && manage && (
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Add a schedule of rates</h2>
          </div>
          <LibraryForm />
        </section>
      )}
    </div>
  );
}
