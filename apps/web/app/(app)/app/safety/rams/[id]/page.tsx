import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, RAMS_STATUS_LABELS, RISK_LEVEL_LABELS } from '@fmstead/shared';
import { permitList, ramsRecord } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { ramsBadge, when } from '../../format';
import { RamsActions } from '../../rams-actions';
import styles from '../../safety.module.css';

export const metadata: Metadata = { title: 'RAMS' };

export default async function RamsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'safety.read')) notFound();
  const rams = await ramsRecord((await params).id);
  if (!rams) notFound();
  const permits = (await permitList()).filter((p) => p.rams?.id === rams.id);

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/safety?view=rams">Health &amp; safety · RAMS</Link>
          </p>
          <h1 className="page-title">
            {rams.number} · {rams.title}
          </h1>
          <p className="page-sub">
            <span className={'badge ' + ramsBadge(rams.status)}>{RAMS_STATUS_LABELS[rams.status]}</span>
            {rams.contractor && ` · ${rams.contractor.name}`}
            {rams.location && ` · ${rams.location.name}`}
            {rams.approvedVersion && ` · version ${rams.approvedVersion} approved`}
          </p>
        </div>
        <RamsActions rams={rams} canManage={can(user, 'rams.manage')} canApprove={can(user, 'rams.approve')} />
      </div>

      {[...rams.versions]
        .sort((a, b) => b.version - a.version)
        .map((v) => (
          <section className="card card-b stack g3" key={v.id} aria-label={`Version ${v.version}`}>
            <h2 className="h3">
              Version {v.version} <span className="badge outline">{v.status}</span>
            </h2>
            <p>{v.activity}</p>
            <div className={styles.tableWrap} role="region" aria-label={`Hazards, version ${v.version}`} tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Hazards, version {v.version}</caption>
                <thead>
                  <tr>
                    <th scope="col">Hazard</th>
                    <th scope="col">Risk with controls</th>
                    <th scope="col">Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {v.hazards.map((h) => (
                    <tr key={h.hazard}>
                      <td>{h.hazard}</td>
                      <td>{RISK_LEVEL_LABELS[h.risk]}</td>
                      <td>{h.controls}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="sm muted">Method</h3>
              <ol>
                {v.methodSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            {v.ppe.length > 0 && <p>Protective equipment: {v.ppe.join(', ')}.</p>}
            {v.emergency && <p>Emergency arrangements: {v.emergency}</p>}
            {v.validUntil && <p>Approval lapses on {v.validUntil}.</p>}
            {v.decisionNote && (
              <p>
                Reviewer’s note ({when(v.decidedAt)}): {v.decisionNote}
              </p>
            )}
          </section>
        ))}

      {rams.contractor && rams.approvedVersion && (
        <section className="card card-b stack g2" aria-label="Read by the contractor">
          <h2 className="h3">Read by {rams.contractor.name}</h2>
          {rams.acknowledgements.length === 0 ? (
            <p className="muted">Nobody has confirmed reading version {rams.approvedVersion} yet.</p>
          ) : (
            <ul>
              {rams.acknowledgements.map((entry) => (
                <li key={entry.personName + entry.acknowledgedAt}>
                  {entry.personName} · {when(entry.acknowledgedAt)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="card card-b stack g2" aria-label="Permits using this RAMS">
        <h2 className="h3">Permits using this RAMS</h2>
        {permits.length === 0 ? (
          <p className="muted">No permit links to this RAMS.</p>
        ) : (
          <ul>
            {permits.map((p) => (
              <li key={p.id}>
                <Link href={`/app/safety/permits/${p.id}`}>
                  {p.number} · {p.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
