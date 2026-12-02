/**
 * Walls, visits and the readings taken on them, and the comparisons that can honestly be made between readings.
 *
 * Every comparison here is between readings on the same scale, from the same method. An interpolated map fills the gaps
 * between measured points with an estimate and says so: it is not a measurement of the wall between the points.
 */
import type { MeterMethod, MeterReading, ScaleId } from './meter';
import { checkReading } from './meter';

export interface Wall {
  id: string;
  name: string;
  /** Length of the wall, mm. */
  widthMm: number;
  /** Height of the wall, mm. */
  heightMm: number;
  /** True when a photograph of the wall is held (in this browser) for it. */
  hasPhoto: boolean;
}

export interface Visit {
  id: string;
  label: string;
  /** ISO date. */
  date: string;
}

export type Observation = boolean | null; // true yes, false no, null not known or not recorded

export const OBSERVATIONS = [
  { key: 'tideMark', label: 'A tide mark or staining at low level' },
  { key: 'efflorescence', label: 'Salt crystals or efflorescence on the surface' },
  { key: 'dpcPresent', label: 'A damp-proof course is present' },
  { key: 'dpcBridged', label: 'The damp-proof course is bridged (raised ground, render, debris, a floor)' },
  { key: 'groundHigh', label: 'Outside ground is at or above the damp-proof course' },
  { key: 'rainwaterDefect', label: 'A defective gutter, downpipe or hopper nearby' },
  { key: 'pointingDefect', label: 'Open or eroded pointing, or cracked render' },
  { key: 'roofLeak', label: 'A roof or flashing defect above' },
  { key: 'pipeNearby', label: 'Plumbing or heating pipes behind or near the readings' },
  { key: 'recentLeak', label: 'A leak was repaired recently' },
  { key: 'recentWork', label: 'Recent building work, plastering or screeding' },
  { key: 'impermeableFinish', label: 'An impermeable finish (cement render, vinyl, tanking) covers the wall' },
  { key: 'belowGround', label: 'The wall is below outside ground level' },
  { key: 'wetWeather', label: 'The readings were taken in or after wet weather' },
] as const;

export type ObservationKey = (typeof OBSERVATIONS)[number]['key'];
export type Observations = Record<ObservationKey, Observation>;

export const blankObservations = (): Observations =>
  Object.fromEntries(OBSERVATIONS.map((o) => [o.key, null])) as Observations;

export interface MeterData {
  walls: Wall[];
  visits: Visit[];
  readings: MeterReading[];
  observations: Observations;
}

export const emptyMeter = (): MeterData => ({
  walls: [],
  visits: [],
  readings: [],
  observations: blankObservations(),
});

export const MAX_READINGS = 400;
export const MAX_WALLS = 12;
export const MAX_VISITS = 12;

/** A reading series: readings that can be compared, because they share a scale and a method. */
export interface Series {
  key: string;
  scale: ScaleId;
  method: MeterMethod;
}

export const seriesKey = (r: Pick<MeterReading, 'scale' | 'method'>): string => `${r.scale}:${r.method}`;

export function seriesOf(readings: MeterReading[]): Series[] {
  const seen = new Map<string, Series>();
  for (const r of readings)
    if (!seen.has(seriesKey(r))) seen.set(seriesKey(r), { key: seriesKey(r), scale: r.scale, method: r.method });
  return [...seen.values()];
}

/** Readings that can be used: valid, on a known wall and visit. */
export function usableReadings(m: MeterData): MeterReading[] {
  const walls = new Set(m.walls.map((w) => w.id));
  const visits = new Set(m.visits.map((v) => v.id));
  return m.readings.filter((r) => walls.has(r.wallId) && visits.has(r.visitId) && checkReading(r) === null);
}

export interface Cell {
  /** Centre of the cell, mm. */
  xMm: number;
  yMm: number;
  /** The estimated value, or null where no measured point is near enough to estimate from. */
  value: number | null;
}

/**
 * An estimate between measured points: inverse-distance weighting of the measured values within `radiusMm` of each cell
 * centre. A cell with no point within the radius has no estimate (null) rather than a guess. A cell sitting on a measured
 * point takes its value. Deterministic, and nothing here is a measurement.
 */
export function interpolate(
  points: Array<{ xMm: number; yMm: number; value: number }>,
  widthMm: number,
  heightMm: number,
  columns: number,
  rows: number,
  radiusMm: number,
  power = 2,
): Cell[] {
  const cells: Cell[] = [];
  const cw = widthMm / columns;
  const ch = heightMm / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const x = (i + 0.5) * cw;
      const y = (j + 0.5) * ch;
      let num = 0;
      let den = 0;
      let value: number | null = null;
      for (const p of points) {
        const d = Math.hypot(p.xMm - x, p.yMm - y);
        if (d > radiusMm) continue;
        if (d < 1e-6) {
          value = p.value;
          num = den = 0;
          break;
        }
        const w = 1 / d ** power;
        num += w * p.value;
        den += w;
      }
      if (value === null && den > 0) value = num / den;
      cells.push({ xMm: x, yMm: y, value });
    }
  }
  return cells;
}

/** Readings up the wall, lowest first: the vertical profile at the surface (or a chosen depth). */
export function verticalProfile(
  points: Array<{ xMm: number; yMm: number; value: number }>,
  xMm?: number,
  toleranceMm = 300,
): Array<{ yMm: number; value: number }> {
  return points
    .filter((p) => xMm === undefined || Math.abs(p.xMm - xMm) <= toleranceMm)
    .map((p) => ({ yMm: p.yMm, value: p.value }))
    .sort((a, b) => a.yMm - b.yMm);
}

/** Readings along the wall at about one height, left to right. */
export function horizontalProfile(
  points: Array<{ xMm: number; yMm: number; value: number }>,
  yMm: number,
  toleranceMm = 150,
): Array<{ xMm: number; value: number }> {
  return points
    .filter((p) => Math.abs(p.yMm - yMm) <= toleranceMm)
    .map((p) => ({ xMm: p.xMm, value: p.value }))
    .sort((a, b) => a.xMm - b.xMm);
}

export interface DepthSet {
  xMm: number;
  yMm: number;
  /** Readings at one place at different depths, shallowest first. Surface is depth 0. */
  depths: Array<{ depthMm: number; value: number }>;
}

/** Readings of one series taken at about the same place at more than one depth, to compare surface with depth. */
export function depthSets(readings: MeterReading[], matchMm = 60): DepthSet[] {
  const sets: DepthSet[] = [];
  for (const r of readings) {
    let set = sets.find((s) => Math.hypot(s.xMm - r.xMm, s.yMm - r.yMm) <= matchMm);
    if (!set) {
      set = { xMm: r.xMm, yMm: r.yMm, depths: [] };
      sets.push(set);
    }
    set.depths.push({ depthMm: r.depthMm ?? 0, value: r.value });
  }
  return sets
    .map((s) => ({ ...s, depths: s.depths.sort((a, b) => a.depthMm - b.depthMm) }))
    .filter((s) => new Set(s.depths.map((d) => d.depthMm)).size > 1);
}

export interface VisitPair {
  xMm: number;
  yMm: number;
  depthMm: number | null;
  before: number;
  after: number;
  change: number;
}

/** Pair up readings of one series at the same place and depth on two visits, to see what changed between them. */
export function compareVisits(before: MeterReading[], after: MeterReading[], matchMm = 75): VisitPair[] {
  const pairs: VisitPair[] = [];
  for (const b of before) {
    const a = after.find(
      (x) =>
        seriesKey(x) === seriesKey(b) &&
        x.wallId === b.wallId &&
        (x.depthMm ?? 0) === (b.depthMm ?? 0) &&
        Math.hypot(x.xMm - b.xMm, x.yMm - b.yMm) <= matchMm,
    );
    if (a)
      pairs.push({
        xMm: b.xMm,
        yMm: b.yMm,
        depthMm: b.depthMm,
        before: b.value,
        after: a.value,
        change: a.value - b.value,
      });
  }
  return pairs;
}

export type Trend = 'falling' | 'steady' | 'rising';

/**
 * Which way readings at the same places moved across visits, in date order. A change smaller than 5 % of the spread of
 * all the readings in the series is treated as steady, so ordinary instrument scatter is not called a trend.
 */
export function trendAcrossVisits(readingsByVisit: MeterReading[][]): { trend: Trend; pairs: number } | null {
  if (readingsByVisit.length < 2) return null;
  const all = readingsByVisit.flat();
  if (all.length === 0) return null;
  const spread = Math.max(...all.map((r) => r.value)) - Math.min(...all.map((r) => r.value));
  let total = 0;
  let count = 0;
  for (let i = 1; i < readingsByVisit.length; i++) {
    for (const p of compareVisits(readingsByVisit[i - 1]!, readingsByVisit[i]!)) {
      total += p.change;
      count++;
    }
  }
  if (count === 0) return null;
  const mean = total / count;
  const tolerance = 0.05 * spread;
  return { trend: Math.abs(mean) <= tolerance ? 'steady' : mean < 0 ? 'falling' : 'rising', pairs: count };
}

/** Spearman rank correlation between two lists, from -1 to 1. Used to describe whether readings fall as height rises. */
export function rankCorrelation(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  const rank = (values: number[]) => {
    const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const ranks = new Array<number>(n).fill(0);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && order[j + 1]![0] === order[i]![0]) j++;
      const average = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[order[k]![1]] = average;
      i = j + 1;
    }
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let k = 0; k < n; k++) {
    sxy += (rx[k]! - mx) * (ry[k]! - my);
    sxx += (rx[k]! - mx) ** 2;
    syy += (ry[k]! - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
}
