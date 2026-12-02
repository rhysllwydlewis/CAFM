/**
 * What an environmental logger shows over time. Everything is worked from the readings in the file.
 *
 * What it will not do: it never invents a surface temperature. Surface relative humidity and condensation conditions are
 * reported only for a surface channel that was recorded, and only for the times it was recorded. A hypothetical surface
 * temperature is a labelled question ("if a surface were at 14 °C"), not a finding. Durations count recorded time only:
 * a gap is a gap, and is not filled, extended or averaged across. A reading at one moment is not a sustained condition.
 */
import type { Channel, LoggerData } from './logger';
import { STANDARD_PRESSURE_PA, airState, type AirProperties } from './psychrometrics';
import { analyseSurface } from './surface';
import { clock, duration, fixed } from './format';
import { TIME_BASES, type TimeBasis } from './timezone';

export interface TimelineOptions {
  /** Used when the file has no pressure channel, Pa. */
  pressurePa: number;
  /** Surface relative humidity screening level, %. */
  surfaceThreshold: number;
  /** Room relative humidity level to count time above, %. A level the user chooses. */
  roomRhThreshold: number;
  /** A surface temperature to ask about, °C, or null. Hypothetical. */
  hypotheticalSurfaceC: number | null;
  /** A gap is an interval longer than this many times the usual one. */
  gapFactor: number;
}

export const defaultTimelineOptions = (): TimelineOptions => ({
  pressurePa: STANDARD_PRESSURE_PA,
  surfaceThreshold: 80,
  roomRhThreshold: 70,
  hypotheticalSurfaceC: null,
  gapFactor: 3,
});

export interface Gap {
  channel: string;
  start: number;
  end: number;
  ms: number;
}

export interface Period {
  start: number;
  end: number;
  /** Recorded time inside the period, ms. */
  ms: number;
}

export interface SurfaceSample {
  id: string;
  label: string;
  temperature: number | null;
  relativeHumidity: number | null;
  belowDewPoint: boolean | null;
}

export interface TimelineSample {
  t: number;
  inside: AirProperties | null;
  outside: AirProperties | null;
  insideTemperature: number | null;
  insideHumidity: number | null;
  outsideTemperature: number | null;
  outsideHumidity: number | null;
  excess: number | null;
  surfaces: SurfaceSample[];
}

export interface Stats {
  min: number;
  max: number;
  mean: number;
  count: number;
}

export interface SurfaceFinding {
  id: string;
  label: string;
  temperature: Stats;
  /** Time the surface was at or below the dew point of the room air, while both were recorded. */
  belowDewPoint: Period[];
  belowDewPointMs: number;
  /** Recorded time in which this surface and the room air were both recorded, so it could be compared. */
  comparedMs: number;
  /** Time its calculated surface humidity was at or above the screening level. */
  atOrAboveThreshold: Period[];
  atOrAboveThresholdMs: number;
}

export interface Timeline {
  /** What the times mean, so they are shown the way the file kept them. */
  timeBasis: TimeBasis;
  start: number;
  end: number;
  samples: TimelineSample[];
  /** The usual interval between readings of the main channel, ms. */
  intervalMs: number;
  gaps: Gap[];
  recordedMs: number;
  spanMs: number;
  /** Recorded time as a share of the span, %. */
  coverage: number;
  stats: Record<string, Stats>;
  roomHumidityAbove: Period[];
  roomHumidityAboveMs: number;
  /** Recorded time with a room humidity reading at both ends, so it could be counted. */
  roomHumidityComparedMs: number;
  moistureExcess: Stats | null;
  dewPoint: Stats | null;
  surfaces: SurfaceFinding[];
  hypothetical: { temperature: number; periods: Period[]; ms: number; comparedMs: number } | null;
  notes: string[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const stats = (xs: number[]): Stats | null =>
  xs.length
    ? { min: Math.min(...xs), max: Math.max(...xs), mean: xs.reduce((a, b) => a + b, 0) / xs.length, count: xs.length }
    : null;

function intervalOf(c: Channel): number {
  const d: number[] = [];
  for (let i = 1; i < c.points.length; i++) d.push(c.points[i]![0] - c.points[i - 1]![0]);
  return median(d);
}

/**
 * A channel's points in runs with no gap between them, so a line is never drawn across missing readings. A gap is the
 * same thing here as in the analysis: an interval longer than gapFactor times the channel's usual one.
 */
export function splitAtGaps(
  points: Array<[number, number]>,
  gapFactor = defaultTimelineOptions().gapFactor,
): Array<Array<[number, number]>> {
  if (points.length < 2) return points.length ? [points] : [];
  const interval = Math.max(1000, intervalOf({ points } as Channel));
  const runs: Array<Array<[number, number]>> = [];
  let run: Array<[number, number]> = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    if (points[i]![0] - points[i - 1]![0] > gapFactor * interval) {
      runs.push(run);
      run = [];
    }
    run.push(points[i]!);
  }
  runs.push(run);
  return runs;
}

/** The value of a channel at a time: its own reading, or a straight line between its two nearest readings when they are close together. */
function valueAt(c: Channel, t: number, interval: number, gapFactor: number): number | null {
  const p = c.points;
  let lo = 0;
  let hi = p.length - 1;
  if (p.length === 0 || t < p[0]![0] || t > p[hi]![0]) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p[mid]![0] <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = p[lo]!;
  if (a[0] === t) return a[1];
  const b = p[lo + 1];
  if (!b) return null;
  if (b[0] - a[0] > gapFactor * interval) return null; // never across a gap
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

function periodsOf(times: number[], weights: number[], flags: Array<boolean | null>): Period[] {
  const out: Period[] = [];
  let cur: Period | null = null;
  for (let i = 0; i < times.length; i++) {
    if (flags[i] === true && weights[i]! > 0) {
      const w = weights[i]!;
      if (cur && times[i]! - cur.end <= Math.max(w, 1) * 3 + 1) {
        cur.end = times[i]! + w;
        cur.ms += w;
      } else {
        if (cur) out.push(cur);
        cur = { start: times[i]!, end: times[i]! + w, ms: w };
      }
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function analyseTimeline(data: LoggerData, opts: TimelineOptions = defaultTimelineOptions()): Timeline | null {
  const channels = data.channels.filter((c) => c.points.length > 0);
  if (channels.length === 0) return null;
  const byRole = (role: Channel['role']) => channels.find((c) => c.role === role) ?? null;
  const surfacesCh = channels.filter((c) => c.role === 'surfaceTemperature');
  const inT = byRole('insideTemperature');
  const inH = byRole('insideHumidity');
  const outT = byRole('outsideTemperature');
  const outH = byRole('outsideHumidity');
  const press = byRole('pressure');
  const main = inT ?? inH ?? outT ?? outH ?? surfacesCh[0] ?? channels[0]!;
  const interval = Math.max(1000, intervalOf(main));
  const intervals = new Map(channels.map((c) => [c.id, Math.max(1000, intervalOf(c)) || interval]));
  const at = (c: Channel | null, t: number) => (c ? valueAt(c, t, intervals.get(c.id)!, opts.gapFactor) : null);

  const times = main.points.map((p) => p[0]);
  const weights = times.map((t, i) => {
    const next = times[i + 1];
    if (next === undefined) return 0;
    const dt = next - t;
    return dt <= opts.gapFactor * interval ? dt : 0;
  });

  // A finding only counts an interval when every reading it needs is there at both ends of it. Time after the last
  // reading of a channel, or across its gap, is not recorded time for that finding.
  const jointWeights = (flags: Array<boolean | null>) =>
    weights.map((w, i) => (w > 0 && flags[i] !== null && flags[i + 1] !== undefined && flags[i + 1] !== null ? w : 0));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  const gaps: Gap[] = [];
  for (const c of channels) {
    const iv = intervals.get(c.id)!;
    for (let i = 1; i < c.points.length; i++) {
      const dt = c.points[i]![0] - c.points[i - 1]![0];
      if (dt > opts.gapFactor * iv)
        gaps.push({ channel: c.label, start: c.points[i - 1]![0], end: c.points[i]![0], ms: dt });
    }
  }
  gaps.sort((a, b) => a.start - b.start);

  const samples: TimelineSample[] = times.map((t) => {
    const insideTemperature = at(inT, t);
    const insideHumidity = at(inH, t);
    const outsideTemperature = at(outT, t);
    const outsideHumidity = at(outH, t);
    const hpa = at(press, t);
    const pressure = hpa === null ? opts.pressurePa : hpa * 100;
    const air = (tc: number | null, rh: number | null) => {
      // Zero humidity has no dew point, and is not replaced by a small number: the air state is left unknown.
      if (tc === null || rh === null || rh <= 0) return null;
      const r = airState(tc, { kind: 'relativeHumidity', value: Math.min(100, rh) }, pressure);
      return r.ok ? r.value : null;
    };
    const inside = air(insideTemperature, insideHumidity);
    const outside = air(outsideTemperature, outsideHumidity);
    const surfaces: SurfaceSample[] = surfacesCh.map((c) => {
      const temperature = at(c, t);
      let relativeHumidity: number | null = null;
      let belowDewPoint: boolean | null = null;
      if (temperature !== null && inside) {
        const a = analyseSurface(inside, temperature, opts.surfaceThreshold);
        if (a.ok) {
          relativeHumidity = a.value.surfaceRelativeHumidity;
          belowDewPoint = a.value.belowDewPoint;
        }
      }
      return { id: c.id, label: c.label, temperature, relativeHumidity, belowDewPoint };
    });
    return {
      t,
      inside,
      outside,
      insideTemperature,
      insideHumidity,
      outsideTemperature,
      outsideHumidity,
      excess: inside && outside ? inside.absoluteHumidity - outside.absoluteHumidity : null,
      surfaces,
    };
  });

  const start = Math.min(...channels.map((c) => c.points[0]![0]));
  const end = Math.max(...channels.map((c) => c.points[c.points.length - 1]![0]));
  const recordedMs = weights.reduce((a, b) => a + b, 0);
  const spanMs = Math.max(end - start, 1);

  const channelStats: Record<string, Stats> = {};
  for (const c of channels) {
    const s = stats(c.points.map((p) => p[1]));
    if (s) channelStats[c.id] = s;
  }

  const roomFlags = samples.map((s) => (s.insideHumidity === null ? null : s.insideHumidity >= opts.roomRhThreshold));
  const roomJoint = jointWeights(roomFlags);
  const roomHumidityAbove = periodsOf(times, roomJoint, roomFlags);

  const surfaceFindings: SurfaceFinding[] = surfacesCh.map((c, k) => {
    const belowFlags = samples.map((s) => s.surfaces[k]!.belowDewPoint);
    const highFlags = samples.map((s) =>
      s.surfaces[k]!.relativeHumidity === null ? null : s.surfaces[k]!.relativeHumidity! >= opts.surfaceThreshold,
    );
    const belowJoint = jointWeights(belowFlags);
    const below = periodsOf(times, belowJoint, belowFlags);
    const high = periodsOf(times, jointWeights(highFlags), highFlags);
    return {
      id: c.id,
      label: c.label,
      temperature: channelStats[c.id]!,
      belowDewPoint: below,
      belowDewPointMs: below.reduce((a, p) => a + p.ms, 0),
      comparedMs: sum(belowJoint),
      atOrAboveThreshold: high,
      atOrAboveThresholdMs: high.reduce((a, p) => a + p.ms, 0),
    };
  });

  let hypothetical: Timeline['hypothetical'] = null;
  if (opts.hypotheticalSurfaceC !== null) {
    const t0 = opts.hypotheticalSurfaceC;
    const flags = samples.map((s) => (s.inside ? t0 <= s.inside.dewPoint : null));
    const joint = jointWeights(flags);
    const periods = periodsOf(times, joint, flags);
    hypothetical = { temperature: t0, periods, ms: periods.reduce((a, p) => a + p.ms, 0), comparedMs: sum(joint) };
  }

  const notes: string[] = [
    TIME_BASES.find((b) => b.basis === (data.timeBasis ?? 'asWritten'))!.note,
    'Durations count recorded time only. A gap is not filled or counted, and a reading at one moment is not shown to be a sustained condition.',
  ];
  if (surfacesCh.length === 0)
    notes.push(
      'No surface temperature was recorded, so condensation on a surface cannot be reported from this file. A hypothetical surface temperature can be tried, and is labelled as one.',
    );
  if (!outT || !outH)
    notes.push(
      'There is no outside temperature and humidity in the file, so the moisture excess and the comparison with outside cannot be shown.',
    );

  return {
    timeBasis: data.timeBasis ?? 'asWritten',
    start,
    end,
    samples,
    intervalMs: interval,
    gaps,
    recordedMs,
    spanMs,
    coverage: Math.min(100, (recordedMs / spanMs) * 100),
    stats: channelStats,
    roomHumidityAbove,
    roomHumidityAboveMs: roomHumidityAbove.reduce((a, p) => a + p.ms, 0),
    roomHumidityComparedMs: sum(roomJoint),
    moistureExcess: stats(samples.map((s) => s.excess).filter((x): x is number => x !== null)),
    dewPoint: stats(samples.map((s) => s.inside?.dewPoint).filter((x): x is number => typeof x === 'number')),
    surfaces: surfaceFindings,
    hypothetical,
    notes,
  };
}

/** Index of the last sample at or before a time (the first if it is earlier than all of them). */
export function sampleIndexAt(tl: Timeline, t: number): number {
  let lo = 0;
  let hi = tl.samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.samples[mid]!.t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Plain sentences about what the file shows, for the page and the reports. Each is a statement about recorded time. */
export function describeTimeline(tl: Timeline, opts: TimelineOptions): string[] {
  const out: string[] = [];
  out.push(
    `The record runs from ${clock(tl.start, tl.timeBasis)} to ${clock(tl.end, tl.timeBasis)}: ${duration(tl.spanMs)}, of which ${duration(tl.recordedMs)} (${fixed(tl.coverage, 0)} %) was recorded.`,
  );
  if (tl.gaps.length) {
    const longest = tl.gaps.reduce((p, c) => (c.ms > p.ms ? c : p));
    // Several channels usually stop together, so count the stretches of time rather than every channel's gap.
    let stretches = 0;
    let reach = -Infinity;
    for (const g of tl.gaps) {
      if (g.start >= reach) stretches += 1;
      reach = Math.max(reach, g.end);
    }
    out.push(
      `${stretches} gap${stretches === 1 ? '' : 's'} in the record${tl.gaps.length === stretches ? '' : ` (${tl.gaps.length} counting each channel)`}, the longest ${duration(longest.ms)} in “${longest.channel}” from ${clock(longest.start, tl.timeBasis)}.`,
    );
  } else out.push('No gaps were found in the record.');
  if (tl.samples.some((s) => s.insideHumidity !== null)) {
    out.push(
      tl.roomHumidityComparedMs === 0
        ? 'There was no stretch of recorded time with room humidity readings at both ends, so time at a humidity level cannot be counted.'
        : tl.roomHumidityAboveMs > 0
          ? `Room relative humidity was at or above ${fixed(opts.roomRhThreshold, 0)} % for ${duration(tl.roomHumidityAboveMs)} of recorded time, in ${tl.roomHumidityAbove.length} period${tl.roomHumidityAbove.length === 1 ? '' : 's'}.`
          : `Room relative humidity did not reach ${fixed(opts.roomRhThreshold, 0)} % in the ${duration(tl.roomHumidityComparedMs)} of recorded time that could be counted.`,
    );
  }
  for (const s of tl.surfaces) {
    out.push(
      s.comparedMs === 0
        ? `${s.label} could not be compared with the dew point: there was no recorded time when both this surface and the room air (temperature and humidity) were recorded.`
        : s.belowDewPointMs > 0
          ? `${s.label} was at or below the dew point of the room air for ${duration(s.belowDewPointMs)} of recorded time, in ${s.belowDewPoint.length} period${s.belowDewPoint.length === 1 ? '' : 's'}. Condensation conditions were present then; this does not show that water formed.`
          : `${s.label} was not at or below the dew point of the room air in the ${duration(s.comparedMs)} of recorded time that could be compared.`,
    );
  }
  for (const s of tl.surfaces) {
    if (s.comparedMs > 0 && s.atOrAboveThresholdMs > 0)
      out.push(
        `${s.label}: its calculated surface humidity was at or above the ${fixed(opts.surfaceThreshold, 0)} % screening level for ${duration(s.atOrAboveThresholdMs)} of recorded time. That is a screening level, not a measurement of mould or damp.`,
      );
  }
  if (tl.hypothetical)
    out.push(
      tl.hypothetical.comparedMs === 0
        ? `Hypothetical, not recorded: a surface at ${fixed(tl.hypothetical.temperature, 1)} °C could not be compared with the room air, because there was no recorded time with both its temperature and humidity.`
        : `Hypothetical, not recorded: a surface at ${fixed(tl.hypothetical.temperature, 1)} °C would have been at or below the dew point of the room air for ${duration(tl.hypothetical.ms)} of the ${duration(tl.hypothetical.comparedMs)} of recorded time that could be compared.`,
    );
  return out;
}

/** The values at a sample, shaped to load into an investigation. Missing readings stay missing (null), never zero. */
export function readingsFromSample(s: TimelineSample) {
  return {
    inside: { temperature: s.insideTemperature, humidity: s.insideHumidity },
    outside: { temperature: s.outsideTemperature, humidity: s.outsideHumidity },
    surfaces: s.surfaces.map((x) => ({ id: x.id, label: x.label, temperature: x.temperature })),
  };
}
