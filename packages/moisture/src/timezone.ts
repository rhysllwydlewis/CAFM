/**
 * What the times in a logger file mean. A file can say nothing about it, or can be in UTC, or in UK local time, where the
 * clocks go forward in spring and back in autumn. The last is the one that matters: in a file kept in UK local time one
 * hour is repeated in October and one is missing in March, which looks like data that is duplicated or lost unless the
 * clock change is known.
 *
 * The UK rules are used directly (British Summer Time runs from 01:00 UTC on the last Sunday in March to 01:00 UTC on the
 * last Sunday in October), so they give the same answer in every browser.
 */

export type TimeBasis = 'asWritten' | 'utc' | 'ukLocal';

export const TIME_BASES: Array<{ basis: TimeBasis; label: string; note: string }> = [
  {
    basis: 'asWritten',
    label: 'Not stated: show the times as written',
    note: 'No time zone or clock change is applied. Times are shown as they were written in the file.',
  },
  {
    basis: 'utc',
    label: 'UTC',
    note: 'The times are Coordinated Universal Time, with no clock changes.',
  },
  {
    basis: 'ukLocal',
    label: 'UK local time (GMT and British Summer Time)',
    note: 'The times are UK clock time. The hour that is repeated in October is kept, and the hour that is missing in March is not treated as a gap in the record.',
  },
];

export const isTimeBasis = (v: unknown): v is TimeBasis => v === 'asWritten' || v === 'utc' || v === 'ukLocal';

const lastSundayAt1Utc = (year: number, month: number): number => {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1);
};

/** How far UK clock time is ahead of UTC at a moment, in minutes: 60 in British Summer Time, otherwise 0. */
export function ukOffsetMinutes(utcMs: number): number {
  const year = new Date(utcMs).getUTCFullYear();
  return utcMs >= lastSundayAt1Utc(year, 2) && utcMs < lastSundayAt1Utc(year, 9) ? 60 : 0;
}

/**
 * The moments a UK clock time can mean, earliest first, from the clock time read as if it were UTC. Usually one. Two when
 * the clocks go back and that time happens twice. None when the clocks go forward and that time never happens.
 */
export function ukLocalToInstants(localAsUtcMs: number): number[] {
  const out: number[] = [];
  for (const offset of [60, 0]) {
    const instant = localAsUtcMs - offset * 60000;
    if (ukOffsetMinutes(instant) === offset) out.push(instant);
  }
  return out;
}

/** The UK clock time at a moment, as a number to be read with UTC fields. */
export const instantToUkLocal = (utcMs: number): number => utcMs + ukOffsetMinutes(utcMs) * 60000;

/** A moment as the number to show for a basis: UK local time is shifted, the others are shown as they are. */
export const forDisplay = (ms: number, basis: TimeBasis = 'asWritten'): number =>
  basis === 'ukLocal' ? instantToUkLocal(ms) : ms;
