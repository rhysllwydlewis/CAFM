import type { ComplianceRequirementRecord, ComplianceStatus } from '@fmstead/shared';

/** The most pressing first, so a cell holding several requirements shows the worst one. */
const SEVERITY: ComplianceStatus[] = ['overdue', 'due_soon', 'compliant_with_actions', 'compliant', 'not_applicable'];

export interface MatrixCell {
  status: ComplianceStatus;
  count: number;
  /** The requirement to open when there is exactly one, else null. */
  requirementId: string | null;
}

export interface Matrix {
  types: { id: string; name: string }[];
  rows: { locationId: string; locationName: string; cells: Map<string, MatrixCell>; score: number | null }[];
}

/** Sites down the side, compliance types across the top, the worst status where they meet. */
export function buildMatrix(requirements: ComplianceRequirementRecord[]): Matrix {
  const types = new Map<string, string>();
  const sites = new Map<string, { name: string; items: ComplianceRequirementRecord[] }>();
  for (const item of requirements) {
    types.set(item.type.id, item.type.name);
    const site = sites.get(item.location.id) ?? { name: item.location.name, items: [] };
    site.items.push(item);
    sites.set(item.location.id, site);
  }
  const rows = [...sites.entries()]
    .sort((a, b) => a[1].name.localeCompare(b[1].name, 'en-GB'))
    .map(([locationId, site]) => {
      const cells = new Map<string, MatrixCell>();
      for (const item of site.items) {
        const held = cells.get(item.type.id);
        if (!held) {
          cells.set(item.type.id, { status: item.status, count: 1, requirementId: item.id });
          continue;
        }
        held.count += 1;
        held.requirementId = null;
        if (SEVERITY.indexOf(item.status) < SEVERITY.indexOf(held.status)) held.status = item.status;
      }
      const counted = site.items.filter((item) => item.status !== 'not_applicable');
      const good = counted.filter((item) => item.status === 'compliant' || item.status === 'compliant_with_actions');
      return {
        locationId,
        locationName: site.name,
        cells,
        score: counted.length ? Math.round((good.length / counted.length) * 100) : null,
      };
    });
  return {
    types: [...types.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en-GB')),
    rows,
  };
}

export const RAG: Record<ComplianceStatus, 'g' | 'a' | 'r' | 'n'> = {
  compliant: 'g',
  compliant_with_actions: 'a',
  due_soon: 'a',
  overdue: 'r',
  not_applicable: 'n',
};

export const statusBadge = (status: ComplianceStatus) =>
  status === 'overdue'
    ? 'danger'
    : status === 'due_soon' || status === 'compliant_with_actions'
      ? 'warning'
      : status === 'compliant'
        ? 'success'
        : 'outline';

export const severityBadge = (severity: 'c1' | 'c2' | 'c3' | 'fi') =>
  severity === 'c1' ? 'solid-danger' : severity === 'c2' ? 'danger' : severity === 'c3' ? 'warning' : 'outline';
