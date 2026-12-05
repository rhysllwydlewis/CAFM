import type { Metadata } from 'next';
import Link from 'next/link';
import { can, contractMoney, feature, RFQ_STATUSES, RFQ_STATUS_LABELS, type RfqStatus } from '@fmstead/shared';
import { rfqList } from '@/lib/rfqs';
import { currentUser } from '@/lib/session';
import ModulePage from '../../[module]/page';
import styles from '../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Requests for quote' };

const badge = (status: RfqStatus) =>
  ({ draft: 'outline', open: 'primary', awarded: 'success', cancelled: 'outline' })[status];
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Requests for quotes: what has been asked, who has answered. */
export default async function RfqsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  const input = await searchParams;
  const raw = Array.isArray(input.status) ? input.status[0] : input.status;
  const status = RFQ_STATUSES.find((key) => key === raw);
  const items = await rfqList(status);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors">
              Contractors
            </Link>{' '}
            / Requests for quote
          </p>
          <h1 className="page-title">Requests for quote</h1>
          <p className="page-sub">
            {items.length} {items.length === 1 ? 'request' : 'requests'}
          </p>
        </div>
        {can(user, 'rfq.manage') && (
          <div className="page-actions">
            <Link className="btn primary" href="/app/contractors/rfqs/new">
              Ask for quotes
            </Link>
          </div>
        )}
      </div>
      <section className="card">
        <form className={styles.filters} role="search" aria-label="Filter requests">
          <label className="field">
            <span className="label">Status</span>
            <select className={styles.control} name="status" defaultValue={status ?? ''}>
              <option value="">All</option>
              {RFQ_STATUSES.map((key) => (
                <option key={key} value={key}>
                  {RFQ_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" type="submit">
            Filter
          </button>
        </form>
        {items.length === 0 ? (
          <p className="card-b muted">No requests for quotes yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Requests for quote" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Requests for quote</caption>
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  <th scope="col">Status</th>
                  <th scope="col">Answers</th>
                  <th scope="col">Lowest</th>
                  <th scope="col">Closes</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link href={`/app/contractors/rfqs/${item.id}`}>{item.title}</Link>
                      <div className="sm muted">{item.number}</div>
                    </td>
                    <td>
                      <span className={'badge ' + badge(item.status)}>{RFQ_STATUS_LABELS[item.status]}</span>
                    </td>
                    <td>
                      {item.quoted} of {item.invited}
                    </td>
                    <td>{item.lowestMinor === null ? '—' : contractMoney(item.lowestMinor, item.currency)}</td>
                    <td>{item.closesAt ? day(item.closesAt) : '—'}</td>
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
