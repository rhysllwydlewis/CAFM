import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionRecord } from '@/lib/inspections';
import { outcomeBadge, outcomeLabel, STATUS_LABELS } from '@/lib/inspections-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import { InspectionForm } from './inspection-form';

export const metadata: Metadata = { title: 'Inspection' };

export default async function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const record = await inspectionRecord((await params).id);
  if (!record) notFound();
  const open = record.status === 'scheduled' || record.status === 'in_progress';
  // The API lets only the assignee, or a manager, record answers; an unassigned inspection is open to anyone who can
  // carry them out. Anyone else sees it read-only instead of filling it in and being refused on save.
  const mayAnswer = can(user, 'inspections.manage') || !record.assigneeId || record.assigneeId === user.membershipId;
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">
            {record.number}: {record.templateName}
          </h1>
          <p className="page-sub">
            {record.locationName}. {STATUS_LABELS[record.status]}
            {record.scheduledOn ? `, due ${longDay(record.scheduledOn)}` : ''}.{' '}
            {record.outcome && (
              <span className={'badge ' + outcomeBadge(record.outcome)}>
                {outcomeLabel(record.outcome)}
                {record.scorePercent !== null ? `, ${record.scorePercent}%` : ''}
              </span>
            )}
          </p>
        </div>
      </div>
      <InspectionForm
        id={record.id}
        version={record.version}
        sections={record.sections}
        answers={record.answers}
        files={record.files}
        editable={open && can(user, 'inspections.perform') && mayAnswer}
        canCancel={open && can(user, 'inspections.manage')}
      />
      {record.actions.length > 0 && (
        <section className="card" aria-labelledby="insp-actions">
          <div className="card-h">
            <h2 id="insp-actions">Actions to put right</h2>
          </div>
          <ul className="card-b stack g2">
            {record.actions.map((action) => (
              <li key={action.id}>
                {action.title} ({action.priority}, due {longDay(action.dueOn)}, {action.status.replace('_', ' ')})
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
