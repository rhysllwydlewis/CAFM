import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, COMPLIANCE_RESULT_LABELS, feature, REMEDIAL_SEVERITY_LABELS } from '@fmstead/shared';
import { AttachmentPanel } from '@/components/attachment-panel';
import { attachmentList } from '@/lib/attachments';
import { complianceRequirement } from '@/lib/compliance';
import { severityBadge } from '@/lib/compliance-matrix';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import styles from '../../../compliance.module.css';

export const metadata: Metadata = { title: 'Compliance certificate' };

const day = (value: string | null) => (value ? longDay(value) : '—');

/** One certificate: what it says, the actions it raised, and the scan or photo kept as evidence. */
export default async function CertificatePage({ params }: { params: Promise<{ id: string; certId: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.read')) notFound();
  const { id, certId } = await params;
  const item = await complianceRequirement(id);
  const certificate = item?.certificates.find((c) => c.id === certId);
  if (!item || !certificate) notFound();
  const files = await attachmentList(`/compliance/certificates/${encodeURIComponent(certId)}/attachments`);
  const raised = item.remedials.filter((action) => action.certificateId === certId);
  const title = certificate.reference ?? `${item.type.name} certificate`;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/compliance">Compliance</Link> ›{' '}
            <Link href={`/app/compliance/${item.id}`}>{item.type.name}</Link>
          </p>
          <h1 className="page-title">
            {title} · {item.location.name}
          </h1>
          <p className="page-sub">
            {item.type.name}, issued {day(certificate.issuedOn)}
            {certificate.expiresOn && `, expires ${day(certificate.expiresOn)}`}
          </p>
        </div>
      </div>

      <section className="card card-b">
        <h2 className="h3">Details</h2>
        <dl className="stack g2">
          <div>
            <dt className="sm muted">Result</dt>
            <dd>{COMPLIANCE_RESULT_LABELS[certificate.result]}</dd>
          </div>
          <div>
            <dt className="sm muted">Place</dt>
            <dd>
              {item.location.name}
              {item.asset && ` · ${item.asset.number} ${item.asset.name}`}
            </dd>
          </div>
          <div>
            <dt className="sm muted">Issued by</dt>
            <dd>{certificate.issuedBy ?? '—'}</dd>
          </div>
          <div>
            <dt className="sm muted">Notes</dt>
            <dd>{certificate.notes ?? '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <h2 className="h3 card-b">Remedial actions from this certificate</h2>
        {raised.length === 0 ? (
          <p className="card-b muted">This certificate raised no remedial actions.</p>
        ) : (
          <div
            className={styles.tableWrap}
            role="region"
            aria-label="Remedial actions from this certificate"
            tabIndex={0}
          >
            <table className="tbl">
              <caption className="sr-only">Remedial actions from this certificate</caption>
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {raised.map((action) => (
                  <tr key={action.id}>
                    <td>{action.title}</td>
                    <td>
                      <span className={'badge ' + severityBadge(action.severity)}>
                        {REMEDIAL_SEVERITY_LABELS[action.severity]}
                      </span>
                    </td>
                    <td>
                      {longDay(action.dueOn)}
                      {action.overdue && <span className="badge danger"> Overdue</span>}
                    </td>
                    <td>{action.status.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AttachmentPanel
        path={`/compliance/certificates/${certId}/attachments`}
        items={files}
        canUpload={can(user, 'compliance.manage')}
      />
    </div>
  );
}
