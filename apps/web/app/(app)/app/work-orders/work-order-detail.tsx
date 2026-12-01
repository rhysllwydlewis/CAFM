import { Fragment } from 'react';
import Link from 'next/link';
import type { FieldDefinition } from '@fmstead/config-engine';
import { Icon } from '@fmstead/ui';
import type {
  Checklist,
  ChecklistTemplateItem,
  WorkOrderCosts,
  WorkOrderPhoto,
  WorkOrderRecord,
  WorkOrderSignature,
} from '@fmstead/shared';
import { requestTime } from '@/lib/helpdesk-format';
import { customFieldValue } from '../locations/location-custom-fields';
import { WorkOrderActions } from './work-order-actions';
import { WorkOrderCostsCard } from './work-order-costs';
import { ChecklistsCard, JobSheetCard, PhotosCard, SignOffCard } from './work-order-forms';
import { WorkOrderSla } from './work-order-sla';
import { PriorityBadge, StatusBadge } from './work-order-parts';
import styles from './work-orders.module.css';

const duration = (minutes: number) =>
  minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
const when = (value: string | null) => (value ? requestTime(value) : null);

export function WorkOrderDetail({
  record,
  canEdit,
  canAssign,
  canNote,
  showRequest,
  now,
  costs,
  canEditCosts,
  ratesEnabled = false,
  forms,
  memberId,
  companies = [],
}: {
  record: WorkOrderRecord<FieldDefinition>;
  canEdit: boolean;
  canAssign: boolean;
  canNote: boolean;
  showRequest: boolean;
  now: number;
  /** Set when the person may see costs. */
  costs?: WorkOrderCosts;
  canEditCosts: boolean;
  ratesEnabled?: boolean;
  /** The signed-in person, to know whether the job is theirs. */
  memberId: string;
  /** Approved companies from the contractor directory the job can be sent to. */
  companies?: { id: string; name: string; hasEmail: boolean }[];
  forms: {
    checklists: Checklist[];
    photos: WorkOrderPhoto[];
    signatures: WorkOrderSignature[];
    templates: ChecklistTemplateItem[];
  };
}) {
  const locked = record.status === 'closed' || record.status === 'cancelled';
  const times: [string, string | null][] = [
    ['Response due', when(record.responseDueAt)],
    ['Attendance due', when(record.attendDueAt)],
    ['Fix due', when(record.fixDueAt)],
    ['First response', when(record.firstResponseAt)],
    ['On site', when(record.attendedAt)],
    ['Completed', when(record.completedAt)],
    ['Verified', when(record.verifiedAt)],
    ['Closed', when(record.closedAt)],
  ];
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/work-orders">Work orders</Link>
          <div className="row wrap g2">
            <span className="ref">{record.number}</span>
            <StatusBadge item={record} />
            <PriorityBadge priority={record.priority} />
          </div>
          <h1 className="page-title">{record.title}</h1>
        </div>
      </div>
      <div className={styles.columns}>
        <div className="stack g3">
          <section className="card card-b stack g3">
            <h2 className="card-t">Details</h2>
            <p className={styles.bodyText}>{record.description}</p>
            <div className="row wrap g2 muted">
              <Icon name="location" />
              {record.location.name} · {record.location.code}
            </div>
            {record.asset && (
              <div className="row wrap g2">
                <Icon name="asset" />
                <Link href={'/app/assets/' + record.asset.id}>
                  {record.asset.name} · {record.asset.number}
                </Link>
              </div>
            )}
            <dl className="kv">
              <dt>Assigned to</dt>
              <dd>{record.assigneeName ?? 'Unassigned'}</dd>
              {record.request && (
                <>
                  <dt>Raised from</dt>
                  <dd>
                    {showRequest ? (
                      <Link href={'/app/helpdesk/' + record.request.id}>{record.request.number}</Link>
                    ) : (
                      record.request.number
                    )}
                  </dd>
                </>
              )}
              {record.contract && (
                <>
                  <dt>Contract</dt>
                  <dd>
                    <Link href={'/app/contracts/' + record.contract.id}>{record.contract.name}</Link> ·{' '}
                    {record.contract.number}
                  </dd>
                </>
              )}
              <dt>Raised by</dt>
              <dd>{record.createdByName ?? '—'}</dd>
              <dt>Raised</dt>
              <dd>{requestTime(record.createdAt)}</dd>
              {record.ppm && (
                <>
                  <dt>Planned maintenance</dt>
                  <dd>
                    {record.ppm.scheduleNumber}, due {record.ppm.dueOn}
                  </dd>
                </>
              )}
              {times.map(([label, value]) =>
                value ? (
                  <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ) : null,
              )}
              {record.slaPausedAt && (
                <>
                  <dt>SLA clock</dt>
                  <dd>Stopped since {requestTime(record.slaPausedAt)}</dd>
                </>
              )}
              {record.slaPausedMinutes > 0 && (
                <>
                  <dt>Time paused</dt>
                  <dd>{duration(record.slaPausedMinutes)} of business time, already added to the targets</dd>
                </>
              )}
              {record.customFields.map(({ definition, value }) => (
                <Fragment key={definition.key}>
                  <dt>{definition.label}</dt>
                  <dd>{customFieldValue(definition, value)}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
          <WorkOrderSla record={record} now={now} />
          <ChecklistsCard
            key={'checklists:' + record.id}
            jobId={record.id}
            initial={forms.checklists}
            templates={forms.templates}
            canAnswer={canNote}
            canEdit={canEdit}
            locked={locked}
          />
          <PhotosCard
            key={'photos:' + record.id}
            jobId={record.id}
            photos={forms.photos}
            canAdd={canNote}
            canRemove={canEdit}
            locked={locked}
          />
          <SignOffCard
            key={'signoff:' + record.id}
            jobId={record.id}
            status={record.status}
            initial={forms.signatures}
            canSign={canNote}
            isAssignee={record.assigneeId === memberId}
            canRemove={canEdit}
            locked={locked}
          />
          <JobSheetCard jobId={record.id} status={record.status} canEmail={canEdit} />
          {costs && (
            <WorkOrderCostsCard
              key={record.id}
              jobId={record.id}
              version={record.version}
              initial={costs}
              canEdit={canEditCosts}
              ratesEnabled={ratesEnabled}
              locked={locked}
            />
          )}
        </div>
        <section className="card card-b stack g3">
          <h2 className="card-t">Activity</h2>
          <ol className={styles.timeline}>
            {record.entries.map((entry) => (
              <li key={entry.id} className="stack g2">
                <div className="row wrap between g2">
                  <strong>{entry.author ?? 'FM Stead'}</strong>
                  <time className="muted sm" dateTime={entry.createdAt}>
                    {requestTime(entry.createdAt)}
                  </time>
                </div>
                {entry.internal && <span className="badge outline">Internal note</span>}
                <p className={styles.bodyText}>{entry.body}</p>
              </li>
            ))}
          </ol>
          <WorkOrderActions
            key={record.version + ':' + record.entries.length}
            record={record}
            canEdit={canEdit}
            canAssign={canAssign}
            canNote={canNote}
            companies={companies}
          />
        </section>
      </div>
    </div>
  );
}
