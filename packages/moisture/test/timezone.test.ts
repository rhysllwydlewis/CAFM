import { describe, expect, it } from 'vitest';
import {
  buildChannels,
  analyseTimeline,
  clock,
  describeTimeline,
  defaultTimelineOptions,
  instantToUkLocal,
  parseInvestigation,
  serialiseInvestigation,
  blankInvestigation,
  ukLocalToInstants,
  ukOffsetMinutes,
  type ColumnMapping,
} from '../src';

const utc = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);
const mapping: ColumnMapping[] = [
  { column: 0, role: 'timestamp', label: 't', fahrenheit: false },
  { column: 1, role: 'insideTemperature', label: 'v', fahrenheit: false },
];
const rowsFor = (times: string[]) => [['t', 'v'], ...times.map((t, i) => [t, String(15 + i)])];

describe('UK clock time', () => {
  it('knows when British Summer Time starts and ends', () => {
    // 2026: the clocks go forward on 29 March at 01:00 UTC and back on 25 October at 01:00 UTC.
    expect(ukOffsetMinutes(utc(2026, 3, 29, 0, 59))).toBe(0);
    expect(ukOffsetMinutes(utc(2026, 3, 29, 1, 0))).toBe(60);
    expect(ukOffsetMinutes(utc(2026, 7, 1))).toBe(60);
    expect(ukOffsetMinutes(utc(2026, 10, 25, 0, 59))).toBe(60);
    expect(ukOffsetMinutes(utc(2026, 10, 25, 1, 0))).toBe(0);
    expect(ukOffsetMinutes(utc(2026, 12, 1))).toBe(0);
    // And in other years, when the last Sunday falls on a different date.
    expect(ukOffsetMinutes(utc(2025, 3, 30, 1, 0))).toBe(60);
    expect(ukOffsetMinutes(utc(2025, 10, 26, 0, 59))).toBe(60);
    expect(ukOffsetMinutes(utc(2025, 10, 26, 1, 0))).toBe(0);
  });
  it('turns a clock time into the moment it means, with none or two when the clocks change', () => {
    expect(ukLocalToInstants(utc(2026, 7, 1, 12, 0))).toEqual([utc(2026, 7, 1, 11, 0)]);
    expect(ukLocalToInstants(utc(2026, 12, 1, 12, 0))).toEqual([utc(2026, 12, 1, 12, 0)]);
    // 01:30 on 25 October 2026 happens twice: once in summer time, once an hour later in winter time.
    expect(ukLocalToInstants(utc(2026, 10, 25, 1, 30))).toEqual([utc(2026, 10, 25, 0, 30), utc(2026, 10, 25, 1, 30)]);
    // 01:30 on 29 March 2026 never happens.
    expect(ukLocalToInstants(utc(2026, 3, 29, 1, 30))).toEqual([]);
  });
  it('shows a moment as UK clock time again, so the two directions agree', () => {
    for (const local of [utc(2026, 7, 1, 12, 0), utc(2026, 12, 1, 12, 0), utc(2026, 10, 25, 2, 15)]) {
      const [first] = ukLocalToInstants(local);
      expect(instantToUkLocal(first!)).toBe(local);
    }
  });
  it('writes a time with the clock change applied only for UK local time', () => {
    const moment = utc(2026, 7, 1, 11, 0);
    expect(clock(moment)).toBe('01/07/2026 11:00');
    expect(clock(moment, 'utc')).toBe('01/07/2026 11:00');
    expect(clock(moment, 'ukLocal')).toBe('01/07/2026 12:00');
  });
});

describe('importing a file with a time basis', () => {
  it('keeps both of the repeated hour in October, in the order they were logged', () => {
    const rows = rowsFor([
      '25/10/2026 00:30',
      '25/10/2026 01:00',
      '25/10/2026 01:30',
      '25/10/2026 01:00',
      '25/10/2026 01:30',
      '25/10/2026 02:00',
    ]);
    const written = buildChannels(rows, 0, mapping, 'dmy', 'asWritten');
    // As written, the repeated times collapse into one reading each: data is lost.
    expect(written.channels[0]!.points).toHaveLength(4);
    const uk = buildChannels(rows, 0, mapping, 'dmy', 'ukLocal');
    expect(uk.problems).toEqual([]);
    const times = uk.channels[0]!.points.map((p) => p[0]);
    expect(times).toHaveLength(6);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // Half an hour apart all the way through: nothing is lost and nothing looks like a gap.
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBe(30 * 60000);
  });
  it('treats a duplicate row in the first pass of the repeated hour as a duplicate, not as the clocks going back', () => {
    const rows = rowsFor([
      '25/10/2026 00:30',
      '25/10/2026 01:00',
      '25/10/2026 01:00',
      '25/10/2026 01:30',
      '25/10/2026 01:00',
      '25/10/2026 01:30',
      '25/10/2026 02:00',
    ]);
    const uk = buildChannels(rows, 0, mapping, 'dmy', 'ukLocal');
    // Six moments, half an hour apart: the duplicate takes the same moment as the row before it.
    const times = uk.channels[0]!.points.map((p) => p[0]);
    expect(times).toHaveLength(6);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBe(30 * 60000);
  });
  it('leaves out, and says so for, a clock time that never happened', () => {
    const rows = rowsFor(['29/03/2026 00:30', '29/03/2026 01:30', '29/03/2026 02:00']);
    const uk = buildChannels(rows, 0, mapping, 'dmy', 'ukLocal');
    expect(uk.channels[0]!.points).toHaveLength(2);
    expect(uk.problems.join(' ')).toContain('does not exist');
  });
  it('does not show the March clock change as a gap in a ten minute record', () => {
    const times: string[] = [];
    for (let m = 0; m < 6 * 60; m += 10) {
      const h = Math.floor(m / 60);
      // Clock time jumps from 00:50 to 02:00 on 29 March 2026.
      const local = h >= 1 ? h + 1 : h;
      times.push(`29/03/2026 ${String(local).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    }
    const asWritten = analyseTimeline({
      source: 'x',
      channels: buildChannels(rowsFor(times), 0, mapping, 'dmy', 'asWritten').channels,
    })!;
    const uk = analyseTimeline({
      source: 'x',
      timeBasis: 'ukLocal',
      channels: buildChannels(rowsFor(times), 0, mapping, 'dmy', 'ukLocal').channels,
    })!;
    expect(asWritten.gaps.length).toBeGreaterThan(0); // the clock jump looks like missing data
    expect(uk.gaps).toHaveLength(0); // once the clock change is known it does not
  });
  it('says which basis the times are on, and shows UK local times as the clock showed them', () => {
    const rows = rowsFor(['01/07/2026 12:00', '01/07/2026 13:00', '01/07/2026 14:00']);
    const channels = buildChannels(rows, 0, mapping, 'dmy', 'ukLocal').channels;
    const opts = defaultTimelineOptions();
    const tl = analyseTimeline({ source: 'x', timeBasis: 'ukLocal', channels }, opts)!;
    const text = describeTimeline(tl, opts).join(' ');
    expect(text).toContain('01/07/2026 12:00 to 01/07/2026 14:00');
    expect(tl.notes.join(' ')).toContain('UK clock time');
    const plain = analyseTimeline({ source: 'x', channels }, opts)!;
    expect(plain.notes.join(' ')).toContain('as they were written');
  });
  it('is kept when the record is saved and loaded, and a made-up value is ignored', () => {
    const inv = blankInvestigation();
    const channels = buildChannels(
      rowsFor(['01/07/2026 12:00', '01/07/2026 13:00']),
      0,
      mapping,
      'dmy',
      'utc',
    ).channels;
    inv.logger = { source: 'x', timeBasis: 'utc', channels };
    const back = parseInvestigation(serialiseInvestigation(inv));
    expect(back.ok && back.value.logger.timeBasis).toBe('utc');
    const odd = parseInvestigation(JSON.stringify({ ...inv, logger: { ...inv.logger, timeBasis: 'Mars' } }));
    expect(odd.ok && odd.value.logger.timeBasis).toBeUndefined();
  });
});
