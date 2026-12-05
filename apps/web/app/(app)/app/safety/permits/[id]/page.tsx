import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, ISOLATION_STATE_LABELS, PERMIT_STATUS_LABELS, PERMIT_TYPE_LABELS } from '@fmstead/shared';
import { permitRecord } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { permitBadge, when } from '../../format';
import { FireWatch } from '../../fire-watch';
import { IsolationTools, PermitActions } from '../../permit-actions';
import { PrintButton } from '../../print-button';
import styles from '../../safety.module.css';

export const metadata: Metadata = { title: 'Permit to work' };

export default async function PermitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'safety.read')) notFound();
  const permit = await permitRecord((await params).id);
  if (!permit) notFound();
  const canManage = can(user, 'permit.manage');
  const timeline: [string, string | null][] = [
    ['Requested', permit.requestedAt],
    ['Approved', permit.approvedAt],
    ['Issued', permit.issuedAt],
    ['Accepted', permit.acceptedAt],
    ['Work complete', permit.completedAt],
    ['Closed', permit.closedAt],
  ];

  return (
    <div className={`page stack g4 ${styles.printSheet}`}>
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/safety">Health &amp; safety</Link>
          </p>
          <h1 className="page-title">
            {permit.number} · {permit.title}
          </h1>
          <p className="page-sub">
            <span className={'badge ' + permitBadge(permit.status)}>{PERMIT_STATUS_LABELS[permit.status]}</span>
            {permit.expired && <span className="badge danger"> Expired</span>} · {PERMIT_TYPE_LABELS[permit.type]}
            {permit.workOrder && (
              <>
                {' '}
                · linked to <Link href={`/app/work-orders/${permit.workOrder.id}`}>{permit.workOrder.number}</Link>
              </>
            )}
          </p>
        </div>
        <div className={`stack g2 ${styles.screenOnly}`}>
          <PrintButton />
          <PermitActions permit={permit} canManage={canManage} canApprove={can(user, 'permit.approve')} />
        </div>
      </div>
      {permit.statusNote && (
        <p className="card card-b" role="status">
          <strong>Note:</strong> {permit.statusNote}
        </p>
      )}

      <section className="card card-b stack g3">
        <h2 className="h3">Scope and controls</h2>
        <dl className="stack g2">
          <div>
            <dt className="sm muted">Work</dt>
            <dd>{permit.scope}</dd>
          </div>
          <div>
            <dt className="sm muted">Place</dt>
            <dd>{permit.location.name}</dd>
          </div>
          <div>
            <dt className="sm muted">Receiver</dt>
            <dd>
              {permit.receiverName}
              {permit.contractor ? ` (${permit.contractor.name})` : ''}
            </dd>
          </div>
          <div>
            <dt className="sm muted">Valid</dt>
            <dd>
              {when(permit.validFrom)} to {when(permit.validUntil)}
            </dd>
          </div>
          <div>
            <dt className="sm muted">RAMS</dt>
            <dd>
              {permit.rams ? (
                <Link href={`/app/safety/rams/${permit.rams.id}`}>
                  {permit.rams.number} · {permit.rams.title}
                </Link>
              ) : (
                'None linked'
              )}
            </dd>
          </div>
        </dl>
        <div>
          <h3 className="sm muted">Controls that must be in place</h3>
          <ul>
            {permit.controls.map((control) => (
              <li key={control}>{control}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="card card-b stack g2" aria-label="Conflicts checked">
        <h2 className="h3">Conflicts checked</h2>
        {permit.conflicts.length === 0 ? (
          <p>No other live permit holds this place at the same time.</p>
        ) : (
          <ul>
            {permit.conflicts.map((c) => (
              <li key={c.id}>
                <Link href={`/app/safety/permits/${c.id}`}>{c.number}</Link> ({PERMIT_TYPE_LABELS[c.type]},{' '}
                {PERMIT_STATUS_LABELS[c.status]}) {when(c.validFrom)} to {when(c.validUntil)}
              </li>
            ))}
          </ul>
        )}
      </section>

      {permit.fireWatchMinutes != null && (
        <section className="card card-b stack g2" aria-label="Fire watch">
          <h2 className="h3">Fire watch</h2>
          <FireWatch minutes={permit.fireWatchMinutes} endsAt={permit.fireWatchEndsAt} />
        </section>
      )}

      <section className="card card-b stack g2">
        <h2 className="h3">History</h2>
        <ol className={styles.steps}>
          {timeline
            .filter(([, at]) => at)
            .map(([label, at]) => (
              <li key={label} className="badge outline">
                {label} {when(at)}
              </li>
            ))}
        </ol>
      </section>

      <section className="card">
        <h2 className="h3 card-b">Isolations</h2>
        {permit.isolations.length === 0 ? (
          <p className="card-b muted">No isolations recorded.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Isolations" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Isolations</caption>
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Isolation</th>
                  <th scope="col">Lock</th>
                  <th scope="col">Tag</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {permit.isolations.map((iso) => (
                  <tr key={iso.id}>
                    <td>{iso.ref}</td>
                    <td>{iso.description}</td>
                    <td>{iso.lockNumber ?? '—'}</td>
                    <td>{iso.tagNumber ?? '—'}</td>
                    <td>{ISOLATION_STATE_LABELS[iso.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={styles.screenOnly}>
          <IsolationTools permit={permit} canManage={canManage} />
        </div>
      </section>
    </div>
  );
}
