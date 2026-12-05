import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  feature,
  PERMIT_STATUS_LABELS,
  PERMIT_STATUSES,
  PERMIT_TYPE_LABELS,
  RAMS_STATUS_LABELS,
  RAMS_STATUSES,
} from '@fmstead/shared';
import { permitList, ramsList } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import { permitBadge, ramsBadge, when } from './format';
import styles from './safety.module.css';

export const metadata: Metadata = { title: 'Health & safety' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

export default async function SafetyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'safety.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'safety' }) });
  }
  const input = await searchParams;
  const view = one(input.view) === 'rams' ? 'rams' : 'permits';
  const permitStatus = PERMIT_STATUSES.find((key) => key === one(input.status));
  const ramsStatus = RAMS_STATUSES.find((key) => key === one(input.status));
  const permits = view === 'permits' ? await permitList({ status: permitStatus }) : [];
  const rams = view === 'rams' ? await ramsList({ status: ramsStatus }) : [];
  const statusKeys: readonly string[] = view === 'permits' ? PERMIT_STATUSES : RAMS_STATUSES;
  const labels: Record<string, string> = view === 'permits' ? PERMIT_STATUS_LABELS : RAMS_STATUS_LABELS;
  const active = view === 'permits' ? permitStatus : ramsStatus;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Health &amp; safety</h1>
          <p className="page-sub">Permits to work and risk assessments with method statements (RAMS).</p>
        </div>
        {view === 'rams' && can(user, 'rams.manage') && (
          <Link className="btn primary" href="/app/safety/rams/new">
            Write a RAMS
          </Link>
        )}
        {view === 'permits' && can(user, 'permit.manage') && (
          <Link className="btn primary" href="/app/safety/permits/new">
            Request a permit
          </Link>
        )}
      </div>

      <section className="card">
        <nav aria-label="Health and safety views" className={styles.filters}>
          <Link
            className={'btn sm ' + (view === 'permits' ? 'primary' : 'ghost')}
            href="/app/safety"
            aria-current={view === 'permits' ? 'page' : undefined}
          >
            Permits to work
          </Link>
          <Link
            className={'btn sm ' + (view === 'rams' ? 'primary' : 'ghost')}
            href="/app/safety?view=rams"
            aria-current={view === 'rams' ? 'page' : undefined}
          >
            RAMS
          </Link>
        </nav>
        <nav aria-label="Filter by status" className={styles.filters}>
          <Link className={'btn sm ' + (!active ? 'primary' : 'ghost')} href={`/app/safety?view=${view}`}>
            All
          </Link>
          {statusKeys.map((key) => (
            <Link
              key={key}
              className={'btn sm ' + (key === active ? 'primary' : 'ghost')}
              aria-current={key === active ? 'true' : undefined}
              href={`/app/safety?view=${view}&status=${key}`}
            >
              {labels[key]}
            </Link>
          ))}
        </nav>

        {view === 'permits' &&
          (permits.length === 0 ? (
            <p className="card-b muted">No permits match.</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="Permits to work" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Permits to work</caption>
                <thead>
                  <tr>
                    <th scope="col">Permit</th>
                    <th scope="col">Type</th>
                    <th scope="col">Place</th>
                    <th scope="col">Status</th>
                    <th scope="col">From</th>
                    <th scope="col">Until</th>
                  </tr>
                </thead>
                <tbody>
                  {permits.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link href={`/app/safety/permits/${item.id}`}>
                          {item.number} · {item.title}
                        </Link>
                      </td>
                      <td>{PERMIT_TYPE_LABELS[item.type]}</td>
                      <td>{item.location.name}</td>
                      <td>
                        <span className={'badge ' + permitBadge(item.status)}>{PERMIT_STATUS_LABELS[item.status]}</span>
                        {item.expired && <span className="badge danger"> Expired</span>}
                      </td>
                      <td>{when(item.validFrom)}</td>
                      <td>{when(item.validUntil)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {view === 'rams' &&
          (rams.length === 0 ? (
            <p className="card-b muted">No RAMS match.</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="RAMS" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Risk assessments and method statements</caption>
                <thead>
                  <tr>
                    <th scope="col">RAMS</th>
                    <th scope="col">Contractor</th>
                    <th scope="col">Status</th>
                    <th scope="col">Approved version</th>
                    <th scope="col">Approval lapses</th>
                  </tr>
                </thead>
                <tbody>
                  {rams.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link href={`/app/safety/rams/${item.id}`}>
                          {item.number} · {item.title}
                        </Link>
                      </td>
                      <td>{item.contractor?.name ?? '—'}</td>
                      <td>
                        <span className={'badge ' + ramsBadge(item.status)}>{RAMS_STATUS_LABELS[item.status]}</span>
                      </td>
                      <td>{item.approvedVersion ? `Version ${item.approvedVersion}` : '—'}</td>
                      <td>{item.approvedUntil ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>
    </div>
  );
}
