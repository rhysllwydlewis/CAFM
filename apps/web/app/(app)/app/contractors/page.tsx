import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  CONTRACTOR_STATUSES,
  CONTRACTOR_STATUS_LABELS,
  feature,
  type ContractorRanking,
  type ContractorStatus,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { contractorList } from '@/lib/contractors';
import { contractorRanking } from '@/lib/contractor-scorecard';
import { figureText, figureTone } from '@/lib/contractor-scorecard-format';
import { contractorBadge, contractorStatusText } from '@/lib/contractors-format';
import { daysText } from '@/lib/contracts-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import styles from '../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Contractors' };

function FigureCell({ measure, card }: { measure: 'attendance' | 'firstTimeFix' | 'csat'; card?: ContractorRanking }) {
  const figure = card?.[measure];
  if (!figure || figure.value === null) return <td>—</td>;
  const tone = figureTone(figure);
  const className = tone === 'good' ? styles.onTarget : tone === 'near' ? styles.dueSoon : styles.past;
  return (
    <td>
      <span className={className}>{figureText(measure, figure)}</span>
      <span className="sr-only">
        {tone === 'good' ? ', on target' : tone === 'near' ? ', close to target' : ', below target'}
      </span>
    </td>
  );
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

/** The contractor directory, after `contractors-01-directory`. */
export default async function ContractorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  const input = await searchParams;
  const status = CONTRACTOR_STATUSES.find((key) => key === one(input.status)) as ContractorStatus | undefined;
  const q = one(input.q)?.slice(0, 120);
  const trade = one(input.trade)?.slice(0, 60);
  const area = one(input.area)?.slice(0, 80);
  const preferred = one(input.preferred) === '1';
  const seesJobs = can(user, 'work_orders.read');

  const [everything, found, ranked] = await Promise.all([
    contractorList(),
    contractorList({ q, status, trade, area, preferred }),
    contractorRanking(),
  ]);
  const scores = new Map(ranked.map((item) => [item.contractorId, item]));
  const { counts } = everything;
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const watching = everything.items.filter((item) => item.status === 'approved' && item.watch);
  const suspended = everything.items.filter((item) => item.status === 'suspended');
  const cards = [
    { label: 'Approved contractors', value: String(counts.approved), icon: 'contractor', note: `of ${total}` },
    {
      label: 'Documents running out',
      value: String(watching.length),
      icon: 'warning',
      note: watching.length ? 'within 30 days, or already out' : 'none in the next 30 days',
    },
    {
      label: 'Suspended',
      value: String(counts.suspended),
      icon: 'warning',
      note: suspended.length
        ? suspended
            .map((item) => item.name)
            .slice(0, 2)
            .join(', ')
        : 'none',
    },
    { label: 'Onboarding', value: String(counts.onboarding), icon: 'user', note: 'not yet approved' },
  ];

  return (
    <div className="page stack g4">
      <div className={`page-head ${styles.headWrap}`}>
        <div>
          <h1 className="page-title">Contractors</h1>
          <p className="page-sub">
            {total} {total === 1 ? 'contractor' : 'contractors'} · {counts.approved} approved
            {counts.suspended ? ` · ${counts.suspended} suspended` : ''}
          </p>
        </div>
        {(can(user, 'contractors.manage') || can(user, 'contractors.read')) && (
          <div className="page-actions">
            <Link className="btn" href="/app/contractors/rfqs">
              Requests for quote
            </Link>
            <Link className="btn" href="/app/contractors/document-requests">
              Requests for documents
            </Link>
            <Link className="btn" href="/app/contractors/on-site">
              On site now
            </Link>
            {can(user, 'locations.read') && (
              <Link className="btn" href="/app/contractors/site-rules">
                Site rules
              </Link>
            )}

            {can(user, 'contractors.manage') && (
              <Link className="btn primary" href="/app/contractors/new">
                Add a contractor
              </Link>
            )}
          </div>
        )}
      </div>

      <div className={styles.metrics}>
        {cards.map((card) => (
          <section className="card card-b stack g2" key={card.label}>
            <div className="row g2 muted">
              <Icon name={card.icon} />
              {card.label}
            </div>
            <strong className="page-title">{card.value}</strong>
            <span className="sm muted">{card.note}</span>
          </section>
        ))}
      </div>

      <section className="card">
        <form className={styles.filters} role="search" aria-label="Find contractors">
          <label className="field">
            <span className="label">Search</span>
            <input className={styles.control} name="q" defaultValue={q} maxLength={120} placeholder="Name or trade" />
          </label>
          <label className="field">
            <span className="label">Trade</span>
            <select className={styles.control} name="trade" defaultValue={trade ?? ''}>
              <option value="">All</option>
              {everything.trades.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Area</span>
            <select className={styles.control} name="area" defaultValue={area ?? ''}>
              <option value="">All</option>
              {everything.areas.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Status</span>
            <select className={styles.control} name="status" defaultValue={status ?? ''}>
              <option value="">All</option>
              {CONTRACTOR_STATUSES.map((key) => (
                <option key={key} value={key}>
                  {CONTRACTOR_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="row g2">
            <input type="checkbox" name="preferred" value="1" defaultChecked={preferred} />
            <span>Preferred only</span>
          </label>
          <button className="btn" type="submit">
            Filter
          </button>
        </form>
        {found.items.length === 0 ? (
          <p className="card-b muted">No contractors match.</p>
        ) : (
          <div className={styles.tableWrap + ' ' + styles.wide} role="region" aria-label="Contractors" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Contractors</caption>
              <thead>
                <tr>
                  <th scope="col">Contractor</th>
                  <th scope="col">Trades</th>
                  <th scope="col">Accreditations</th>
                  <th scope="col">Status</th>
                  <th scope="col">Rank</th>
                  <th scope="col">Attendance</th>
                  <th scope="col">First-time fix</th>
                  <th scope="col">Rating</th>
                  <th scope="col">Open jobs</th>
                </tr>
              </thead>
              <tbody>
                {found.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link href={`/app/contractors/${item.id}`}>{item.name}</Link>
                      {item.preferred && <span className="badge outline"> Preferred</span>}
                      <div className="sm muted">{item.number}</div>
                    </td>
                    <td>{item.trades.join(' · ') || '—'}</td>
                    <td>
                      {item.accreditations.length ? (
                        <span className="row g2 wrap">
                          {item.accreditations.map((name) => (
                            <span className="badge outline" key={name}>
                              {name}
                            </span>
                          ))}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={'badge ' + contractorBadge(item.status)}>
                        {contractorStatusText(item.status, item.suspendedReason)}
                      </span>
                      {item.status === 'approved' && item.watch && (
                        <div className={'sm ' + (item.watch.status === 'expired' ? styles.past : styles.dueSoon)}>
                          {item.watch.label}: {item.watch.status === 'expired' ? 'ran out' : 'runs out'}{' '}
                          {daysText(item.watch.daysLeft)}
                        </div>
                      )}
                    </td>
                    <td>{scores.get(item.id)?.rank ?? '—'}</td>
                    <FigureCell measure="attendance" card={scores.get(item.id)} />
                    <FigureCell measure="firstTimeFix" card={scores.get(item.id)} />
                    <FigureCell measure="csat" card={scores.get(item.id)} />
                    <td>{seesJobs ? item.openJobs : '—'}</td>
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
