import type { Metadata } from 'next';
import {
  can,
  feature,
  rateText,
  PORTAL_JOB_TABS,
  PORTAL_JOB_TAB_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type WorkOrderStatus,
  type PortalJobTab,
  type PortalJob,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import type { OrganisationOption } from '@fmstead/shared';
import { apiGet } from '@/lib/api';
import { contractorPortal } from '@/lib/contractor-portal';
import { portalPerformance } from '@/lib/contractor-scorecard';
import { priorityNames } from '@/lib/terms';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import styles from '../contracts/contracts.module.css';
import { CertificateForm } from './certificate-form';
import { JobActions } from './job-actions';
import { JobPhotos } from './job-photos';
import { OrganisationSwitch } from './organisation-switch';
import { ScorecardTiles } from '../contractors/scorecard-tiles';

export const metadata: Metadata = { title: 'My jobs' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

/** "in 22 min", "in 3h", "in 2 days" or "2h ago": how long until a time, in the words of the mockup. */
function untilText(iso: string, now: number): { text: string; late: boolean } {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  const count = Math.abs(minutes);
  const text =
    count < 60 ? `${count} min` : count < 48 * 60 ? `${Math.round(count / 60)}h` : `${Math.round(count / 1440)} days`;
  return minutes >= 0 ? { text: `in ${text}`, late: false } : { text: `${text} ago`, late: true };
}

/** The contractor portal, after `contractors-03-portal`: a company's jobs, answered and moved on by its own people. */
export default async function ContractorPortalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'work_orders.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  const portal = await contractorPortal();
  if (!portal) {
    return (
      <div className="page stack g4">
        <h1 className="page-title">My jobs</h1>
        <p className="card card-b">
          Your account isn’t linked to a contractor company yet. Ask {user.tenant.name} to add you to yours.
        </p>
      </div>
    );
  }
  const input = await searchParams;
  const tab: PortalJobTab = PORTAL_JOB_TABS.find((key) => key === one(input.tab)) ?? 'new';
  const [names, performance, organisations] = await Promise.all([
    priorityNames(),
    portalPerformance(),
    apiGet('/auth/organisations').then(async (res) =>
      res.ok ? ((await res.json()) as OrganisationOption[]) : ([] as OrganisationOption[]),
    ),
  ]);
  const now = Date.now();
  const jobs = portal.jobs.filter((job) => job.tab === tab);
  const cards = [
    { label: 'New jobs to accept', value: portal.counts.new, icon: 'work-order' },
    { label: 'In progress', value: portal.counts.inProgress, icon: 'contractor' },
  ];

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Jobs from {portal.organisation}</h1>
          <p className="page-sub">
            {portal.company.name} · {portal.company.number}
          </p>
        </div>
      </div>

      {organisations.length > 1 && <OrganisationSwitch organisations={organisations} current={user.membershipId} />}

      <div className={styles.metrics}>
        {cards.map((card) => (
          <section className="card card-b stack g2" key={card.label}>
            <div className="row g2 muted">
              <Icon name={card.icon} />
              {card.label}
            </div>
            <strong className="page-title">{card.value}</strong>
          </section>
        ))}
      </div>

      {performance && <ScorecardTiles card={performance} title="Your performance, last 12 months" />}

      <section className="card">
        <form className="card-b row g2 wrap" role="search" aria-label="Job lists">
          <div className="seg" role="group" aria-label="Show jobs that are">
            {PORTAL_JOB_TABS.map((key) => (
              <button
                key={key}
                type="submit"
                name="tab"
                value={key}
                className={key === tab ? 'on' : undefined}
                aria-pressed={key === tab}
              >
                {PORTAL_JOB_TAB_LABELS[key]} ({portal.counts[key]})
              </button>
            ))}
          </div>
        </form>
        {tab === 'completed' && jobs.length < portal.counts.completed && (
          <p className="card-b muted" role="note">
            Showing the {jobs.length} most recent of {portal.counts.completed} finished jobs.
          </p>
        )}
        {jobs.length === 0 ? (
          <p className="card-b muted">No jobs here.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Jobs" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">{PORTAL_JOB_TAB_LABELS[tab]} jobs</caption>
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Job</th>
                  <th scope="col">Site and access</th>
                  <th scope="col">Priority</th>
                  <th scope="col">{tab === 'new' ? 'Respond by' : 'Fix by'}</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} priority={names[job.priority] ?? `P${job.priority}`} now={now} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="certificates-title">
        <div className="card-h">
          <h2 className="h3" id="certificates-title">
            Send a certificate
          </h2>
        </div>
        {portal.requests.length > 0 && (
          <div className="card-b stack g2">
            <h3 className="medium">{user.tenant.name} is waiting for</h3>
            <ul className="stack g2" aria-label="Documents asked for">
              {portal.requests.map((request) => (
                <li key={request.id}>
                  {request.label}
                  {request.dueOn ? <span className="sm muted"> · needed by {request.dueOn}</span> : null}
                  {request.note ? <p className="sm muted">{request.note}</p> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {portal.submitted.length > 0 && (
          <div className="card-b stack g2">
            <h3 className="medium">Waiting to be checked</h3>
            <ul className="stack g2" aria-label="Certificates waiting to be checked">
              {portal.submitted.map((document) => (
                <li key={document.id}>
                  {document.label}
                  <span className="sm muted">
                    {document.expiresOn ? ` · runs out ${document.expiresOn}` : ' · doesn’t run out'}
                    {document.fileCount === 0 ? ' · no file yet' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <CertificateForm organisation={user.tenant.name} askedFor={portal.requests[0]?.typeKey} />
      </section>

      {portal.notices.map((notice) => (
        <div className="callout" role="status" key={notice.id}>
          <Icon name="warning" />
          <div className="grow">
            Your <b>{notice.label}</b> {notice.status === 'expired' ? 'ran out' : 'runs out'}
            {notice.expiresOn ? ` on ${notice.expiresOn}` : ''}. Send {user.tenant.name} the renewal to keep receiving
            jobs.
          </div>
        </div>
      ))}
    </div>
  );
}

function JobRow({ job, priority, now }: { job: PortalJob; priority: string; now: number }) {
  const due = job.tab === 'new' ? job.respondBy : job.fixBy;
  const until = due ? untilText(due, now) : null;
  return (
    <tr>
      <td>
        <span className="mono">{job.number}</span>
      </td>
      <td>
        <span className="medium">{job.title}</span>
        {job.nteMinor !== null && <div className="sm muted">NTE {rateText(job.nteMinor, job.currency)}</div>}
        {job.statusLabel !== WORK_ORDER_STATUS_LABELS[job.status as WorkOrderStatus] && (
          <div className="sm muted">{job.statusLabel}</div>
        )}
        {job.pauseReason && <div className="sm muted">Paused</div>}
      </td>
      <td>
        {job.site}
        {job.place && <div className="sm">{job.place}</div>}
        {job.access && <div className="sm muted">{job.access}</div>}
      </td>
      <td>
        <span className={`prio p${job.priority}`}>{priority}</span>
      </td>
      <td>{until ? <span className={until.late ? styles.past : undefined}>{until.text}</span> : '—'}</td>
      <td>
        <JobActions id={job.id} number={job.number} canRespond={job.canRespond} moves={job.moves} />
        {(job.tab === 'accepted' || job.tab === 'awaiting') && <JobPhotos id={job.id} number={job.number} />}
      </td>
    </tr>
  );
}
