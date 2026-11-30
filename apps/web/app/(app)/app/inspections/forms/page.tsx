import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { inspectionTemplates } from '@/lib/inspections';
import { currentUser } from '@/lib/session';
import styles from '../inspections.module.css';

export const metadata: Metadata = { title: 'Inspection forms' };

const SCORING = { none: 'Not scored', pass_fail: 'Pass or fail', score: 'Scored' } as const;

export default async function FormsPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'compliance') || !can(user, 'inspections.read')) redirect('/app/inspections');
  const templates = await inspectionTemplates();
  const manage = can(user, 'inspections.manage');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <Link href="/app/inspections">Inspections and audits</Link>
          <h1 className="page-title">Inspection forms</h1>
          <p className="page-sub">
            The questions an inspection asks. Changing a form does not change past inspections.
          </p>
        </div>
        {manage && (
          <Link href="/app/inspections/forms/new" className="btn primary">
            New form
          </Link>
        )}
      </div>
      <div className="card">
        {templates.length === 0 ? (
          <p className="card-b muted">No forms yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Inspection forms" tabIndex={0}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Form</th>
                  <th scope="col">Discipline</th>
                  <th scope="col">Questions</th>
                  <th scope="col">Marking</th>
                  <th scope="col">Used</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.id}>
                    <td>
                      {manage ? (
                        <Link href={`/app/inspections/forms/${template.id}`}>{template.name}</Link>
                      ) : (
                        template.name
                      )}
                      {template.draft && <span className="badge warning"> Draft saved</span>}
                    </td>
                    <td>{template.discipline ?? '–'}</td>
                    <td>{template.sections.reduce((sum, section) => sum + section.items.length, 0)}</td>
                    <td>
                      {SCORING[template.scoring]}
                      {template.scoring === 'score' ? `, pass at ${template.passMarkPercent}%` : ''}
                    </td>
                    <td>{template.inspectionCount}</td>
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
