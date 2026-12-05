import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature, ISOLATION_STATE_LABELS, PERMIT_STATUS_LABELS, PERMIT_TYPE_LABELS } from '@fmstead/shared';
import { FireWatch } from '@/app/(app)/app/safety/fire-watch';
import { permitBadge, when } from '@/app/(app)/app/safety/format';
import { permitRecord } from '@/lib/safety';
import { currentUser } from '@/lib/session';
import { MobilePermitActions } from '../mobile-permit-actions';

export const metadata: Metadata = { title: 'Permit to work' };

export default async function PhonePermitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser('/m/permits/' + id);
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'safety.read')) redirect('/m');
  const permit = await permitRecord(id);
  if (!permit) notFound();
  return (
    <>
      <Link
        href="/m/permits"
        className="row"
        style={{
          padding: '4px 14px 0',
          fontWeight: 500,
          color: 'var(--primary-text)',
          textDecoration: 'none',
          minHeight: 44,
          alignItems: 'center',
        }}
      >
        Permits
      </Link>
      <div className="m-head">
        <div className="xs faint medium">
          {permit.number} · {PERMIT_TYPE_LABELS[permit.type]}
        </div>
        <h1 className="m-title" style={{ margin: 0 }}>
          {permit.title}
        </h1>
      </div>
      <div className="m-body" style={{ overflow: 'visible' }}>
        <div className="row" style={{ gap: 8 }}>
          <span className={'badge ' + permitBadge(permit.status)}>{PERMIT_STATUS_LABELS[permit.status]}</span>
          {permit.expired && <span className="badge danger">Expired</span>}
        </div>
        {permit.statusNote && (
          <div className="m-card" role="status">
            <div className="sm">
              <strong>Note:</strong> {permit.statusNote}
            </div>
          </div>
        )}
        <div className="m-card">
          <div className="medium sm">{permit.location.name}</div>
          <div className="sm">{permit.scope}</div>
          <div className="xs faint">
            Receiver: {permit.receiverName}
            {permit.contractor ? ` (${permit.contractor.name})` : ''}
          </div>
          <div className="xs faint">
            Valid {when(permit.validFrom)} to {when(permit.validUntil)}
          </div>
          {permit.workOrder && <div className="xs faint">Linked to {permit.workOrder.number}</div>}
        </div>
        <div className="m-card">
          <div className="medium sm">Controls that must be in place</div>
          <ul className="sm" style={{ paddingLeft: 18, margin: 0 }}>
            {permit.controls.map((control) => (
              <li key={control}>{control}</li>
            ))}
          </ul>
        </div>
        {permit.conflicts.length > 0 && (
          <div className="m-card" style={{ background: 'var(--warning-soft)', borderColor: 'transparent' }}>
            <div className="medium sm">Another permit holds this place</div>
            {permit.conflicts.map((c) => (
              <div key={c.id} className="xs">
                {c.number} ({PERMIT_TYPE_LABELS[c.type]}, {PERMIT_STATUS_LABELS[c.status]})
              </div>
            ))}
          </div>
        )}
        {permit.fireWatchMinutes != null && (
          <div className="m-card" aria-label="Fire watch">
            <div className="medium sm">Fire watch</div>
            <FireWatch minutes={permit.fireWatchMinutes} endsAt={permit.fireWatchEndsAt} />
          </div>
        )}
        {permit.isolations.length > 0 && (
          <div className="m-card" aria-label="Isolations">
            <div className="medium sm">Isolations</div>
            {permit.isolations.map((iso) => (
              <div key={iso.id} className="sm">
                {iso.ref}: {iso.description}
                <div className="xs faint">
                  {ISOLATION_STATE_LABELS[iso.state]}
                  {iso.lockNumber ? ` · lock ${iso.lockNumber}` : ''}
                  {iso.tagNumber ? ` · tag ${iso.tagNumber}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
        <MobilePermitActions
          permit={permit}
          canManage={can(user, 'permit.manage')}
          canApprove={can(user, 'permit.approve')}
        />
      </div>
    </>
  );
}
