import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  can,
  CONTRACTOR_DOCUMENT_TYPES,
  documentProblemText,
  feature,
  rateText,
  SUSPENSION_REASON_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type ContractorDocumentType,
  type WorkOrderStatus,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { contractorDetail, contractorUserOptions } from '@/lib/contractors';
import { contractorScorecard } from '@/lib/contractor-scorecard';
import { contractorBadge, documentBadge, documentStatusText } from '@/lib/contractors-format';
import { daysText } from '@/lib/contracts-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import { BankingPanel } from '../banking-panel';
import { DocumentForm } from '../document-form';
import { RequestForm } from '../request-form';
import { StatusActions } from '../status-actions';
import { ScorecardTiles } from '../scorecard-tiles';
import { UsersEditor } from '../users-editor';
import styles from '../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Contractor' };

/** A contractor: its standing, documents, people and jobs, after `contractors-02-profile`. */
export default async function ContractorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) notFound();
  const { id } = await params;
  const contractor = await contractorDetail(id);
  if (!contractor) notFound();
  const manage = can(user, 'contractors.manage');
  // Jobs are shown only to people who may see jobs, and only the ones at the sites they may see.
  const seesJobs = can(user, 'work_orders.read');
  const [options, scorecard] = await Promise.all([
    manage ? contractorUserOptions() : Promise.resolve([]),
    contractorScorecard(id),
  ]);
  const required = new Set(contractor.requiredDocuments);
  const missing = contractor.problems.filter((problem) => problem.problem === 'missing');

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <p className="sm muted">
            <Link href="/app/contractors">Contractors</Link> / {contractor.number}
          </p>
          <p className="sm muted">
            {contractor.trades.join(' · ') || 'No trades listed'}
            {contractor.approvedAt ? ` · approved ${longDay(contractor.approvedAt.slice(0, 10))}` : ''}
          </p>
          <h1 className="page-title">
            {contractor.name}{' '}
            <span className={'badge ' + contractorBadge(contractor.status)}>
              {contractor.status === 'suspended' && contractor.suspendedReason
                ? SUSPENSION_REASON_LABELS[contractor.suspendedReason]
                : contractor.status === 'onboarding'
                  ? 'Onboarding'
                  : contractor.status === 'approved'
                    ? 'Approved'
                    : contractor.status === 'suspended'
                      ? 'Suspended'
                      : 'Inactive'}
            </span>
            {contractor.preferred && <span className="badge outline"> Preferred</span>}
          </h1>
        </div>
        {manage && (
          <div className="page-actions">
            <Link className="btn" href={`/app/contractors/${contractor.id}/edit`}>
              Edit details
            </Link>
          </div>
        )}
      </div>

      {contractor.status === 'suspended' && (
        <p className="callout warning">
          {contractor.suspendedReason === 'manual'
            ? 'This contractor was suspended by a person, so it can’t be given new jobs until it is reinstated.'
            : `This contractor was suspended automatically and can’t be given new jobs. ${documentProblemText(contractor.problems)}`.trim()}
        </p>
      )}
      {contractor.status === 'approved' && contractor.watch && (
        <p className="callout warning">
          <span>
            <strong>
              {contractor.watch.label} {contractor.watch.status === 'expired' ? 'ran out' : 'runs out'}{' '}
              {daysText(contractor.watch.daysLeft)} ({longDay(contractor.watch.on)}).
            </strong>{' '}
            {contractor.watch.status === 'expired'
              ? 'It will be suspended at the next check unless a current certificate is added.'
              : 'It will be suspended automatically, and new jobs blocked, unless a renewed certificate is added.'}
          </span>
        </p>
      )}
      {contractor.status === 'onboarding' && (
        <p className="callout">
          {missing.length || contractor.problems.length
            ? `Not ready to approve. ${documentProblemText(contractor.problems)}`
            : 'Its documents are in date. Approve it to start giving it jobs.'}
        </p>
      )}

      {manage && (
        <section className="card card-b stack g2" aria-label="Approval">
          <StatusActions
            id={contractor.id}
            version={contractor.version}
            status={contractor.status}
            problems={contractor.problems}
            openJobs={contractor.openJobs}
          />
        </section>
      )}

      {scorecard && <ScorecardTiles card={scorecard} title="Scorecard, last 12 months" />}

      <div className={styles.split}>
        {seesJobs && (
          <section className="card">
            <div className="card-h">
              <h2 className="h3">Jobs</h2>
              <span className="sm muted">
                {contractor.openJobs} open · {contractor.totalJobs} in all
              </span>
            </div>
            {contractor.jobs.length === 0 ? (
              <p className="card-b muted">No jobs have been sent to this contractor yet.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Jobs" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Jobs sent to this contractor</caption>
                  <thead>
                    <tr>
                      <th scope="col">Ref</th>
                      <th scope="col">Job</th>
                      <th scope="col">Site</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contractor.jobs.map((job) => (
                      <tr key={job.id}>
                        <td>
                          <Link href={`/app/work-orders/${job.id}`}>{job.number}</Link>
                        </td>
                        <td>{job.title}</td>
                        <td>{job.location}</td>
                        <td>{WORK_ORDER_STATUS_LABELS[job.status as WorkOrderStatus] ?? job.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <section className="card">
          <div className="card-h">
            <h2 className="h3">Company</h2>
          </div>
          <dl className={'card-b ' + styles.facts}>
            <dt>Contact</dt>
            <dd>{[contractor.contactName, contractor.contactPhone].filter(Boolean).join(' · ') || '—'}</dd>
            <dt>Email</dt>
            <dd>{contractor.contactEmail ?? '—'}</dd>
            <dt>Coverage</dt>
            <dd>{contractor.coverage.join(', ') || '—'}</dd>
            <dt>Rates</dt>
            <dd>
              Day {rateText(contractor.rateDayMinor, contractor.currency)} · Out of hours{' '}
              {rateText(contractor.rateOutOfHoursMinor, contractor.currency)}
            </dd>
            <dt>Payment terms</dt>
            <dd>{contractor.paymentTermsDays === null ? '—' : `${contractor.paymentTermsDays} days`}</dd>
            {contractor.address && (
              <>
                <dt>Address</dt>
                <dd style={{ whiteSpace: 'pre-wrap' }}>{contractor.address}</dd>
              </>
            )}
            {contractor.companyNumber && (
              <>
                <dt>Company number</dt>
                <dd>{contractor.companyNumber}</dd>
              </>
            )}
            {contractor.vatNumber && (
              <>
                <dt>VAT number</dt>
                <dd>{contractor.vatNumber}</dd>
              </>
            )}
            <dt>Portal users</dt>
            <dd>{contractor.userCount}</dd>
            {contractor.notes && (
              <>
                <dt>Notes</dt>
                <dd style={{ whiteSpace: 'pre-wrap' }}>{contractor.notes}</dd>
              </>
            )}
          </dl>
        </section>
      </div>

      <section className="card" aria-labelledby="documents-title">
        <div className="card-h">
          <h2 className="h3" id="documents-title">
            Compliance documents
          </h2>
          <span className="sm muted">
            Must hold:{' '}
            {[...required]
              .map((key) => CONTRACTOR_DOCUMENT_TYPES[key as ContractorDocumentType]?.label ?? key)
              .join(', ') || 'nothing in particular'}
          </span>
        </div>
        {contractor.documents.length === 0 && missing.length === 0 ? (
          <p className="card-b muted">No documents on file.</p>
        ) : (
          <ul className="card-b stack g2" aria-label="Documents">
            {missing.map((problem) => (
              <li className="row g2" key={problem.typeKey}>
                <Icon name="warning" />
                <span>
                  {problem.label} <span className={'badge danger'}>Missing</span>
                </span>
              </li>
            ))}
            {contractor.documents.map((document) => (
              <li className="row g2" key={document.id} style={{ justifyContent: 'space-between' }}>
                <div>
                  <Link href={`/app/contractors/${contractor.id}/documents/${document.id}`}>{document.label}</Link>
                  {required.has(document.typeKey) && <span className="sm muted"> · required</span>}
                  <div className="sm muted">
                    {document.reference ? `${document.reference} · ` : ''}
                    {document.expiresOn ? `runs out ${longDay(document.expiresOn)}` : 'doesn’t run out'}
                    {document.fileCount
                      ? ` · ${document.fileCount} ${document.fileCount === 1 ? 'file' : 'files'}`
                      : ''}
                  </div>
                </div>
                {document.pendingCheck ? (
                  <span className="badge warning">Sent by the contractor, to check</span>
                ) : (
                  <span className={'badge ' + documentBadge(document.status)}>
                    {documentStatusText(document.status, document.daysLeft)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {contractor.requests.some((request) => !request.fulfilledAt) && (
          <div className="card-b stack g2">
            <h3 className="medium">Asked for, not yet received</h3>
            <ul className="stack g2" aria-label="Open requests">
              {contractor.requests
                .filter((request) => !request.fulfilledAt)
                .map((request) => (
                  <li key={request.id}>
                    {request.label}
                    <span className="sm muted">
                      {' '}
                      · asked {longDay(request.requestedAt.slice(0, 10))}
                      {request.dueOn ? `, needed by ${longDay(request.dueOn)}` : ''}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </section>

      {manage && (
        <div className={styles.split}>
          <section className="card">
            <div className="card-h">
              <h2 className="h3">Add a document</h2>
            </div>
            <DocumentForm contractorId={contractor.id} currency={contractor.currency} />
          </section>
          <section className="card">
            <div className="card-h">
              <h2 className="h3">Ask for a document</h2>
            </div>
            <RequestForm contractorId={contractor.id} hasEmail={Boolean(contractor.contactEmail)} />
          </section>
        </div>
      )}

      <div className={styles.split}>
        <section className="card">
          <div className="card-h">
            <h2 className="h3">People</h2>
          </div>
          <UsersEditor contractorId={contractor.id} people={contractor.users} options={options} canManage={manage} />
        </section>
        {can(user, 'contractors.banking') && (
          <section className="card">
            <div className="card-h">
              <h2 className="h3">Bank details</h2>
            </div>
            <BankingPanel contractorId={contractor.id} hasBanking={contractor.hasBanking} />
          </section>
        )}
      </div>
    </div>
  );
}
