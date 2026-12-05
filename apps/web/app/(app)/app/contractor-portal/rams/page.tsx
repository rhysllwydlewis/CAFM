import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, RISK_LEVEL_LABELS } from '@fmstead/shared';
import { portalRams } from '@/lib/portal-rams';
import { currentUser } from '@/lib/session';
import styles from '../../contracts/contracts.module.css';
import { AcknowledgeButton } from './acknowledge-button';

export const metadata: Metadata = { title: 'Method statements' };

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';

/** The risk assessments and method statements the organisation approved for the company, to read and confirm. */
export default async function PortalRamsPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'rams.acknowledge')) notFound();
  const items = await portalRams();
  if (!items) notFound();

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contractor-portal">My jobs</Link>
          </p>
          <h1 className="page-title">Method statements</h1>
          <p className="page-sub">
            Read each one before you start work, then confirm it. {user.tenant.name} sees who has confirmed.
          </p>
        </div>
      </div>

      {items.length === 0 && <p className="card card-b muted">No approved method statements for your company yet.</p>}

      {items.map((item) => (
        <section className="card card-b stack g3" key={item.id} aria-label={`${item.number} ${item.title}`}>
          <div>
            <h2 className="h3">
              {item.number} · {item.title}
            </h2>
            <p className="sm muted">
              Version {item.version}
              {item.location && ` · ${item.location.name}`}
              {item.validUntil && ` · approval lapses on ${item.validUntil}`}
            </p>
          </div>
          <p>{item.activity}</p>
          <div className={styles.tableWrap} role="region" aria-label={`Hazards, ${item.number}`} tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Hazards, {item.number}</caption>
              <thead>
                <tr>
                  <th scope="col">Hazard</th>
                  <th scope="col">Risk with controls</th>
                  <th scope="col">Controls</th>
                </tr>
              </thead>
              <tbody>
                {item.hazards.map((hazard) => (
                  <tr key={hazard.hazard}>
                    <td>{hazard.hazard}</td>
                    <td>{RISK_LEVEL_LABELS[hazard.risk]}</td>
                    <td>{hazard.controls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="sm muted">Method</h3>
            <ol>
              {item.methodSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
          {item.ppe.length > 0 && <p>Protective equipment: {item.ppe.join(', ')}.</p>}
          {item.emergency && <p>Emergency arrangements: {item.emergency}</p>}
          {item.acknowledged && item.expired && (
            <p>
              <span className="badge outline">Out of date</span> The approval has run out. Ask {user.tenant.name} to
              renew it before you start.
            </p>
          )}
          {item.acknowledged && item.acknowledgedAt ? (
            <p>
              <span className="badge success">Read</span> You confirmed on {dateTime(item.acknowledgedAt)}.{' '}
              {item.acknowledgedCount} at your company {item.acknowledgedCount === 1 ? 'has' : 'have'} confirmed this
              version.
            </p>
          ) : item.expired ? (
            <p>
              <span className="badge outline">Out of date</span> The approval has run out. Ask {user.tenant.name} to
              renew it before you start.
            </p>
          ) : (
            <AcknowledgeButton id={item.id} number={item.number} version={item.version} />
          )}
        </section>
      ))}
    </div>
  );
}
