import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, contractMoney, feature, RFQ_STATUS_LABELS } from '@fmstead/shared';
import { portalRfqs } from '@/lib/contractor-portal';
import { currentUser } from '@/lib/session';
import styles from '../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Requests for quotes' };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const INVITATION_TEXT = { invited: 'Waiting for your quote', quoted: 'Quote sent', declined: 'Turned down' } as const;

/** What a contractor company was asked to price. It never shows the other companies or their quotes. */
export default async function PortalQuotesPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'quotes.submit')) notFound();
  const requests = await portalRfqs();

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractor-portal">
              My jobs
            </Link>{' '}
            / Requests for quotes
          </p>
          <h1 className="page-title">Requests for quotes from {user.tenant.name}</h1>
        </div>
      </div>
      <section className="card">
        {requests.length === 0 ? (
          <p className="card-b muted">Nobody has asked you for a quote.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Requests" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Requests for quotes</caption>
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Work</th>
                  <th scope="col">Closes</th>
                  <th scope="col">Your answer</th>
                  <th scope="col">Your total</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <span className="mono">{request.number}</span>
                    </td>
                    <td>
                      <Link className={styles.inlineLink} href={`/app/contractor-portal/quotes/${request.id}`}>
                        {request.title}
                      </Link>
                      {request.status !== 'open' && <div className="sm muted">{RFQ_STATUS_LABELS[request.status]}</div>}
                    </td>
                    <td>{request.closesAt ? day(request.closesAt) : 'No closing date'}</td>
                    <td>{INVITATION_TEXT[request.invitation]}</td>
                    <td>{request.quote ? contractMoney(request.quote.totalMinor, request.currency) : '—'}</td>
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
