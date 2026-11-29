import type { Metadata } from 'next';
import Link from 'next/link';
import { can, feature, INSPECTION_STATUSES } from '@fmstead/shared';
import { inspectionList } from '@/lib/inspections';
import { outcomeBadge, outcomeLabel, STATUS_LABELS } from '@/lib/inspections-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import styles from './inspections.module.css';

export const metadata: Metadata = { title: 'Inspections and audits' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

export default async function InspectionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'inspections' }) });
  }
  const input = await searchParams;
  const requested = one(input.status);
  const status = INSPECTION_STATUSES.find((key) => key === requested);
  const mine = one(input.mine) === '1';
  const items = await inspectionList(status, mine);
  const manage = can(user, 'inspections.manage');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <h1 className="page-title">Inspections and audits</h1>
          <p className="page-sub">Checks of a place or an asset against a form, with a result for each.</p>
        </div>
        <div className={styles.actions}>
          <Link href="/app/inspections/actions" className="btn">
            Actions
          </Link>
          <Link href="/app/inspections/rounds" className="btn">
            Building rounds
          </Link>
          <Link href="/app/inspections/schedules" className="btn">
            Schedules
          </Link>
          {manage && (
            <>
              <Link href="/app/inspections/forms" className="btn">
                Inspection forms
              </Link>
              <Link href="/app/inspections/new" className="btn primary">
                Start an inspection
              </Link>
            </>
          )}
        </div>
      </div>
      <form className="card" method="get" aria-label="Filter inspections">
        <div className={styles.filters}>
          <div className="field">
            <label className="label" htmlFor="insp-status">
              Status
            </label>
            <select id="insp-status" name="status" className={styles.control} defaultValue={status ?? ''}>
              <option value="">All</option>
              {INSPECTION_STATUSES.map((key) => (
                <option key={key} value={key}>
                  {STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          <label className="row g2">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} /> Assigned to me
          </label>
          <button type="submit" className="btn">
            Apply
          </button>
        </div>
      </form>
      <div className="card">
        {items.length === 0 ? (
          <p className="card-b muted">No inspections match.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Inspections" tabIndex={0}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Inspection</th>
                  <th scope="col">Form</th>
                  <th scope="col">Place</th>
                  <th scope="col">Due</th>
                  <th scope="col">Assigned to</th>
                  <th scope="col">Status</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link href={`/app/inspections/${item.id}`}>{item.number}</Link>
                    </td>
                    <td>{item.templateName}</td>
                    <td>{item.locationName}</td>
                    <td>{item.scheduledOn ? longDay(item.scheduledOn) : 'No date'}</td>
                    <td>{item.assigneeName ?? 'Unassigned'}</td>
                    <td>{STATUS_LABELS[item.status]}</td>
                    <td>
                      {item.outcome ? (
                        <span className={'badge ' + outcomeBadge(item.outcome)}>
                          {outcomeLabel(item.outcome)}
                          {item.scorePercent !== null ? `, ${item.scorePercent}%` : ''}
                        </span>
                      ) : (
                        '–'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
