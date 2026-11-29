import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature, INSPECTION_ACTION_STATUSES } from '@fmstead/shared';
import { inspectionActions } from '@/lib/inspections';
import { ACTION_STATUS_LABELS } from '@/lib/inspections-format';
import { currentUser } from '@/lib/session';
import styles from '../inspections.module.css';
import { ActionRow } from './action-row';

export const metadata: Metadata = { title: 'Inspection actions' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

export default async function InspectionActionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const input = await searchParams;
  const status = INSPECTION_ACTION_STATUSES.find((key) => key === one(input.status));
  const mine = one(input.mine) === '1';
  const items = await inspectionActions(status, mine);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">Inspection actions</h1>
          <p className="page-sub">Things to put right that inspections found.</p>
        </div>
      </div>
      <form className="card" method="get" aria-label="Filter actions">
        <div className={styles.filters}>
          <div className="field">
            <label className="label" htmlFor="act-status">
              Status
            </label>
            <select id="act-status" name="status" className={styles.control} defaultValue={status ?? ''}>
              <option value="">All</option>
              {INSPECTION_ACTION_STATUSES.map((key) => (
                <option key={key} value={key}>
                  {ACTION_STATUS_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          <label className="row g2">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} /> Given to me
          </label>
          <button type="submit" className="btn">
            Apply
          </button>
        </div>
      </form>
      <div className="card">
        {items.length === 0 ? (
          <p className="card-b muted">No actions match.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Actions" tabIndex={0}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Inspection</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Due</th>
                  <th scope="col">Given to</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <ActionRow key={item.id} item={item} canWork={can(user, 'inspections.perform')} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
