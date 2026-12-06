import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  feature,
  listRequestsSchema,
  parseColumnKeys,
  parseGroup,
  REQUEST_CHANNEL_LABELS,
  REQUEST_SORTS,
  type ReportLocation,
  type RequestView,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { currentUser } from '@/lib/session';
import { ListViewBar } from '@/components/list-view-bar';
import { catalogue, readHelpdesk, requestPage } from '@/lib/helpdesk';
import { QueueLocationFilter } from './queue-location-filter';
import { RequestForm } from './request-form';
import { ListDisplayFields } from '@/components/list-display';
import { REQUEST_COLUMNS, REQUEST_GROUPS } from './request-columns';
import { RequestBoard, type WorkflowView } from './request-board';
import { RequestTable } from './request-table';
import styles from './helpdesk.module.css';

export const metadata: Metadata = { title: 'Helpdesk' };
const SORT_LABELS = { created: 'Date logged', priority: 'Priority', number: 'Number', title: 'Title' } as const;
const views: [RequestView, string][] = [
  ['open', 'Open'],
  ['mine', 'Mine'],
  ['unassigned', 'Unassigned'],
  ['at_risk', 'At risk'],
  ['all', 'All'],
];

export default async function HelpdeskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'helpdesk') || !can(user, 'requests.read')) {
    return (
      <div className="page">
        <h1 className="page-title">Helpdesk</h1>
        <div className="card empty">
          <Icon name="locked" size={24} />
          <p>
            {feature(user.entitlements, 'helpdesk')
              ? 'Your role doesn’t include the Helpdesk queue.'
              : 'Helpdesk is locked for this organisation.'}
          </p>
          {can(user, 'requests.create') && feature(user.entitlements, 'helpdesk') && (
            <Link href="/app/my-requests" className="btn">
              My requests
            </Link>
          )}
        </div>
      </div>
    );
  }
  const input = await searchParams;
  const parsed = listRequestsSchema.safeParse(Object.fromEntries(Object.entries(input).filter(([, value]) => value)));
  const filters = parsed.success ? parsed.data : listRequestsSchema.parse({});
  const params = new URLSearchParams();
  for (const key of ['view', 'q', 'locationId', 'category', 'channel', 'sort', 'dir', 'cursor'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  const board = input.layout === 'board';
  const apiParams = new URLSearchParams(params);
  if (board) {
    // The board shows what it finds all in one go.
    apiParams.delete('cursor');
    apiParams.set('limit', '100');
  }
  const apiQuery = apiParams.toString();
  // Grouping and columns only change how the page is shown, so the API never sees them.
  const group = parseGroup(input.groupby, REQUEST_GROUPS);
  if (group) params.set('groupby', group);
  const cols = parseColumnKeys(input.cols);
  if (cols.length) params.set('cols', cols.join(','));
  const operator = can(user, 'requests.create') && can(user, 'requests.manage');
  const filterQuery = filters.locationId ? '?locationId=' + filters.locationId : '';
  const [data, types, queueFilters] = await Promise.all([
    requestPage('requests', '?' + apiQuery),
    operator && input.log === '1' ? catalogue() : null,
    readHelpdesk<{
      categories: string[];
      location: ReportLocation | null;
      statuses: { status: string; label: string; requireReason: boolean }[];
      workflow: WorkflowView | null;
    }>('/queue-filters' + filterQuery),
  ]);
  const currentView = filters.view;
  const stats = data.counts;
  const cards = stats
    ? [
        ['New (unassigned)', stats.unassigned, 'helpdesk'],
        ['At risk of breach', stats.atRisk, 'sla'],
        ['Logged today', stats.loggedToday, 'add'],
        ['First response (7 days)', stats.responseMinutes === null ? '—' : stats.responseMinutes + ' min', 'clock'],
        ['CSAT (7 days)', stats.rating === null ? '—' : stats.rating.toFixed(1) + ' / 5', 'approve'],
      ]
    : [];
  const viewHref = (view: RequestView) => {
    const next = new URLSearchParams(params);
    next.set('view', view);
    next.delete('cursor');
    if (board) next.set('layout', 'board');
    return '/app/helpdesk?' + next.toString();
  };
  if (data.cursorReset) params.delete('cursor');
  const layoutHref = (layout: 'list' | 'board') => {
    const next = new URLSearchParams(params);
    next.delete('cursor');
    if (layout === 'board') next.set('layout', 'board');
    return '/app/helpdesk?' + next.toString();
  };
  const next = new URLSearchParams(params);
  if (data.nextCursor) next.set('cursor', data.nextCursor);
  const { categories, location } = queueFilters;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Helpdesk</h1>
          {stats && (
            <p className="page-sub">
              {stats.open} open requests · {stats.atRisk} at risk of SLA breach
            </p>
          )}
        </div>
        <div className={'page-actions ' + styles.actions}>
          {can(user, 'settings.manage') && (
            <Link href="/app/helpdesk/settings" className="btn">
              <Icon name="settings" /> Request catalogue
            </Link>
          )}
          {operator && (
            <Link
              id="quick-log-trigger"
              href={'/app/helpdesk?' + new URLSearchParams([...params, ['log', '1']]).toString()}
              className="btn primary"
            >
              <Icon name="add" /> Log request
            </Link>
          )}
        </div>
      </div>
      <ListViewBar entity="requests" route="/app/helpdesk" query={input} user={user} />
      {cards.length > 0 && (
        <div className={styles.metrics}>
          {cards.map(([label, value, icon]) => (
            <section className="card card-b stack g2" key={label}>
              <div className="row g2 muted">
                <Icon name={String(icon)} />
                {label}
              </div>
              <strong className="page-title">{value}</strong>
            </section>
          ))}
        </div>
      )}
      <section className="card">
        <nav aria-label="Queue views" className={styles.filters}>
          {views.map(([view, label]) => (
            <Link
              key={view}
              className={'btn sm ' + (view === currentView ? 'primary' : 'ghost')}
              aria-current={view === currentView ? 'page' : undefined}
              href={viewHref(view)}
            >
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Layout" className={styles.filters}>
          <Link
            className={'btn sm ' + (board ? 'ghost' : 'primary')}
            aria-current={board ? undefined : 'page'}
            href={layoutHref('list')}
          >
            List
          </Link>
          <Link
            className={'btn sm ' + (board ? 'primary' : 'ghost')}
            aria-current={board ? 'page' : undefined}
            href={layoutHref('board')}
          >
            Board
          </Link>
        </nav>
        <form key={params.toString() + board} className={styles.filters}>
          <input type="hidden" name="view" value={currentView} />
          {board && <input type="hidden" name="layout" value="board" />}
          <label className="field">
            <span className="label">Search requests</span>
            <input className={styles.control} type="search" name="q" defaultValue={filters.q} />
          </label>
          <QueueLocationFilter key={location?.id ?? 'all-locations'} initial={location} />
          {categories.length > 0 && (
            <label className="field">
              <span className="label">Category</span>
              <select className={styles.control} name="category" defaultValue={filters.category ?? ''}>
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span className="label">Channel</span>
            <select className={styles.control} name="channel" defaultValue={filters.channel ?? ''}>
              <option value="">All channels</option>
              {Object.entries(REQUEST_CHANNEL_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Sort by</span>
            <select className={styles.control} name="sort" defaultValue={filters.sort}>
              {REQUEST_SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Sort order</span>
            <select className={styles.control} name="dir" defaultValue={filters.dir ?? ''}>
              <option value="">Default</option>
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
          <ListDisplayFields columns={REQUEST_COLUMNS} groups={REQUEST_GROUPS} group={group} chosen={input.cols} />
          <button type="submit" className="btn">
            Apply filters
          </button>
        </form>
        {data.cursorReset && <p className="card-b muted">The list changed. Showing the first page.</p>}
        {board ? (
          <div className="card-b">
            <RequestBoard items={data.items} now={Date.now()} workflow={queueFilters.workflow} />
            {data.nextCursor && <p className="sm muted">Showing the first 100. Use the list to see the rest.</p>}
          </div>
        ) : (
          <RequestTable
            items={data.items}
            now={Date.now()}
            columns={input.cols}
            group={group}
            bulk={can(user, 'requests.manage')}
            bulkStatuses={queueFilters.statuses}
            statusLabels={queueFilters.workflow?.labels}
          />
        )}
        {!board && (data.nextCursor || params.has('cursor')) && (
          <div className="card-b row g2">
            {params.has('cursor') && (
              <Link className="btn" href={viewHref(currentView)}>
                First page
              </Link>
            )}
            {data.nextCursor && (
              <Link className="btn" href={'/app/helpdesk?' + next.toString()}>
                Next page
              </Link>
            )}
          </div>
        )}
      </section>
      {operator && input.log === '1' && types && (
        <RequestForm
          staff
          data={types}
          returnTo={
            '/app/helpdesk?' + (board ? new URLSearchParams([...params, ['layout', 'board']]) : params).toString()
          }
        />
      )}
    </div>
  );
}
