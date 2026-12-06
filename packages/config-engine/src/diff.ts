/** One difference between two stored configuration snapshots. */
export interface SnapshotChange {
  /** Where it differs, for example `label` or `states[1].label`. */
  path: string;
  before: unknown;
  after: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The differences between two stored versions of a configuration record (doc 02 § 0), as a flat list
 * of changed paths, so the history screen can show what a version changed. A missing `before` means
 * the record was created in that version. Arrays are compared by position.
 */
export function diffSnapshots(before: unknown, after: unknown, path = ''): SnapshotChange[] {
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((key) => diffSnapshots(before[key], after[key], path ? `${path}.${key}` : key));
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const length = Math.max(before.length, after.length);
    return Array.from({ length }, (_, i) => diffSnapshots(before[i], after[i], `${path}[${i}]`)).flat();
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ path: path || '(value)', before, after }];
}
