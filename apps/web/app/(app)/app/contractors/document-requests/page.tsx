import type { Metadata } from 'next';
import Link from 'next/link';
import { can, feature } from '@fmstead/shared';
import { documentRequestList } from '@/lib/document-requests';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../../[module]/page';
import styles from '../../contracts/contracts.module.css';
import { ChaseButton } from './chase-button';

export const metadata: Metadata = { title: 'Requests for documents' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const STATES = [
  { value: '', label: 'All' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'open', label: 'Open' },
  { value: 'answered', label: 'Answered' },
] as const;

/** Every request for a document made to a contractor, so overdue ones can be chased from one place (P2A-05d). */
export default async function DocumentRequestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  const asked = one((await searchParams).state);
  const state = STATES.some(({ value }) => value && value === asked) ? asked : undefined;
  const { items, counts } = await documentRequestList(state);
  const manage = can(user, 'contractors.manage');

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors">
              Contractors
            </Link>{' '}
            / Requests for documents
          </p>
          <h1 className="page-title">Requests for documents</h1>
          <p className="page-sub">
            {counts.overdue} overdue · {counts.open} open · {counts.answered} answered
          </p>
        </div>
      </div>
      <section className="card">
        <nav className="card-h" aria-label="Filter requests">
          <ul className="row g2" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {STATES.map(({ value, label }) => (
              <li key={label}>
                <Link
                  className={'btn' + ((state ?? '') === value ? ' primary' : '')}
                  href={
                    value ? `/app/contractors/document-requests?state=${value}` : '/app/contractors/document-requests'
                  }
                  aria-current={(state ?? '') === value ? 'page' : undefined}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {items.length === 0 ? (
          <p className="card-b muted">No requests match. Ask a contractor for a document from its page.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Requests for documents" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Requests for documents</caption>
              <thead>
                <tr>
                  <th scope="col">Contractor</th>
                  <th scope="col">Document</th>
                  <th scope="col">Asked</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                  {manage && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link href={`/app/contractors/${item.contractorId}`}>{item.contractorName}</Link>
                      <div className="sm muted">{item.contractorNumber}</div>
                    </td>
                    <td>
                      {item.label}
                      {item.note && <div className="sm muted">{item.note}</div>}
                    </td>
                    <td>{longDay(item.requestedAt.slice(0, 10))}</td>
                    <td>{item.dueOn ? longDay(item.dueOn) : '—'}</td>
                    <td>
                      {item.state === 'overdue' ? (
                        <span className="badge danger">
                          Overdue by {item.daysOverdue} {item.daysOverdue === 1 ? 'day' : 'days'}
                        </span>
                      ) : item.state === 'answered' ? (
                        <span className="badge success">Answered {longDay((item.fulfilledAt ?? '').slice(0, 10))}</span>
                      ) : (
                        <span className="badge">Open</span>
                      )}
                      {item.lastRemindedAt && item.state !== 'answered' && (
                        <div className="sm muted">Chased {longDay(item.lastRemindedAt.slice(0, 10))}</div>
                      )}
                    </td>
                    {manage && (
                      <td>
                        {item.state !== 'answered' && (
                          <ChaseButton id={item.id} label={item.label} company={item.contractorName} />
                        )}
                      </td>
                    )}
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
