import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, contractMoney, feature, RFQ_STATUS_LABELS } from '@fmstead/shared';
import { rfqDetail } from '@/lib/rfqs';
import { currentUser } from '@/lib/session';
import { RfqActions } from '../rfq-actions';
import styles from '../../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Request for quote' };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** One request: who was asked, and the quotes side by side (`contractors-04-rfq`). */
export default async function RfqPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) notFound();
  const { id } = await params;
  const rfq = await rfqDetail(id);
  if (!rfq) notFound();
  const manage = can(user, 'rfq.manage');
  const { quotes } = rfq;
  const lowest = quotes.reduce<(typeof quotes)[number] | null>(
    (best, quote) => (best === null || quote.totalMinor < best.totalMinor ? quote : best),
    null,
  );
  const waiting = rfq.invitations.filter((entry) => entry.status !== 'quoted');
  const lineKeys = Array.from(new Set(quotes.flatMap((quote) => quote.lines.map((line) => line.description))));
  const money = (minor: number) => contractMoney(minor, rfq.currency);

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors">
              Contractors
            </Link>{' '}
            /{' '}
            <Link className={styles.inlineLink} href="/app/contractors/rfqs">
              Requests for quote
            </Link>{' '}
            / {rfq.number}
          </p>
          <p className="sm muted">
            {rfq.number}
            {rfq.closesAt ? ` · Closes ${day(rfq.closesAt)}` : ''} · {quotes.length} of {rfq.invitations.length}{' '}
            responses
          </p>
          <h1 className="page-title">
            {rfq.title} <span className="badge outline">{RFQ_STATUS_LABELS[rfq.status]}</span>
          </h1>
        </div>
        {manage && (
          <div className="page-actions">
            <RfqActions
              id={rfq.id}
              version={rfq.version}
              status={rfq.status}
              award={lowest ? { quoteId: lowest.id, name: lowest.contractorName } : null}
            />
          </div>
        )}
      </div>
      <section className="card card-b stack g2">
        <h2 className="h3">Scope</h2>
        <p style={{ whiteSpace: 'pre-wrap' }}>{rfq.scope}</p>
        {rfq.workOrder && <p className="sm muted">For work order {rfq.workOrder.number}</p>}
      </section>
      {rfq.status === 'awarded' && (
        <div className="callout" role="status">
          <div>
            Awarded to {quotes.find((quote) => quote.id === rfq.awardedQuoteId)?.contractorName ?? 'a company'}
            {rfq.awardedAt ? ` on ${day(rfq.awardedAt)}` : ''}.{rfq.awardNote ? ` ${rfq.awardNote}` : ''}
          </div>
        </div>
      )}
      <div className={styles.metrics}>
        {quotes.map((quote) => (
          <section
            className="card card-b stack g2"
            key={quote.id}
            aria-label={quote.contractorName}
            style={quote.id === rfq.awardedQuoteId ? { outline: '2px solid var(--primary)' } : undefined}
          >
            <strong>{quote.contractorName}</strong>
            <span className="sm muted">Submitted {day(quote.submittedAt)}</span>
            <strong className="page-title">{money(quote.totalMinor)}</strong>
            <dl className={styles.facts}>
              <dt>Lead time</dt>
              <dd>
                {quote.leadTimeDays} {quote.leadTimeDays === 1 ? 'day' : 'days'}
              </dd>
              <dt>Warranty</dt>
              <dd>{quote.warrantyMonths} months</dd>
              {quote.note && (
                <>
                  <dt>Note</dt>
                  <dd>{quote.note}</dd>
                </>
              )}
            </dl>
            <span className="row g2 wrap">
              {quote.lowest && <span className="badge success">Lowest</span>}
              {quote.fastest && <span className="badge primary">Fastest</span>}
              {quote.longestWarranty && <span className="badge outline">Longest warranty</span>}
            </span>
          </section>
        ))}
        {waiting.map((entry) => (
          <section className="card card-b stack g2" key={entry.contractorId} aria-label={entry.contractorName}>
            <strong>{entry.contractorName}</strong>
            <span className="sm muted">{entry.status === 'declined' ? 'Declined' : 'Not submitted'}</span>
            <strong className="page-title">{entry.status === 'declined' ? 'Declined' : 'Awaiting'}</strong>
            {entry.declineNote && <span className="sm">{entry.declineNote}</span>}
          </section>
        ))}
      </div>
      {quotes.length > 0 && (
        <section className="card">
          <h2 className="h3 card-b">Line-by-line comparison</h2>
          <div className={styles.tableWrap} role="region" aria-label="Line-by-line comparison" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Line-by-line comparison of quotes</caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  {quotes.map((quote) => (
                    <th scope="col" key={quote.id} style={{ textAlign: 'right' }}>
                      {quote.contractorName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lineKeys.map((key) => (
                  <tr key={key}>
                    <th scope="row">{key}</th>
                    {quotes.map((quote) => {
                      const matching = quote.lines.filter((entry) => entry.description === key);
                      return (
                        <td key={quote.id} style={{ textAlign: 'right' }}>
                          {matching.length ? money(matching.reduce((sum, entry) => sum + entry.lineMinor, 0)) : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Total (exc. VAT)</th>
                  {quotes.map((quote) => (
                    <td key={quote.id} style={{ textAlign: 'right' }}>
                      <strong>{money(quote.totalMinor)}</strong>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
