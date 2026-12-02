import { describe, expect, it } from 'vitest';
import {
  DEMOS,
  compareVisits,
  depthSets,
  horizontalProfile,
  interpolate,
  rankCorrelation,
  seriesKey,
  trendAcrossVisits,
  usableReadings,
  verticalProfile,
  type MeterReading,
} from '../src';

const demo = (id: string) => DEMOS.find((d) => d.id === id)!.investigation;

describe('interpolation', () => {
  const points = [
    { xMm: 500, yMm: 500, value: 10 },
    { xMm: 1500, yMm: 500, value: 50 },
  ];
  it('gives a cell on a measured point that point’s value, and nothing where no point is near', () => {
    const cells = interpolate(points, 2000, 1000, 4, 2, 600);
    const near = cells.find((c) => c.xMm === 250 && c.yMm === 250)!;
    expect(near.value).not.toBeNull();
    const far = interpolate(points, 6000, 3000, 6, 3, 400).filter((c) => c.value === null);
    expect(far.length).toBeGreaterThan(0);
    const onPoint = interpolate([{ xMm: 250, yMm: 250, value: 33 }], 1000, 1000, 2, 2, 800).find(
      (c) => c.xMm === 250 && c.yMm === 250,
    )!;
    expect(onPoint.value).toBe(33);
  });
  it('stays between the measured values and is the same every time', () => {
    const a = interpolate(points, 2000, 1000, 8, 4, 1200);
    const b = interpolate(points, 2000, 1000, 8, 4, 1200);
    expect(a).toEqual(b);
    for (const c of a) if (c.value !== null) expect(c.value >= 10 && c.value <= 50).toBe(true);
  });
  it('is nearer the value of the nearer point', () => {
    const cells = interpolate(points, 2000, 1000, 4, 2, 1200);
    const left = cells.find((c) => c.xMm === 250 && c.yMm === 250)!;
    const right = cells.find((c) => c.xMm === 1750 && c.yMm === 250)!;
    expect(left.value!).toBeLessThan(right.value!);
  });
});

describe('profiles and comparisons', () => {
  const low = usableReadings(demo('low-level-readings').meter).filter((r) => r.xMm === 1000);
  it('lists a vertical profile lowest first', () => {
    const profile = verticalProfile(low);
    expect(profile.map((p) => p.yMm)).toEqual([150, 300, 450, 600, 900, 1200, 1500]);
    expect(profile[0]!.value).toBeGreaterThan(profile[profile.length - 1]!.value);
  });
  it('picks readings along one height', () => {
    const all = usableReadings(demo('low-level-readings').meter);
    expect(horizontalProfile(all, 300, 50).map((p) => p.xMm)).toEqual([1000, 2600]);
  });
  it('finds places read at more than one depth, and only those', () => {
    const base: MeterReading = { ...low[0]!, id: 'x1', depthMm: null };
    const deep: MeterReading = { ...base, id: 'x2', depthMm: 40, value: 20 };
    const other: MeterReading = { ...base, id: 'x3', xMm: 3000 };
    const sets = depthSets([base, deep, other]);
    expect(sets).toHaveLength(1);
    expect(sets[0]!.depths.map((d) => d.depthMm)).toEqual([0, 40]);
  });
  it('pairs readings across visits at the same place and says which way they went', () => {
    const m = demo('drying-after-leak').meter;
    const r = usableReadings(m);
    const v = (id: string) => r.filter((x) => x.visitId === id);
    const pairs = compareVisits(v('v1'), v('v2'));
    expect(pairs).toHaveLength(6);
    expect(pairs.every((p) => p.change < 0)).toBe(true);
    expect(trendAcrossVisits([v('v1'), v('v2'), v('v3')])?.trend).toBe('falling');
  });
  it('calls small changes steady, not a trend', () => {
    const m = demo('plumbing-leak').meter;
    const r = usableReadings(m);
    expect(trendAcrossVisits([r.filter((x) => x.visitId === 'v1'), r.filter((x) => x.visitId === 'v2')])?.trend).toBe(
      'steady',
    );
  });
  it('does not compare readings from different scales', () => {
    const a = low[0]!;
    expect(seriesKey(a)).toBe('relative:capacitance');
    const other: MeterReading = { ...a, scale: 'wme', method: 'pin' };
    expect(compareVisits([a], [{ ...other, visitId: 'v2' }])).toEqual([]);
  });
});

describe('rank correlation', () => {
  it('is −1 when readings fall exactly as height rises, 1 when they rise, and handles ties', () => {
    expect(rankCorrelation([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 9);
    expect(rankCorrelation([1, 2, 3, 4], [1, 5, 9, 12])).toBeCloseTo(1, 9);
    expect(rankCorrelation([1, 2, 3, 4], [5, 5, 5, 5])).toBeNull();
    expect(rankCorrelation([1, 2], [1, 2])).toBeNull();
    expect(Math.abs(rankCorrelation([1, 2, 3, 4, 5], [2, 2, 3, 5, 4])!)).toBeLessThanOrEqual(1);
  });
});
