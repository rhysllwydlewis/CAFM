import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature, localDate } from '@fmstead/shared';
import { inspectionPlaces, inspectionSchedules, inspectionTemplates, roundAssignees } from '@/lib/inspections';
import { everyLabel } from '@/lib/inspections-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import styles from '../inspections.module.css';
import { ScheduleForm } from './schedule-form';
import { ScheduleSwitch } from './schedule-switch';

export const metadata: Metadata = { title: 'Inspection schedules' };

export default async function InspectionSchedulesPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const manage = can(user, 'inspections.manage');
  const [items, templates, places, assignees] = await Promise.all([
    inspectionSchedules(),
    manage ? inspectionTemplates() : Promise.resolve([]),
    manage ? inspectionPlaces() : Promise.resolve([]),
    manage ? roundAssignees() : Promise.resolve([]),
  ]);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">Inspection schedules</h1>
          <p className="page-sub">Inspections that come round on their own, raised ahead of each due day.</p>
        </div>
      </div>
      <div className="card">
        {items.length === 0 ? (
          <p className="card-b muted">No schedules yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Schedules" tabIndex={0}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Schedule</th>
                  <th scope="col">Form</th>
                  <th scope="col">Place</th>
                  <th scope="col">How often</th>
                  <th scope="col">Next due</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.templateName}</td>
                    <td>{item.locationName}</td>
                    <td>{everyLabel(item.unit, item.interval)}</td>
                    <td>{item.nextDueOn ? longDay(item.nextDueOn) : '–'}</td>
                    <td>{manage ? <ScheduleSwitch item={item} /> : item.active ? 'On' : 'Off'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {manage && (
        <ScheduleForm
          templates={templates.map(({ id, name }) => ({ id, name }))}
          places={places}
          assignees={assignees}
          today={localDate(new Date(), 'Europe/London')}
        />
      )}
    </div>
  );
}
