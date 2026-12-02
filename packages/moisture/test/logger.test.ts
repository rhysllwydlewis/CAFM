import { describe, expect, it } from 'vitest';
import {
  MAX_POINTS_PER_CHANNEL,
  buildChannels,
  detectDateOrder,
  findHeaderRow,
  guessColumn,
  guessSurfaceKind,
  parseCsv,
  parseInvestigation,
  parseNumber,
  parseTimestamp,
  MAX_CSV_ROWS,
  serialiseInvestigation,
  DEMOS,
  type ColumnMapping,
} from '../src';

const ms = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s);

describe('reading times', () => {
  it('reads ISO times, with a space or a T, with and without seconds', () => {
    expect(parseTimestamp('2026-11-03 14:05:30')).toBe(ms(2026, 11, 3, 14, 5, 30));
    expect(parseTimestamp('2026-11-03T14:05')).toBe(ms(2026, 11, 3, 14, 5));
    expect(parseTimestamp('2026-11-03')).toBe(ms(2026, 11, 3));
  });
  it('reads UK day-first times by default, and month-first when told', () => {
    expect(parseTimestamp('03/11/2026 14:05')).toBe(ms(2026, 11, 3, 14, 5));
    expect(parseTimestamp('03/11/2026 14:05', 'mdy')).toBe(ms(2026, 3, 11, 14, 5));
    expect(parseTimestamp('3.11.26 9:05')).toBe(ms(2026, 11, 3, 9, 5));
  });
  it('reads 12-hour times and spreadsheet serial dates', () => {
    expect(parseTimestamp('03/11/2026 2:05 PM')).toBe(ms(2026, 11, 3, 14, 5));
    expect(parseTimestamp('03/11/2026 12:05 AM')).toBe(ms(2026, 11, 3, 0, 5));
    expect(parseTimestamp('46329.5')).toBe(ms(2026, 11, 3, 12, 0));
  });
  it('refuses what is not a real time rather than guessing', () => {
    for (const bad of [
      '',
      'yesterday',
      '31/02/2026 10:00',
      '2026-13-01',
      '03/11/2026 25:00',
      '03/11/2026 13:00 PM',
      'abc 10:00',
    ]) {
      expect(parseTimestamp(bad), bad).toBeNull();
    }
  });
  it('works out day-first or month-first from the whole column, and says when it cannot', () => {
    expect(detectDateOrder(['13/02/2026 10:00', '14/02/2026 10:00'])).toEqual({ order: 'dmy', certain: true });
    expect(detectDateOrder(['02/13/2026 10:00', '02/14/2026 10:00'])).toEqual({ order: 'mdy', certain: true });
    expect(detectDateOrder(['01/02/2026 10:00', '03/04/2026 10:00'])).toEqual({ order: 'dmy', certain: false });
  });
});

describe('reading numbers and files', () => {
  it('reads a comma or a point as the decimal and nothing else', () => {
    expect(parseNumber('17,5')).toBe(17.5);
    expect(parseNumber(' 17.5 ')).toBe(17.5);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('17.5C')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('1,000.5')).toBeNull();
  });
  it('finds the delimiter and handles quotes, a byte order mark and Windows line ends', () => {
    expect(parseCsv('a;b;c\r\n1;2;3\r\n').rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('﻿a\tb\n1\t2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\n"x, y","say ""hi"""').rows).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });
  it('finds the header row, or says there is none', () => {
    const withHeader = parseCsv('Logger 4\nDate,Temp\n03/11/2026 10:00,17').rows;
    expect(findHeaderRow(withHeader)).toBe(1);
    expect(findHeaderRow(parseCsv('03/11/2026 10:00,17\n03/11/2026 10:30,17.2').rows)).toBe(-1);
  });
});

describe('guessing what a column is', () => {
  it.each([
    ['Date/Time', 'timestamp'],
    ['Room Temperature (°C)', 'insideTemperature'],
    ['Temp inside', 'insideTemperature'],
    ['RH %', 'insideHumidity'],
    ['External RH', 'outsideHumidity'],
    ['Outdoor temp', 'outsideTemperature'],
    ['Window surface temperature', 'surfaceTemperature'],
    ['Pressure (hPa)', 'pressure'],
    ['Battery', 'ignore'],
  ])('“%s” is %s', (header, role) => {
    expect(guessColumn(header).role).toBe(role);
  });
  it('sees Fahrenheit in a header', () => {
    expect(guessColumn('Temperature (°F)').fahrenheit).toBe(true);
    expect(guessColumn('Temperature (°C)').fahrenheit).toBe(false);
  });
});

describe('building channels', () => {
  const mapping = (over: Partial<ColumnMapping>[] = []): ColumnMapping[] => [
    { column: 0, role: 'timestamp', label: 'Time', fahrenheit: false },
    { column: 1, role: 'insideTemperature', label: 'Room', fahrenheit: false, ...over[0] },
    { column: 2, role: 'insideHumidity', label: 'RH', fahrenheit: false, ...over[1] },
  ];
  const rows = parseCsv(
    'Time;Room;RH\n03/11/2026 10:00;17,5;68\n03/11/2026 10:30;17,8;67\nnot a time;18;66\n03/11/2026 11:00;999;65\n03/11/2026 11:00;18,1;64\n03/11/2026 11:30;;101',
  ).rows;
  it('reads the rows, counts and leaves out the ones it cannot read, and does not repair them', () => {
    const r = buildChannels(rows, 0, mapping(), 'dmy');
    const room = r.channels.find((c) => c.role === 'insideTemperature')!;
    const rh = r.channels.find((c) => c.role === 'insideHumidity')!;
    expect(room.points.map((p) => p[1])).toEqual([17.5, 17.8, 18.1]);
    expect(rh.points.map((p) => p[1])).toEqual([68, 67, 65, 64].slice(0, 3).concat([]).length ? [68, 67, 64] : []);
    expect(r.problems.join(' ')).toMatch(/1 row left out because the time could not be read/);
    expect(r.problems.join(' ')).toMatch(/1 reading in “Room”/);
    expect(r.problems.join(' ')).toMatch(/1 reading in “RH”/);
  });
  it('keeps the later reading when a time is repeated, and puts times in order', () => {
    const r = buildChannels(
      parseCsv('t,v\n03/11/2026 11:00,18\n03/11/2026 10:00,17\n03/11/2026 11:00,19').rows,
      0,
      [
        { column: 0, role: 'timestamp', label: 't', fahrenheit: false },
        { column: 1, role: 'insideTemperature', label: 'v', fahrenheit: false },
      ],
      'dmy',
    );
    expect(r.channels[0]!.points.map((p) => p[1])).toEqual([17, 19]);
  });
  it('converts Fahrenheit to Celsius', () => {
    const r = buildChannels(
      parseCsv('t,v\n03/11/2026 10:00,68').rows,
      0,
      [
        { column: 0, role: 'timestamp', label: 't', fahrenheit: false },
        { column: 1, role: 'insideTemperature', label: 'v', fahrenheit: true },
      ],
      'dmy',
    );
    expect(r.channels[0]!.points[0]![1]).toBe(20);
  });
  it('needs a time column and a data column, and refuses a file that is too big', () => {
    expect(
      buildChannels(
        rows,
        0,
        mapping().filter((c) => c.role !== 'timestamp'),
        'dmy',
      ).problems[0],
    ).toMatch(/which column holds the time/);
    expect(buildChannels(rows, 0, [mapping()[0]!], 'dmy').problems[0]).toMatch(/at least one other column/);
    const big = [
      't,v',
      ...Array.from(
        { length: MAX_POINTS_PER_CHANNEL + 5 },
        (_, i) => `${new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString()},17`,
      ),
    ].join('\n');
    const r = buildChannels(
      parseCsv(big).rows,
      0,
      [
        { column: 0, role: 'timestamp', label: 't', fahrenheit: false },
        { column: 1, role: 'insideTemperature', label: 'v', fahrenheit: false },
      ],
      'dmy',
    );
    expect(r.channels).toEqual([]);
    expect(r.problems[0]).toMatch(/can hold up to/);
  });
});

describe('saving logger data', () => {
  it('round-trips the example, and refuses data that is out of order or malformed', () => {
    const demo = DEMOS.find((d) => d.id === 'logger-week')!.investigation;
    const parsed = parseInvestigation(serialiseInvestigation(demo));
    expect(parsed.ok && parsed.value.logger.channels.length).toBe(5);
    const unordered = {
      ...demo,
      logger: {
        ...demo.logger,
        channels: [
          {
            ...demo.logger.channels[0]!,
            points: [
              [2, 1],
              [1, 1],
            ],
          },
        ],
      },
    };
    expect(parseInvestigation(JSON.stringify(unordered)).ok).toBe(false);
    const badRole = {
      ...demo,
      logger: { ...demo.logger, channels: [{ ...demo.logger.channels[0]!, role: 'nonsense' }] },
    };
    expect(parseInvestigation(JSON.stringify(badRole)).ok).toBe(false);
  });
  it('accepts a file from before logger data existed', () => {
    const { logger: _logger, ...older } = DEMOS[0]!.investigation;
    const parsed = parseInvestigation(JSON.stringify(older));
    expect(parsed.ok && parsed.value.logger.channels).toEqual([]);
  });
});

describe('which surface a column is', () => {
  it.each([
    ['North-east corner', 'externalCorner'],
    ['Window reveal', 'windowReveal'],
    ['Ceiling', 'ceiling'],
    ['External wall', 'externalWall'],
    ['Internal wall', 'internalWall'],
    ['Probe 3', 'custom'],
  ])('“%s” is %s', (label, kind) => {
    expect(guessSurfaceKind(label)).toBe(kind);
  });
});

describe('timestamps with unusual spacing', () => {
  it('still reads times with extra white space, and refuses a very long string quickly', () => {
    expect(parseTimestamp('03/11/2026   14:05')).toBe(parseTimestamp('03/11/2026 14:05'));
    expect(parseTimestamp('2026-11-03T14:05')).toBe(parseTimestamp('2026-11-03  14:05'));
    expect(parseTimestamp('03/11/2026, 2:05 pm')).toBe(parseTimestamp('03/11/2026 14:05'));
    const started = Date.now();
    expect(parseTimestamp(`2026-11-03 14:05${' '.repeat(50000)}x`)).toBeNull();
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('a file with too many rows', () => {
  it('says it was cut short instead of passing the start off as the whole', () => {
    const rows = ['t,v', ...Array.from({ length: MAX_CSV_ROWS + 20 }, (_, i) => `${i},1`)].join('\n');
    const parsed = parseCsv(rows);
    expect(parsed.truncated).toBe(true);
    expect(parseCsv('t,v\n1,2\n').truncated).toBe(false);
  });
});

describe('guessing columns from their headers', () => {
  it('reads an outside air header as outside, not inside', () => {
    expect(guessColumn('Outside Air Temperature').role).toBe('outsideTemperature');
    expect(guessColumn('Outdoor air humidity (%)').role).toBe('outsideHumidity');
    expect(guessColumn('Weather station temp').role).toBe('outsideTemperature');
  });
  it('still reads inside headers, and a bare temperature or humidity, as inside', () => {
    expect(guessColumn('Room Temperature').role).toBe('insideTemperature');
    expect(guessColumn('Indoor RH %').role).toBe('insideHumidity');
    expect(guessColumn('Air temperature').role).toBe('insideTemperature');
    expect(guessColumn('Temperature').role).toBe('insideTemperature');
  });
  it('does not convert a humidity column from °F even if it was ticked', () => {
    const r = buildChannels(
      [
        ['t', 'h'],
        ['03/11/2026 10:00', '60'],
      ],
      0,
      [
        { column: 0, role: 'timestamp', label: 't', fahrenheit: false },
        { column: 1, role: 'insideHumidity', label: 'h', fahrenheit: true },
      ],
      'dmy',
    );
    expect(r.channels[0]!.points[0]![1]).toBe(60);
  });
});
