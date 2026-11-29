import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  can,
  COMPLIANCE_RESULT_LABELS,
  COMPLIANCE_STATUS_LABELS,
  feature,
  REMEDIAL_SEVERITY_LABELS,
} from '@fmstead/shared';
import { complianceRequirement } from '@/lib/compliance';
import { severityBadge, statusBadge } from '@/lib/compliance-matrix';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import styles from '../compliance.module.css';

export const metadata: Metadata = { title: 'Compliance requirement' };

const day = (value: string | null) => (value ? longDay(value) : '—');

export default async function RequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.read')) notFound();
  const item = await complianceRequirement((await params).id);
  if (!item) notFound();

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/compliance">Compliance</Link>
          </p>
          <h1 className="page-title">
            {item.type.name} · {item.location.name}
          </h1>
          <p className="page-sub">
            <span className={'badge ' + statusBadge(item.status)}>{COMPLIANCE_STATUS_LABELS[item.status]}</span>
            {item.asset && ` · ${item.asset.number} ${item.asset.name}`}
            {item.dueOn && ` · next due ${longDay(item.dueOn)}`}
          </p>
        </div>
      </div>

      <section className="card card-b">
        <h2 className="h3">Details</h2>
        <dl className="stack g2">
          <div>
            <dt className="sm muted">Legislation</dt>
            <dd>{item.type.legislation ?? '—'}</dd>
          </div>
          <div>
            <dt className="sm muted">Responsible</dt>
            <dd>{item.responsible?.name ?? '—'}</dd>
          </div>
          <div>
            <dt className="sm muted">Contractor</dt>
            <dd>{item.contractorName ?? '—'}</dd>
          </div>
          {item.notApplicable && (
            <div>
              <dt className="sm muted">Not applicable because</dt>
              <dd>{item.notApplicableWhy}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="card">
        <h2 className="h3 card-b">Certificates</h2>
        {item.certificates.length === 0 ? (
          <p className="card-b muted">No certificate has been recorded yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className="tbl">
              <caption className="sr-only">Certificates, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col">Issued</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Result</th>
                  <th scope="col">Issued by</th>
                </tr>
              </thead>
              <tbody>
                {item.certificates.map((cert) => (
                  <tr key={cert.id}>
                    <td>{cert.reference ?? '—'}</td>
                    <td>{day(cert.issuedOn)}</td>
                    <td>{day(cert.expiresOn)}</td>
                    <td>{COMPLIANCE_RESULT_LABELS[cert.result]}</td>
                    <td>{cert.issuedBy ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="h3 card-b">Remedial actions</h2>
        {item.remedials.length === 0 ? (
          <p className="card-b muted">No remedial actions.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className="tbl">
              <caption className="sr-only">Remedial actions</caption>
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {item.remedials.map((action) => (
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
    </div>
  );
}
