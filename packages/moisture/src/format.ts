import { forDisplay, type TimeBasis } from './timezone';

/** Number formatting for the readouts. One decimal place unless the quantity needs more: no false precision. */
export const fixed = (n: number, digits = 1): string => (Number.isFinite(n) ? n.toFixed(digits) : '–');
export const temp = (n: number): string => `${fixed(n, 1)} °C`;
export const percent = (n: number, digits = 0): string => `${fixed(n, digits)} %`;

/** A length of time in plain words, to the nearest minute: "3 days 4 hours", "5 h 10 min". */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'under a minute';
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d > 0) return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} hour${h === 1 ? '' : 's'}` : ''}`;
  if (h > 0) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}

/** A time from the logger file, written the UK way: 03/11/2026 14:05. For UK local time the clock change is applied. */
export function clock(ms: number, basis: TimeBasis = 'asWritten'): string {
  const d = new Date(forDisplay(ms, basis));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
