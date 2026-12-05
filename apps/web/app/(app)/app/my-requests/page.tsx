import type { Metadata } from 'next';
import Link from 'next/link';
import { can, feature, listRequestsSchema } from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { currentUser } from '@/lib/session';
import { requestPage } from '@/lib/helpdesk';
import { RequestTable } from '../helpdesk/request-table';
import styles from '../helpdesk/helpdesk.module.css';

export const metadata: Metadata = { title: 'My requests' };

/** The signed-in person's own requests, inside the app menu (mockup helpdesk-05-my-requests). */
export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const user = await currentUser('/app/my-requests');
  if (!can(user, 'requests.create') || !feature(user.entitlements, 'helpdesk')) {
    return (
      <div className="page">
        <h1 className="page-title">My requests</h1>
        <div className="card empty">
          <Icon name="locked" size={24} />
          <p>
            {feature(user.entitlements, 'helpdesk')
              ? 'Your role doesn’t include reporting requests.'
              : 'Helpdesk is locked for this organisation.'}
          </p>
        </div>
      </div>
    );
  }
  const input = await searchParams;
  const parsed = listRequestsSchema.safeParse({ cursor: input.cursor });
  const cursor = parsed.success ? parsed.data.cursor : undefined;
  const query = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
  const { items, nextCursor, cursorReset } = await requestPage('mine', query);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">My requests</h1>
          <p className="page-sub">Everything you have reported, newest first</p>
        </div>
        <div className="page-actions">
          <Link href="/portal/new" className="btn primary">
            <Icon name="add" /> Report a fault
          </Link>
        </div>
      </div>
      <section className="card card-b stack g3" aria-label="My requests">
        <RequestTable items={items} now={0} own ownHref="/app/my-requests/" />
        {cursorReset && <p className="muted">The list changed. Showing the first page.</p>}
        {((cursor && !cursorReset) || nextCursor) && (
          <div className={styles.actions}>
            {cursor && !cursorReset && (
              <Link href="/app/my-requests" className="btn">
                First page
              </Link>
            )}
            {nextCursor && (
              <Link className="btn" href={'/app/my-requests?cursor=' + nextCursor}>
                Next page
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
