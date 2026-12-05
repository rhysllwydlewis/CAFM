import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, contractMoney, feature, RFQ_STATUS_LABELS } from '@fmstead/shared';
import { portalRfq } from '@/lib/contractor-portal';
import { currentUser } from '@/lib/session';
import { QuoteForm } from '../quote-form';
import styles from '../../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Request for quote' };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** One request the company was asked about: the work, then the quote form. */
export default async function PortalQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'quotes.submit')) notFound();
  const { id } = await params;
  const rfq = await portalRfq(id);
  if (!rfq) notFound();
  const sent = rfq.quote;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractor-portal">
              My jobs
            </Link>{' '}
            /{' '}
            <Link className={styles.inlineLink} href="/app/contractor-portal/quotes">
              Requests for quotes
            </Link>{' '}
            / {rfq.number}
          </p>
          <h1 className="page-title">
            {rfq.title} <span className="badge outline">{RFQ_STATUS_LABELS[rfq.status]}</span>
          </h1>
          <p className="page-sub">{rfq.closesAt ? `Closes ${day(rfq.closesAt)}` : 'No closing date'}</p>
        </div>
      </div>
      <section className="card card-b stack g2">
        <h2 className="h3">What to price</h2>
        <p style={{ whiteSpace: 'pre-wrap' }}>{rfq.scope}</p>
      </section>
      {rfq.invitation === 'declined' && (
        <div className="callout" role="status">
          <div>You turned this request down.</div>
        </div>
      )}
      {sent && (
        <section className="card card-b stack g2" aria-label="Your quote">
          <h2 className="h3">Your quote</h2>
          <p>
            <strong>{contractMoney(sent.totalMinor, rfq.currency)}</strong>
            <span className="sm muted">
              {' '}
              · {sent.leadTimeDays} days to start · {sent.warrantyMonths} months’ warranty · sent{' '}
              {day(sent.submittedAt)}
            </span>
          </p>
          <ul className="stack g1 sm">
            {sent.lines.map((line) => (
              <li key={line.id}>
                {line.quantity} × {line.description} at {contractMoney(line.unitMinor, rfq.currency)}
              </li>
            ))}
          </ul>
          {sent.status === 'awarded' && <p role="status">{user.tenant.name} chose your quote.</p>}
          {sent.status === 'not_awarded' && <p role="status">{user.tenant.name} chose another company.</p>}
        </section>
      )}
      {rfq.canQuote && rfq.invitation !== 'declined' ? (
        <QuoteForm
          id={rfq.id}
          currency={rfq.currency}
          canDecline={!sent}
          initial={
            sent
              ? {
                  leadTimeDays: sent.leadTimeDays,
                  warrantyMonths: sent.warrantyMonths,
                  validUntil: sent.validUntil,
                  note: sent.note,
                  lines: sent.lines.map((line) => ({
                    description: line.description,
                    quantity: line.quantity,
                    unitMinor: line.unitMinor,
                  })),
                }
              : null
          }
        />
      ) : (
        <p className="card card-b muted">This request isn’t taking quotes now.</p>
      )}
    </div>
  );
}
