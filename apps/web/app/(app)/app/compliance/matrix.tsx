import Link from 'next/link';
import { COMPLIANCE_STATUS_LABELS, type ComplianceRequirementRecord, type ComplianceStatus } from '@fmstead/shared';
import { buildMatrix, RAG } from '@/lib/compliance-matrix';
import styles from './compliance.module.css';

const SHORT: Record<ComplianceStatus, string> = {
  compliant: '✓',
  compliant_with_actions: 'Actions',
  due_soon: 'Due',
  overdue: 'Overdue',
  not_applicable: 'N/A',
};

/** Sites down the side, checks across the top. Each cell says its status in words as well as colour. */
export function ComplianceMatrix({ requirements }: { requirements: ComplianceRequirementRecord[] }) {
  const { types, rows } = buildMatrix(requirements);
  if (!rows.length) return <p className="card-b muted">No requirements yet. Add a requirement to see it here.</p>;
  return (
    <>
      <div className={styles.wrap} role="region" aria-label="Compliance matrix, by site and check" tabIndex={0}>
        <table className={styles.matrix}>
          <caption className="sr-only">
            Compliance status for each site and check. Each cell shows the most pressing status where a site has more
            than one requirement of the same kind.
          </caption>
          <thead>
            <tr>
              <th scope="col" className={styles.site}>
                Site
              </th>
              {types.map((type) => (
                <th scope="col" key={type.id}>
                  {type.name}
                </th>
              ))}
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.locationId}>
                <th scope="row" className={styles.site}>
                  {row.locationName}
                </th>
                {types.map((type) => {
                  const cell = row.cells.get(type.id);
                  if (!cell) return <td key={type.id} />;
                  const label = COMPLIANCE_STATUS_LABELS[cell.status];
                  const text = (
                    <>
                      <span aria-hidden="true">{SHORT[cell.status]}</span>
                      <span className="sr-only">
                        {label}
                        {cell.count > 1 ? `, ${cell.count} requirements` : ''}
                      </span>
                    </>
                  );
                  return (
                    <td key={type.id}>
                      {cell.requirementId ? (
                        <Link
                          className={styles.rag + ' ' + styles[RAG[cell.status]]}
                          href={`/app/compliance/${cell.requirementId}`}
                        >
                          {text}
                        </Link>
                      ) : (
                        <Link
                          className={styles.rag + ' ' + styles[RAG[cell.status]]}
                          href={`/app/compliance?view=register&locationId=${row.locationId}&typeId=${type.id}`}
                        >
                          {text}
                        </Link>
                      )}
                    </td>
                  );
                })}
                <td className={styles.score}>{row.score === null ? '—' : row.score + '%'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className={styles.legend} aria-label="Key">
        {(['compliant', 'due_soon', 'overdue', 'not_applicable'] as const).map((status) => (
          <li key={status} className="row g2">
            <span
              className={styles.rag + ' ' + styles[RAG[status]]}
              style={{ minWidth: 14, height: 14 }}
              aria-hidden="true"
            />
            {COMPLIANCE_STATUS_LABELS[status]}
          </li>
        ))}
      </ul>
    </>
  );
}
