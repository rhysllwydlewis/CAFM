import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  COMPLIANCE_STATUS_LABELS,
  COMPLIANCE_STATUSES,
  feature,
  REMEDIAL_SEVERITY_LABELS,
  type ComplianceRemedialRecord,
  type ComplianceRequirementRecord,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { severityBadge, statusBadge } from '@/lib/compliance-matrix';
import { complianceRemedials, complianceRequirements } from '@/lib/compliance';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import { ComplianceCalendar } from './calendar';
import { ComplianceMatrix } from './matrix';
import styles from './compliance.module.css';

export const metadata: Metadata = { title: 'Compliance' };

const VIEWS = [
  ['matrix', 'Matrix'],
  ['register', 'Register'],
  ['calendar', 'Calendar'],
  ['remedials', 'Remedial actions'],
] as const;
type View = (typeof VIEWS)[number][0];

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CompliancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance_basic') || !can(user, 'compliance.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'compliance' }) });
  }
  const input = await searchParams;
  const requested = one(input.view);
  const view: View = VIEWS.some(([key]) => key === requested) ? (requested as View) : 'matrix';
  const status = COMPLIANCE_STATUSES.find((key) => key === one(input.status));
  const locationId = UUID.test(one(input.locationId) ?? '') ? one(input.locationId) : undefined;
  const typeId = UUID.test(one(input.typeId) ?? '') ? one(input.typeId) : undefined;
  const state = one(input.state) === 'closed' ? 'closed' : 'open';

  const all = await complianceRequirements();
  const counted = all.filter((item) => item.status !== 'not_applicable');
  const compliant = counted.filter((item) => item.status === 'compliant' || item.status === 'compliant_with_actions');
  const overdue = all.filter((item) => item.status === 'overdue').length;
  const dueSoon = all.filter((item) => item.status === 'due_soon').length;
  const percent = counted.length ? Math.round((compliant.length / counted.length) * 1000) / 10 : null;
  const openRemedials = all.reduce((total, item) => total + item.openRemedials, 0);
  // The newest certificate of each requirement is the evidence; one with no scan or photo kept is missing it.
  const evidenceMissing = counted.filter((item) => item.latestCertificate?.fileCount === 0).length;

  const cards = [
    { label: 'Compliant', value: percent === null ? '—' : percent.toFixed(1) + '%', icon: 'compliance' },
    { label: 'Overdue', value: String(overdue), icon: 'warning' },
    { label: 'Due soon', value: String(dueSoon), icon: 'calendar' },
    { label: 'Open remedial actions', value: String(openRemedials), icon: 'reactive' },
    { label: 'Evidence missing', value: String(evidenceMissing), icon: 'document', note: 'certificates not uploaded' },
  ];

  const register: ComplianceRequirementRecord[] =
    view === 'register'
      ? locationId || typeId || status
        ? await complianceRequirements({ locationId, typeId, status })
        : all
      : [];
  const remedials: ComplianceRemedialRecord[] = view === 'remedials' ? await complianceRemedials(state) : [];

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Compliance</h1>
          <p className="page-sub">
            {all.length} {all.length === 1 ? 'requirement' : 'requirements'}
            {percent !== null && ` · ${percent.toFixed(1)}% compliant`} · {overdue} overdue
          </p>
        </div>
        <div className="row g2">
          <a className="btn" href="/app/compliance/export" download>
            Export evidence pack
          </a>
          {can(user, 'compliance.manage') && (
            <Link className="btn primary" href="/app/compliance/new">
              Add a requirement
            </Link>
          )}
        </div>
      </div>

      <div className={styles.metrics}>
        {cards.map((card) => (
          <section className="card card-b stack g2" key={card.label}>
            <div className="row g2 muted">
              <Icon name={card.icon} />
              {card.label}
            </div>
            <strong className="page-title">{card.value}</strong>
            {card.note && <span className="sm muted">{card.note}</span>}
          </section>
        ))}
      </div>

      <section className="card">
        <nav aria-label="Compliance views" className={styles.filters}>
          {VIEWS.map(([key, label]) => (
            <Link
              key={key}
              className={'btn sm ' + (key === view ? 'primary' : 'ghost')}
              aria-current={key === view ? 'page' : undefined}
              href={key === 'matrix' ? '/app/compliance' : `/app/compliance?view=${key}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {view === 'matrix' && <ComplianceMatrix requirements={all} />}

        {view === 'calendar' && <ComplianceCalendar requirements={all} />}

        {view === 'register' && (
          <>
            <nav aria-label="Filter by status" className={styles.filters}>
              <Link className={'btn sm ' + (!status ? 'primary' : 'ghost')} href="/app/compliance?view=register">
                All
              </Link>
              {COMPLIANCE_STATUSES.map((key) => (
                <Link
                  key={key}
                  className={'btn sm ' + (key === status ? 'primary' : 'ghost')}
                  aria-current={key === status ? 'true' : undefined}
                  href={`/app/compliance?view=register&status=${key}`}
                >
                  {COMPLIANCE_STATUS_LABELS[key]}
                </Link>
              ))}
            </nav>
            {register.length === 0 ? (
              <p className="card-b muted">No requirements match.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Compliance requirements" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Compliance requirements</caption>
                  <thead>
                    <tr>
                      <th scope="col">Requirement</th>
                      <th scope="col">Site</th>
                      <th scope="col">Status</th>
                      <th scope="col">Next due</th>
                      <th scope="col">Open actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {register.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link href={`/app/compliance/${item.id}`}>
                            {item.type.name}
                            {item.asset ? ` · ${item.asset.name}` : ''}
                          </Link>
                        </td>
                        <td>{item.location.name}</td>
                        <td>
                          <span className={'badge ' + statusBadge(item.status)}>
                            {COMPLIANCE_STATUS_LABELS[item.status]}
                          </span>
                        </td>
                        <td>{item.dueOn ? longDay(item.dueOn) : '—'}</td>
                        <td>{item.openRemedials}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {view === 'remedials' && (
          <>
            <nav aria-label="Filter remedial actions" className={styles.filters}>
              {(['open', 'closed'] as const).map((key) => (
                <Link
                  key={key}
                  className={'btn sm ' + (key === state ? 'primary' : 'ghost')}
                  aria-current={key === state ? 'true' : undefined}
                  href={`/app/compliance?view=remedials&state=${key}`}
                >
                  {key === 'open' ? 'Open' : 'Closed'}
                </Link>
              ))}
            </nav>
            {remedials.length === 0 ? (
              <p className="card-b muted">No {state} remedial actions.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Remedial actions" tabIndex={0}>
                <table className="tbl">
                  <caption className="sr-only">Remedial actions</caption>
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                      <th scope="col">Source</th>
                      <th scope="col">Severity</th>
                      <th scope="col">Site</th>
                      <th scope="col">Due</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {remedials.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link href={`/app/compliance/${item.requirementId}`}>{item.title}</Link>
                        </td>
                        <td>{item.requirement?.typeName}</td>
                        <td>
                          <span className={'badge ' + severityBadge(item.severity)}>
                            {REMEDIAL_SEVERITY_LABELS[item.severity]}
                          </span>
                        </td>
                        <td>{item.requirement?.locationName}</td>
                        <td>
                          {longDay(item.dueOn)}
                          {item.overdue && <span className="badge danger"> Overdue</span>}
                        </td>
                        <td>{item.status.replace('_', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
