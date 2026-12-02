/**
 * Reading environmental logger files. A logger gives a column of times and one or more columns of readings. Nothing is
 * assumed: the user says what each column is, a reading that cannot be read is counted and left out (never repaired),
 * and times are kept exactly as they were written in the file, with no time zone or daylight saving applied.
 */
import type { SurfaceKind } from './investigation';
import { TEMPERATURE_LIMITS } from './psychrometrics';
import { ukLocalToInstants, type TimeBasis } from './timezone';

export type ChannelRole =
  'insideTemperature' | 'insideHumidity' | 'outsideTemperature' | 'outsideHumidity' | 'surfaceTemperature' | 'pressure';

export const CHANNEL_ROLES: Array<{ role: ChannelRole; label: string; unit: string }> = [
  { role: 'insideTemperature', label: 'Inside air temperature', unit: '°C' },
  { role: 'insideHumidity', label: 'Inside relative humidity', unit: '%' },
  { role: 'outsideTemperature', label: 'Outside air temperature', unit: '°C' },
  { role: 'outsideHumidity', label: 'Outside relative humidity', unit: '%' },
  { role: 'surfaceTemperature', label: 'Surface temperature', unit: '°C' },
  { role: 'pressure', label: 'Atmospheric pressure', unit: 'hPa' },
];

export interface Channel {
  id: string;
  /** What it is, for example "Corner, 1.2 m up" for a surface. */
  label: string;
  role: ChannelRole;
  /** For a surface: which surface it was, so it can be drawn in the room. */
  surfaceKind?: SurfaceKind;
  /** Time as milliseconds since 1970 of the wall-clock time in the file, read as if it were UTC. Value in °C, % or hPa. */
  points: Array<[number, number]>;
}

export interface LoggerData {
  source: string;
  channels: Channel[];
  /** What the times mean. Absent means as written. Points hold moments: for UK local time the clock change is already applied. */
  timeBasis?: TimeBasis;
}

export const emptyLogger = (): LoggerData => ({ source: '', channels: [] });

export const MAX_CHANNELS = 12;
export const MAX_POINTS_PER_CHANNEL = 20000;
export const MAX_TOTAL_POINTS = 60000;
export const MAX_CSV_ROWS = 100000;

/**
 * Splits CSV text into rows of cells. The delimiter is found from the first lines; quoted cells and doubled quotes work.
 * Stops after MAX_CSV_ROWS rows and says so with `truncated`, so a caller never takes the start of a file for all of it.
 */
export function parseCsv(text: string): { rows: string[][]; delimiter: string; truncated: boolean } {
  let truncated = false;
  const clean = text.replace(/^\uFEFF/, '');
  const sample = clean.split(/\r?\n/).slice(0, 10).join('\n');
  const delimiter = [',', ';', '\t', '|'].reduce(
    (best, d) => (sample.split(d).length > sample.split(best).length ? d : best),
    ',',
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_CSV_ROWS) {
        truncated = true;
        break;
      }
    } else cell += c;
  }
  if (!truncated && (cell !== '' || row.length)) {
    row.push(cell);
    if (row.some((x) => x.trim() !== '')) rows.push(row);
  }
  return { rows, delimiter, truncated };
}

const num = /^[-+]?\d+(?:[.,]\d+)?(?:e[-+]?\d+)?$/i;
/** A number as written in a logger file, with a comma or a point for the decimal. Anything else is null. */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(/\s/g, '');
  if (!num.test(t)) return null;
  const v = Number(t.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

export type DateOrder = 'dmy' | 'mdy';

/**
 * Reads a time. ISO forms (2026-11-03 14:05:00, 2026-11-03T14:05) are unambiguous. Slashes, points and hyphens with the
 * year last are day-first unless `order` says month-first. Two-digit years are 20xx. 12-hour times with AM or PM work.
 * Returns the wall-clock time as milliseconds, or null.
 */
export function parseTimestamp(raw: string, order: DateOrder = 'dmy'): number | null {
  // Runs of white space become one space, so the patterns below can allow a single space and nothing can backtrack badly.
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s || s.length > 64) return null;
  const time = (hh: string | undefined, mm: string | undefined, ss: string | undefined, ap: string | undefined) => {
    let h = hh ? Number(hh) : 0;
    const m = mm ? Number(mm) : 0;
    const sec = ss ? Number(ss) : 0;
    if (ap) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (/^p/i.test(ap) ? 12 : 0);
    }
    return h <= 23 && m <= 59 && sec <= 59 ? ((h * 60 + m) * 60 + sec) * 1000 : null;
  };
  const date = (y: number, mo: number, d: number) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const t = Date.UTC(y, mo - 1, d);
    const back = new Date(t);
    return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null;
  };
  let m =
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)? ?(am|pm)?)? ?(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(
      s,
    );
  if (m) {
    const d = date(Number(m[1]), Number(m[2]), Number(m[3]));
    const t = time(m[4], m[5], m[6], m[7]);
    return d === null || t === null ? null : d + t;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[,T ]{1,2}(\d{1,2}):(\d{2})(?::(\d{2}))? ?(am|pm)?)?$/i.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = order === 'dmy' ? date(year, b, a) : date(year, a, b);
    const t = time(m[4], m[5], m[6], m[7]);
    return d === null || t === null ? null : d + t;
  }
  // A spreadsheet serial date (days since 30 December 1899).
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 30000 && serial < 70000) return Math.round((serial - 25569) * 86400000);
  }
  return null;
}

/** Which way round day and month are, from the whole column: the first part over 12 means day-first, the second means month-first. */
export function detectDateOrder(values: string[]): { order: DateOrder; certain: boolean } {
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})/.exec(v.trim());
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst && !monthFirst) return { order: 'dmy', certain: true };
  if (monthFirst && !dayFirst) return { order: 'mdy', certain: true };
  return { order: 'dmy', certain: false };
}

export interface ColumnGuess {
  role: ChannelRole | 'timestamp' | 'ignore';
  label: string;
  fahrenheit: boolean;
}

/** A first guess at what a column is from its header. The user can change every one of them. */
export function guessColumn(header: string): ColumnGuess {
  const h = header.trim();
  const l = h.toLowerCase();
  const fahrenheit = /°\s*f\b|\bdeg\s*f\b|fahrenheit|\(f\)/.test(l);
  if (/(date|time|timestamp)/.test(l) && !/(temp|humid|rh)/.test(l))
    return { role: 'timestamp', label: h, fahrenheit: false };
  const outside = /(outside|outdoor|external|\bext\b|\bout\b|weather)/.test(l);
  // Only a word that names the inside counts against "outside": a header such as "Outside air temperature" has "air" in it too.
  const inside = /(inside|indoor|internal|\bint\b|room)/.test(l);
  if (/(pressure|\bhpa\b|mbar|millibar)/.test(l)) return { role: 'pressure', label: h, fahrenheit: false };
  if (
    /(surface|surf\b|wall|window|glass|corner|reveal|ceiling|floor|skin|probe)/.test(l) &&
    /(temp|°|deg|\bt\b|surf)/.test(l)
  )
    return { role: 'surfaceTemperature', label: h, fahrenheit };
  if (/(humid|\brh\b|%\s*rh|relative)/.test(l))
    return { role: outside && !inside ? 'outsideHumidity' : 'insideHumidity', label: h, fahrenheit: false };
  if (/(temp|°\s*[cf]|deg\s*[cf]|celsius|fahrenheit)/.test(l))
    return { role: outside && !inside ? 'outsideTemperature' : 'insideTemperature', label: h, fahrenheit };
  return { role: 'ignore', label: h, fahrenheit: false };
}

export interface ColumnMapping {
  column: number;
  surfaceKind?: SurfaceKind;
  role: ChannelRole | 'timestamp' | 'ignore';
  label: string;
  fahrenheit: boolean;
}

export interface ImportResult {
  channels: Channel[];
  /** Plain statements about what was left out, for example 12 rows whose time could not be read. */
  problems: string[];
  rowsRead: number;
}

/** Whether a number is possible for what a channel measures. Anything else is a fault in the logger or the file. */
export const isValidReading = (role: ChannelRole, v: number): boolean =>
  role === 'pressure'
    ? v >= 500 && v <= 1100
    : role === 'insideHumidity' || role === 'outsideHumidity'
      ? v >= 0 && v <= 100.5
      : v >= TEMPERATURE_LIMITS.min && v <= TEMPERATURE_LIMITS.max;

/** Turns the rows of a file into channels, from the user's mapping. Rows that cannot be read are counted, not repaired. */
export function buildChannels(
  rows: string[][],
  headerRow: number,
  mapping: ColumnMapping[],
  order: DateOrder,
  basis: TimeBasis = 'asWritten',
): ImportResult {
  const problems: string[] = [];
  const time = mapping.find((c) => c.role === 'timestamp');
  const data = mapping.filter((c) => c.role !== 'timestamp' && c.role !== 'ignore');
  if (!time) return { channels: [], problems: ['Say which column holds the time.'], rowsRead: 0 };
  if (data.length === 0) return { channels: [], problems: ['Say what at least one other column is.'], rowsRead: 0 };
  if (data.length > MAX_CHANNELS)
    return { channels: [], problems: [`A file can give up to ${MAX_CHANNELS} channels.`], rowsRead: 0 };
  const body = rows.slice(headerRow + 1);
  const series = new Map<number, Map<number, number>>();
  for (const c of data) series.set(c.column, new Map());
  let badTime = 0;
  let missingHour = 0;
  let lastInstant = Number.NEGATIVE_INFINITY;
  let lastWritten: number | null = null;
  const badValue = new Map<number, number>();
  for (const row of body) {
    const written = parseTimestamp(row[time.column] ?? '', order);
    if (written === null) {
      badTime++;
      continue;
    }
    let t = written;
    if (basis === 'ukLocal') {
      // One clock time can be two moments (the hour repeated in October) or none (the hour missing in March). Rows are in
      // the order they were logged, so a repeated time takes its second moment when the first has just been used.
      const options = ukLocalToInstants(written);
      if (options.length === 0) {
        missingHour++;
        continue;
      }
      // The same clock time again straight after itself is a duplicate row, not the clocks going back: it is the same moment.
      t =
        written === lastWritten ? lastInstant : (options.find((o) => o > lastInstant) ?? options[options.length - 1]!);
    }
    lastInstant = t;
    lastWritten = written;
    for (const c of data) {
      const raw = row[c.column] ?? '';
      if (raw.trim() === '') continue;
      let v = parseNumber(raw);
      // Only a temperature can be in °F, whatever was ticked before the column was given another meaning.
      if (v !== null && c.fahrenheit && c.role.endsWith('Temperature')) v = ((v - 32) * 5) / 9;
      if (v === null || !isValidReading(c.role as ChannelRole, v)) {
        badValue.set(c.column, (badValue.get(c.column) ?? 0) + 1);
        continue;
      }
      series.get(c.column)!.set(t, Math.round(v * 100) / 100); // a repeated time keeps the later reading
    }
  }
  if (badTime) problems.push(`${badTime} row${badTime === 1 ? '' : 's'} left out because the time could not be read.`);
  if (missingHour)
    problems.push(
      `${missingHour} row${missingHour === 1 ? '' : 's'} left out because that UK clock time does not exist: the clocks went forward and skipped it. Check that the file is in UK local time.`,
    );
  const channels: Channel[] = [];
  let total = 0;
  for (const c of data) {
    const points = [...series.get(c.column)!.entries()].sort((a, b) => a[0] - b[0]) as Array<[number, number]>;
    const bad = badValue.get(c.column) ?? 0;
    if (bad)
      problems.push(
        `${bad} reading${bad === 1 ? '' : 's'} in “${c.label}” left out because ${bad === 1 ? 'it is' : 'they are'} not a number in the range for ${c.role.replace(/([A-Z])/g, ' $1').toLowerCase()}.`,
      );
    if (points.length === 0) {
      problems.push(`“${c.label}” has no readings that could be used, so it was not added.`);
      continue;
    }
    if (points.length > MAX_POINTS_PER_CHANNEL)
      return {
        channels: [],
        problems: [
          `“${c.label}” has ${points.length.toLocaleString('en-GB')} readings. A channel can hold up to ${MAX_POINTS_PER_CHANNEL.toLocaleString('en-GB')}: cut the file down to the period you want.`,
        ],
        rowsRead: body.length,
      };
    total += points.length;
    channels.push({
      id: `ch-${c.column}`,
      label: c.label || c.role,
      role: c.role as ChannelRole,
      ...(c.role === 'surfaceTemperature' ? { surfaceKind: c.surfaceKind ?? guessSurfaceKind(c.label) } : {}),
      points,
    });
  }
  if (total > MAX_TOTAL_POINTS)
    return {
      channels: [],
      problems: [
        `The file has ${total.toLocaleString('en-GB')} readings in all. This tool holds up to ${MAX_TOTAL_POINTS.toLocaleString('en-GB')}: cut the file down or leave out columns.`,
      ],
      rowsRead: body.length,
    };
  return { channels, problems, rowsRead: body.length };
}

/** Finds the header row: the last row before the first row that starts with a time. Zero when there is no header. */
export function findHeaderRow(rows: string[][], order: DateOrder = 'dmy'): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    if (rows[i]!.some((c) => parseTimestamp(c, order) !== null) && i > 0) return i - 1;
    if (rows[i]!.some((c) => parseTimestamp(c, order) !== null)) return -1;
  }
  return 0;
}

/** Which surface a column probably describes, from its header. Anything unclear is "other", which is listed but not drawn. */
export function guessSurfaceKind(label: string): SurfaceKind {
  const l = label.toLowerCase();
  if (/corner/.test(l)) return 'externalCorner';
  if (/(reveal|window|glass|sill|jamb|head)/.test(l)) return 'windowReveal';
  if (/ceiling/.test(l)) return 'ceiling';
  if (/floor/.test(l)) return 'floor';
  if (/(internal|party|partition)/.test(l)) return 'internalWall';
  if (/(external|outer|wall)/.test(l)) return 'externalWall';
  return 'custom';
}
