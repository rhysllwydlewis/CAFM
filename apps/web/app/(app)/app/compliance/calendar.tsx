import Link from 'next/link';
import { COMPLIANCE_STATUS_LABELS, type ComplianceRequirementRecord } from '@fmstead/shared';
import { statusBadge } from '@/lib/compliance-matrix';
import { longDay } from '@/lib/ppm-format';
import styles from './compliance.module.css';

const monthName = (key: string) =>
  new Date(key + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Requirements by the month their next check falls due, soonest first. Overdue ones come first, then those without a date. */
export function ComplianceCalendar({ requirements }: { requirements: ComplianceRequirementRecord[] }) {
  const live = requirements.filter((item) => item.status !== 'not_applicable');
  const overdue = live
    .filter((item) => item.status === 'overdue')
    .sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? ''));
  const groups = new Map<string, ComplianceRequirementRecord[]>();
  for (const item of live
    .filter((i) => i.status !== 'overdue' && i.dueOn)
    .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))) {
    const key = item.dueOn!.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const undated = live.filter((item) => item.status !== 'overdue' && !item.dueOn);
  const sections: [string, ComplianceRequirementRecord[]][] = [
    ...(overdue.length ? ([['Overdue', overdue]] as [string, ComplianceRequirementRecord[]][]) : []),
    ...[...groups].map(([key, items]) => [monthName(key), items] as [string, ComplianceRequirementRecord[]]),
    ...(undated.length ? ([['No date set', undated]] as [string, ComplianceRequirementRecord[]][]) : []),
  ];
  if (sections.length === 0) return <p className="card-b muted">Nothing is due.</p>;
  return (
    <div className="card-b stack g4">
      {sections.map(([title, items]) => (
        <section key={title} aria-label={title} className="stack g2">
          <h2 className="h3">{title}</h2>
          <ul className="stack g2">
            {items.map((item) => (
              <li key={item.id} className={styles.filters}>
                <Link href={`/app/compliance/${item.id}`}>
                  {item.type.name} · {item.location.name}
                  {item.asset ? ` · ${item.asset.name}` : ''}
                </Link>
                <span className={'badge ' + statusBadge(item.status)}>{COMPLIANCE_STATUS_LABELS[item.status]}</span>
                <span className="muted">{item.dueOn ? longDay(item.dueOn) : '—'}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
