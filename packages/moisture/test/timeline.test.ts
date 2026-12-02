import { describe, expect, it } from 'vitest';
import {
  DEMOS,
  airState,
  analyseSurface,
  analyseTimeline,
  defaultTimelineOptions,
  describeTimeline,
  readingsFromSample,
  sampleIndexAt,
  splitAtGaps,
  type Channel,
  type LoggerData,
} from '../src';

const HOUR = 3600000;
const start = Date.UTC(2026, 10, 2);
const series = (values: number[], stepMs = HOUR, skip: number[] = []): Array<[number, number]> =>
  values.flatMap((v, i) => (skip.includes(i) ? [] : [[start + i * stepMs, v] as [number, number]]));
const channel = (id: string, role: Channel['role'], points: Array<[number, number]>, label = id): Channel => ({
  id,
  role,
  label,
  points,
});
const demoLogger = () => structuredClone(DEMOS.find((d) => d.id === 'logger-week')!.investigation.logger);

describe('the timeline from a logger', () => {
  it('gives nothing for an empty file', () => {
    expect(analyseTimeline({ source: '', channels: [] })).toBeNull();
  });
  it('works out the same air state at each time as the engine does for the same readings', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [channel('a', 'insideTemperature', series([20, 21])), channel('b', 'insideHumidity', series([75, 60]))],
    };
    const tl = analyseTimeline(data)!;
    const direct = airState(20, { kind: 'relativeHumidity', value: 75 });
    expect(direct.ok && tl.samples[0]!.inside!.dewPoint).toBeCloseTo(direct.ok ? direct.value.dewPoint : 0, 9);
    expect(tl.samples[0]!.inside!.dewPoint).toBeCloseTo(15.4, 1);
  });
  it('finds gaps and never counts them as recorded time', () => {
    // Hourly readings with hours 4 to 8 missing: a five-hour hole.
    const data: LoggerData = {
      source: 'x',
      channels: [channel('a', 'insideTemperature', series(Array(12).fill(18), HOUR, [4, 5, 6, 7, 8]))],
    };
    const tl = analyseTimeline(data)!;
    expect(tl.gaps).toHaveLength(1);
    expect(tl.gaps[0]!.ms).toBe(6 * HOUR); // the readings either side are six hours apart
    // 12 readings an hour apart span 11 hours, but only the time between readings that sit next to each other is recorded.
    expect(tl.spanMs).toBe(11 * HOUR);
    expect(tl.recordedMs).toBe(3 * HOUR + 2 * HOUR); // 0-3 (three intervals) and 9-11 (two intervals)
    expect(tl.coverage).toBeLessThan(50);
  });
  it('counts channels that stop together as one gap in the summary', () => {
    const skip = [4, 5, 6, 7, 8];
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series(Array(12).fill(18), HOUR, skip)),
        channel('b', 'insideHumidity', series(Array(12).fill(60), HOUR, skip)),
      ],
    };
    const tl = analyseTimeline(data)!;
    expect(tl.gaps).toHaveLength(2);
    const text = describeTimeline(tl, defaultTimelineOptions()).join(' ');
    expect(text).toContain('1 gap in the record (2 counting each channel)');
  });
  it('splits a line at a gap so it is never drawn across missing readings', () => {
    const runs = splitAtGaps(series(Array(12).fill(18), HOUR, [4, 5, 6, 7, 8]));
    expect(runs.map((r) => r.length)).toEqual([4, 3]);
    expect(splitAtGaps(series([1, 2, 3]))).toHaveLength(1);
    expect(splitAtGaps([])).toEqual([]);
  });
  it('does not count time for a finding that has only a single instant of recorded data', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('t', 'insideTemperature', series(Array(24).fill(20))),
        channel('h', 'insideHumidity', series(Array(24).fill(70))),
        // One surface reading, colder than the room's dew point, and nothing either side of it.
        channel('s', 'surfaceTemperature', [[start + 5 * HOUR, 8]], 'Corner'),
      ],
    };
    const tl = analyseTimeline(data)!;
    expect(tl.surfaces[0]!.belowDewPointMs).toBe(0);
    expect(tl.surfaces[0]!.comparedMs).toBe(0);
    const text = describeTimeline(tl, defaultTimelineOptions()).join(' ');
    expect(text).toContain('Corner could not be compared with the dew point');
    expect(text).not.toContain('Corner was not at or below the dew point');
  });
  it('says a surface cannot be compared when the room air was not recorded, rather than that it was clear', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [channel('s', 'surfaceTemperature', series(Array(10).fill(8)), 'Corner')],
    };
    const text = describeTimeline(analyseTimeline(data)!, defaultTimelineOptions()).join(' ');
    expect(text).toContain('Corner could not be compared with the dew point');
  });
  it('does not count the interval after a humidity channel’s last reading before its own gap', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('t', 'insideTemperature', series(Array(24).fill(20))),
        channel('h', 'insideHumidity', series(Array(24).fill(80), HOUR, [10, 11, 12, 13, 14])),
      ],
    };
    const tl = analyseTimeline(data)!;
    // Hours 0 to 9 are nine intervals and 15 to 23 are eight. The hour from 9 to 10 is not recorded humidity.
    expect(tl.roomHumidityAboveMs).toBe(17 * HOUR);
    expect(tl.roomHumidityComparedMs).toBe(17 * HOUR);
  });
  it('reports the compared time in a negative finding', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('t', 'insideTemperature', series(Array(5).fill(20))),
        channel('h', 'insideHumidity', series(Array(5).fill(50))),
        channel('s', 'surfaceTemperature', series(Array(5).fill(19)), 'Wall'),
      ],
    };
    const text = describeTimeline(analyseTimeline(data)!, defaultTimelineOptions()).join(' ');
    expect(text).toContain(
      'Wall was not at or below the dew point of the room air in the 4 h of recorded time that could be compared',
    );
  });
  it('leaves the air state unknown at 0 % humidity instead of inventing a small value', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('t', 'insideTemperature', series([20, 20, 20])),
        channel('h', 'insideHumidity', series([60, 0, 60])),
      ],
    };
    const tl = analyseTimeline(data)!;
    expect(tl.samples[1]!.inside).toBeNull();
    expect(tl.samples[1]!.insideHumidity).toBe(0);
    expect(tl.samples[0]!.inside).not.toBeNull();
  });
  it('does not join readings across a gap when lining channels up', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series(Array(10).fill(18))),
        channel('s', 'surfaceTemperature', series([10, 10, 10, 10, 10, 10, 10, 10, 10, 10], HOUR, [3, 4, 5, 6])),
      ],
    };
    const tl = analyseTimeline(data)!;
    // Hours 4 and 5 lie inside the gap of the surface channel: no value, not an interpolated one.
    expect(tl.samples[4]!.surfaces[0]!.temperature).toBeNull();
    expect(tl.samples[5]!.surfaces[0]!.temperature).toBeNull();
    expect(tl.samples[2]!.surfaces[0]!.temperature).toBe(10);
  });
  it('counts the time room humidity was at or above a level, by recorded time only', () => {
    const rh = [60, 72, 75, 74, 60, 60, 71, 71, 60, 60];
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series(Array(10).fill(19))),
        channel('b', 'insideHumidity', series(rh)),
      ],
    };
    const tl = analyseTimeline(data, { ...defaultTimelineOptions(), roomRhThreshold: 70 })!;
    expect(tl.roomHumidityAbove).toHaveLength(2);
    expect(tl.roomHumidityAboveMs).toBe(5 * HOUR);
    expect(tl.roomHumidityAbove[0]!.ms).toBe(3 * HOUR);
  });
  it('reports nothing about surfaces when no surface temperature was recorded, and never invents one', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series([19, 19, 19])),
        channel('b', 'insideHumidity', series([70, 70, 70])),
      ],
    };
    const tl = analyseTimeline(data)!;
    expect(tl.surfaces).toEqual([]);
    expect(tl.samples.every((s) => s.surfaces.length === 0)).toBe(true);
    expect(tl.notes.join(' ')).toMatch(/No surface temperature was recorded/);
    expect(describeTimeline(tl, defaultTimelineOptions()).join(' ')).not.toMatch(
      /condensation conditions were present/i,
    );
  });
  it('finds when a recorded surface was at or below the dew point, and matches the surface calculation', () => {
    const t = [19, 19, 19, 19, 19, 19];
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series(t)),
        channel('b', 'insideHumidity', series(t.map(() => 75))),
        channel('s', 'surfaceTemperature', series([17, 15, 14, 16, 17, 17]), 'Corner'),
      ],
    };
    const tl = analyseTimeline(data)!;
    const f = tl.surfaces[0]!;
    // 19 °C and 75 % has a dew point of about 14.4 °C: only the 14 °C reading is below it.
    expect(f.belowDewPoint).toHaveLength(1);
    expect(f.belowDewPointMs).toBe(HOUR);
    const air = airState(19, { kind: 'relativeHumidity', value: 75 });
    if (!air.ok) throw new Error();
    const direct = analyseSurface(air.value, 15);
    expect(direct.ok && tl.samples[1]!.surfaces[0]!.relativeHumidity).toBeCloseTo(
      direct.ok ? direct.value.surfaceRelativeHumidity : 0,
      9,
    );
    expect(tl.samples[2]!.surfaces[0]!.belowDewPoint).toBe(true);
    expect(tl.samples[1]!.surfaces[0]!.belowDewPoint).toBe(false);
  });
  it('labels a hypothetical surface temperature as hypothetical, not recorded', () => {
    const data: LoggerData = {
      source: 'x',
      channels: [
        channel('a', 'insideTemperature', series([19, 19, 19, 19])),
        channel('b', 'insideHumidity', series([75, 75, 75, 75])),
      ],
    };
    const tl = analyseTimeline(data, { ...defaultTimelineOptions(), hypotheticalSurfaceC: 14 })!;
    expect(tl.hypothetical).not.toBeNull();
    expect(tl.hypothetical!.ms).toBe(3 * HOUR);
    expect(describeTimeline(tl, { ...defaultTimelineOptions(), hypotheticalSurfaceC: 14 }).join(' ')).toMatch(
      /Hypothetical, not recorded/,
    );
  });
  it('shows moisture excess only when there are inside and outside readings', () => {
    const inside = [
      channel('a', 'insideTemperature', series([20, 20])),
      channel('b', 'insideHumidity', series([60, 60])),
    ];
    expect(analyseTimeline({ source: 'x', channels: inside })!.moistureExcess).toBeNull();
    const both = [
      ...inside,
      channel('c', 'outsideTemperature', series([5, 5])),
      channel('d', 'outsideHumidity', series([90, 90])),
    ];
    expect(analyseTimeline({ source: 'x', channels: both })!.moistureExcess!.mean).toBeGreaterThan(4);
  });
  it('uses a pressure channel when there is one', () => {
    const base = [
      channel('a', 'insideTemperature', series([20, 20])),
      channel('b', 'insideHumidity', series([50, 50])),
    ];
    const high = analyseTimeline({ source: 'x', channels: base })!.samples[0]!.inside!;
    const low = analyseTimeline({ source: 'x', channels: [...base, channel('p', 'pressure', series([900, 900]))] })!
      .samples[0]!.inside!;
    expect(low.pressure).toBe(90000);
    expect(low.humidityRatio).toBeGreaterThan(high.humidityRatio);
  });
  it('finds the sample at or before a time, and loads readings as they are, with missing ones left missing', () => {
    const tl = analyseTimeline({ source: 'x', channels: [channel('a', 'insideTemperature', series([18, 19, 20]))] })!;
    expect(sampleIndexAt(tl, start + 90 * 60000)).toBe(1);
    expect(sampleIndexAt(tl, start - HOUR)).toBe(0);
    const r = readingsFromSample(tl.samples[1]!);
    expect(r.inside).toEqual({ temperature: 19, humidity: null });
    expect(r.outside).toEqual({ temperature: null, humidity: null });
  });
});

describe('the example week', () => {
  it('has the gap, the early-morning humidity peaks and the corner below the dew point that it says it has', () => {
    const tl = analyseTimeline(demoLogger(), defaultTimelineOptions())!;
    expect(tl.gaps.some((g) => g.ms >= 7 * HOUR)).toBe(true);
    expect(tl.surfaces).toHaveLength(1);
    expect(tl.surfaces[0]!.belowDewPointMs).toBeGreaterThan(0);
    expect(tl.roomHumidityAboveMs).toBeGreaterThan(0);
    expect(tl.moistureExcess!.mean).toBeGreaterThan(0);
    // The morning peak: humidity is higher at 07:00 than at 15:00 on the first day.
    const at = (h: number) => tl.samples.find((s) => s.t === start + h * HOUR)!.insideHumidity!;
    expect(at(7)).toBeGreaterThan(at(15));
  });
  it('says what it found in sentences that never claim water formed', () => {
    const opts = defaultTimelineOptions();
    const text = describeTimeline(analyseTimeline(demoLogger(), opts)!, opts).join(' ');
    expect(text).toMatch(/gap/);
    expect(text).toMatch(/this does not show that water formed/);
    expect(text).not.toMatch(/\d+\s?%\s+(certain|likely)/i);
  });
});

describe('a saved record with impossible readings', () => {
  it('is refused when it is loaded, rather than analysed', async () => {
    const { parseInvestigation, serialiseInvestigation, blankInvestigation } = await import('../src');
    const inv = blankInvestigation();
    inv.logger = {
      source: 'x',
      channels: [channel('h', 'insideHumidity', series([60, 5000]))],
    };
    expect(parseInvestigation(serialiseInvestigation(inv)).ok).toBe(false);
    inv.logger = { source: 'x', channels: [channel('h', 'insideHumidity', series([60, 61]))] };
    expect(parseInvestigation(serialiseInvestigation(inv)).ok).toBe(true);
  });
});
