import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature, PERMIT_STATUS_LABELS, PERMIT_TYPE_LABELS, type PermitStatus } from '@fmstead/shared';
import { permitBadge, when } from '@/app/(app)/app/safety/format';
import { permitList } from '@/lib/safety';
import { currentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Permits to work' };

/** Statuses asked for one by one, so closed permits can't push live ones past the API's result limit. */
const LIVE: PermitStatus[] = ['requested', 'approved', 'issued', 'accepted', 'suspended', 'completed'];

/** Permits still in use, on the phone. Closed and cancelled ones are on the full site. */
export default async function PhonePermitsPage() {
  const user = await currentUser('/m/permits');
  if (!feature(user.entitlements, 'health_safety') || !can(user, 'safety.read')) redirect('/m');
  const live = (await Promise.all(LIVE.map((status) => permitList({ status }))))
    .flat()
    .sort((a, b) => a.number.localeCompare(b.number));
  return (
    <>
      <div className="m-head">
        <div className="xs faint medium">
          {live.length} {live.length === 1 ? 'permit' : 'permits'} in use
        </div>
        <h1 className="m-title" style={{ margin: 0 }}>
          Permits to work
        </h1>
      </div>
      <div className="m-body" style={{ overflow: 'visible' }}>
        {live.length === 0 && (
          <div className="m-card">
            <div className="medium sm">No permits in use</div>
            <div className="xs faint">Request one from the full site.</div>
          </div>
        )}
        {live.map((permit) => (
          <Link
            key={permit.id}
            href={`/m/permits/${permit.id}`}
            className="m-card"
            style={{ textDecoration: 'none', color: 'inherit', minHeight: 44 }}
          >
            <span className="row between">
              <span className="mono xs faint">{permit.number}</span>
              <span className={'badge ' + permitBadge(permit.status)}>
                {PERMIT_STATUS_LABELS[permit.status]}
                {permit.expired ? ' · expired' : ''}
              </span>
            </span>
            <span className="medium" style={{ fontSize: 17 }}>
              {permit.title}
            </span>
            <span className="sm faint">
              {PERMIT_TYPE_LABELS[permit.type]} · {permit.location.name} · until {when(permit.validUntil)}
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
