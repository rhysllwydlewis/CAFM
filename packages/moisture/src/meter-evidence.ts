/**
 * Reading moisture meter evidence. Each possible mechanism is reported as what the readings and observations show, what
 * supports it, what weighs against it, what cannot be concluded and what would help. There are no probabilities, no
 * verdicts, and several mechanisms can be true at once. Elevated electronic readings alone never diagnose one.
 *
 * The pattern words ("falls as height rises", "one place is much higher") come from rank correlation and simple
 * comparisons between readings on the same scale. They describe the readings. They do not say what caused them.
 */
import type { Assessment, EvidenceStatus } from './interpret';
import type { Investigation } from './investigation';
import { materialProfile } from './materials';
import { methodProfile, scaleProfile, type MeterReading } from './meter';
import {
  rankCorrelation,
  seriesKey,
  trendAcrossVisits,
  usableReadings,
  type Observations,
  type Trend,
  type Visit,
  type Wall,
} from './wall';

const ELECTRICAL = new Set(['pin', 'capacitance', 'deepProbe', 'resistance']);
const REFERENCE = new Set(['sample', 'hygrometer']);
/** A reading at or shallower than this is treated as a surface reading when judging patterns up a wall. */
const SURFACE_MM = 30;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

interface Pattern {
  count: number;
  series: string;
  scaleLabel: string;
  unit: string;
  /** Readings fall as height rises. */
  fallsWithHeight: boolean;
  /** Readings rise with height. */
  risesWithHeight: boolean;
  /** One place is much higher than the rest, and only a few readings are near it. */
  hotspot: { yMm: number; xMm: number; value: number } | null;
  lowMean: number | null;
  highMean: number | null;
  rho: number | null;
}

/** The pattern in the surface readings of the best-covered series on a wall at one visit. */
function patternFor(readings: MeterReading[]): Pattern | null {
  const surface = readings.filter((r) => (r.depthMm ?? 0) <= SURFACE_MM);
  const groups = new Map<string, MeterReading[]>();
  for (const r of surface) groups.set(seriesKey(r), [...(groups.get(seriesKey(r)) ?? []), r]);
  let best: MeterReading[] = [];
  for (const g of groups.values()) if (g.length > best.length) best = g;
  if (best.length < 3) return null;
  const values = best.map((r) => r.value);
  const heights = best.map((r) => r.yMm);
  const spread = Math.max(...values) - Math.min(...values);
  const rho = rankCorrelation(heights, values);
  const low = best.filter((r) => r.yMm <= 600).map((r) => r.value);
  const high = best.filter((r) => r.yMm >= 1200).map((r) => r.value);
  const lowMean = low.length ? mean(low) : null;
  const highMean = high.length ? mean(high) : null;
  const sc = scaleProfile(best[0]!.scale);
  const top = best.reduce((p, c) => (c.value > p.value ? c : p));
  const near = best.filter((r) => Math.hypot(r.xMm - top.xMm, r.yMm - top.yMm) <= 400).length;
  const hotspot =
    spread > 0 && top.value - median(values) > 0.5 * spread && near <= 2
      ? { yMm: top.yMm, xMm: top.xMm, value: top.value }
      : null;
  return {
    count: best.length,
    series: seriesKey(best[0]!),
    scaleLabel: sc.label,
    unit: sc.unit,
    fallsWithHeight:
      rho !== null && rho <= -0.5 && lowMean !== null && highMean !== null && lowMean - highMean > 0.15 * spread,
    risesWithHeight:
      rho !== null && rho >= 0.5 && lowMean !== null && highMean !== null && highMean - lowMean > 0.15 * spread,
    hotspot,
    lowMean,
    highMean,
    rho,
  };
}

const order = (visits: Visit[]) => [...visits].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

interface WallContext {
  wall: Wall;
  all: MeterReading[];
  latest: MeterReading[];
  latestVisit: Visit;
  pattern: Pattern | null;
  trend: { trend: Trend; pairs: number } | null;
  obs: Observations;
}

function status(s: EvidenceStatus): EvidenceStatus {
  return s;
}

const GROUND_CAUTION =
  'Rising damp cannot be diagnosed from elevated low-level readings from an electronic meter alone: salts, a leak, condensation or a wet floor edge can produce the same pattern.';

export function interpretMeter(inv: Investigation): Assessment[] {
  const m = inv.meter;
  const readings = usableReadings(m);
  if (readings.length === 0) return [];
  const visits = order(m.visits.filter((v) => readings.some((r) => r.visitId === v.id)));
  const out: Assessment[] = [];
  const obs = m.observations;

  for (const wall of m.walls) {
    const all = readings.filter((r) => r.wallId === wall.id);
    if (all.length === 0) continue;
    const wallVisits = visits.filter((v) => all.some((r) => r.visitId === v.id));
    const latestVisit = wallVisits[wallVisits.length - 1]!;
    const latest = all.filter((r) => r.visitId === latestVisit.id);
    const pattern = patternFor(latest);
    // The trend uses the best-covered series, visit by visit.
    const key = pattern?.series;
    const byVisit = wallVisits.map((v) =>
      all.filter((r) => r.visitId === v.id && (key ? seriesKey(r) === key : true) && (r.depthMm ?? 0) <= SURFACE_MM),
    );
    const trend = byVisit.length >= 2 ? trendAcrossVisits(byVisit) : null;
    const ctx: WallContext = { wall, all, latest, latestVisit, pattern, trend, obs };
    out.push(...assessWall(ctx));
  }
  return out;
}

function assessWall(c: WallContext): Assessment[] {
  const { wall, pattern: p, obs, trend, latestVisit } = c;
  const where = `${wall.name}, ${latestVisit.label || latestVisit.date || 'latest visit'}`;
  const out: Assessment[] = [];
  const electricalOnly = c.all.every((r) => ELECTRICAL.has(r.method));
  const hasDepthData = c.all.some((r) => (r.depthMm ?? 0) > SURFACE_MM) || c.all.some((r) => REFERENCE.has(r.method));
  const describe = p
    ? `${p.count} surface readings on the ${p.scaleLabel.toLowerCase()} scale${p.lowMean !== null && p.highMean !== null ? `: about ${p.lowMean.toFixed(0)} below 600 mm and ${p.highMean.toFixed(0)} above 1,200 mm` : ''}`
    : null;

  // Ground-related moisture
  {
    const supports: string[] = [];
    const against: string[] = [];
    if (p?.fallsWithHeight && describe) supports.push(`The readings fall as height rises: ${describe}.`);
    if (obs.tideMark) supports.push('A tide mark or staining was seen at low level.');
    if (obs.dpcBridged) supports.push('The damp-proof course is bridged.');
    if (obs.dpcPresent === false) supports.push('There is no damp-proof course.');
    if (obs.groundHigh) supports.push('The outside ground is at or above the damp-proof course.');
    if (p?.risesWithHeight) against.push('The readings are higher higher up the wall than low down.');
    if (p?.hotspot && obs.pipeNearby)
      against.push(
        'One place is much higher than the rest and there are pipes nearby, which points to a local source.',
      );
    if (obs.recentLeak) against.push('A leak was repaired recently, so the moisture may be left over from it.');
    if (obs.dpcPresent && obs.dpcBridged === false && obs.groundHigh === false)
      against.push('A damp-proof course is present, not bridged, and the ground is below it.');
    const corroborators = [obs.tideMark, obs.dpcBridged, obs.dpcPresent === false, obs.groundHigh].filter(
      Boolean,
    ).length;
    let s: EvidenceStatus;
    if (!p) s = 'insufficient';
    else if (p.fallsWithHeight && corroborators >= 2 && hasDepthData) s = status('supporting');
    else if (p.fallsWithHeight || obs.tideMark) s = status('possible');
    else s = status('notDemonstrated');
    out.push({
      id: `groundMoisture:${wall.id}`,
      title: `Ground-related moisture: ${wall.name}`,
      status: s,
      summary: !p
        ? `${where}: fewer than three surface readings on one scale, so no pattern up the wall can be described.`
        : s === 'notDemonstrated'
          ? `${where}: the readings do not fall as height rises, and no tide mark was recorded.`
          : `${where}: ${p.fallsWithHeight ? 'the readings are higher low down and fall with height' : 'a tide mark was seen'}${s === 'supporting' ? ', with more than one observation that fits ground moisture and readings that are not from the surface meter alone' : ''}.`,
      supports,
      against,
      cannotConclude: [
        GROUND_CAUTION,
        'Where the moisture came from, or whether it is rising from the ground.',
        ...(electricalOnly
          ? [
              'Anything about the water in the wall from electrical readings only: none of them is a measure of water content.',
            ]
          : []),
      ],
      next: [
        'Take samples at several heights and depths and test them (gravimetric or calcium carbide), so the water in the wall is measured and not only indicated.',
        'Check the damp-proof course, the outside ground level, drainage and anything bridging them.',
        'Test a sample for soluble salts, and repeat the readings on another visit and in a different season.',
      ],
    });
  }

  // Penetrating damp
  {
    const defect = obs.rainwaterDefect || obs.pointingDefect || obs.roofLeak;
    const pattern = !!(p && (p.risesWithHeight || p.hotspot));
    if (defect || pattern) {
      const supports: string[] = [];
      if (obs.rainwaterDefect) supports.push('A defective gutter, downpipe or hopper was seen nearby.');
      if (obs.pointingDefect) supports.push('Open or eroded pointing, or cracked render, was seen.');
      if (obs.roofLeak) supports.push('A roof or flashing defect was seen above.');
      if (p?.risesWithHeight) supports.push('The readings are higher higher up the wall.');
      if (p?.hotspot) supports.push('One place is much higher than the rest.');
      if (obs.wetWeather)
        supports.push('The readings were taken in or after wet weather, so they may be higher than usual.');
      const against: string[] = [];
      if (p?.fallsWithHeight)
        against.push('The readings fall as height rises, which fits low-level sources better than rain from above.');
      if (obs.impermeableFinish) against.push('An impermeable finish can hold moisture in whatever its source.');
      out.push({
        id: `penetrating:${wall.id}`,
        title: `Penetrating damp: ${wall.name}`,
        status: defect && pattern ? 'supporting' : defect ? 'possible' : 'further',
        summary: defect
          ? `${where}: a defect that lets rain in was observed${pattern ? ' and the readings show a pattern that fits it' : ''}.`
          : `${where}: the readings show a pattern that could fit rain getting in, but no defect was recorded.`,
        supports,
        against,
        cannotConclude: [
          'That the observed defect is where the moisture is coming in: it has to be shown to line up with the wet area.',
          'That rain is the only source.',
        ],
        next: [
          'Compare readings in dry spells and after rain, and look for the wet area lining up with the defect.',
          'Check the external face: pointing, render, sills, flashings, gutters and downpipes, and what happens to water at the defect.',
        ],
      });
    }
  }

  // Plumbing or other local leak
  {
    const persists = trend ? trend.trend !== 'falling' : null;
    if (p?.hotspot || obs.pipeNearby) {
      const supports: string[] = [];
      const against: string[] = [];
      if (p?.hotspot) supports.push('One place is much higher than the rest, with few readings near it.');
      if (obs.pipeNearby) supports.push('There are pipes behind or near the readings.');
      if (trend && persists)
        supports.push(`The readings at the same places have not fallen across visits (${trend.trend}).`);
      if (p?.fallsWithHeight) against.push('The readings show a broad pattern up the wall rather than one wet place.');
      if (obs.recentLeak && trend?.trend === 'falling')
        against.push(
          'The readings are falling after a repaired leak, which fits drying out rather than a continuing leak.',
        );
      if (obs.pipeNearby === false) against.push('No pipes were recorded behind or near the readings.');
      out.push({
        id: `plumbing:${wall.id}`,
        title: `Plumbing or local leak: ${wall.name}`,
        status: p?.hotspot && obs.pipeNearby && persists ? 'supporting' : p?.hotspot ? 'possible' : 'further',
        summary: p?.hotspot
          ? `${where}: one place stands out from the rest${obs.pipeNearby ? ', and there are pipes nearby' : ''}.`
          : `${where}: there are pipes near the readings, but no single place stands out from the rest.`,
        supports,
        against,
        cannotConclude: [
          'That a pipe is leaking: that needs the pipe tested or inspected.',
          'That the high place has the same cause as the rest of the wall.',
        ],
        next: [
          'Pressure test or inspect the pipework, check meter readings for water use, and use a thermal image or leak detection where suitable.',
          'Repeat the readings to see whether the high place keeps its value.',
        ],
      });
    }
  }

  // Hygroscopic salts: electrical readings high where a reference measure is low
  {
    const electrical = c.latest.filter((r) => ELECTRICAL.has(r.method));
    const reference = c.latest.filter((r) => REFERENCE.has(r.method));
    let mismatch = false;
    let detail = '';
    if (electrical.length >= 2 && reference.length >= 2) {
      const eMed = median(electrical.map((r) => r.value));
      const rMed = median(reference.map((r) => r.value));
      for (const e of electrical) {
        if (e.value <= eMed) continue;
        const near = reference.reduce((b, r) =>
          Math.hypot(r.xMm - e.xMm, r.yMm - e.yMm) < Math.hypot(b.xMm - e.xMm, b.yMm - e.yMm) ? r : b,
        );
        if (Math.hypot(near.xMm - e.xMm, near.yMm - e.yMm) <= 250 && near.value < rMed) {
          mismatch = true;
          detail = `At about ${near.xMm.toFixed(0)} mm along and ${near.yMm.toFixed(0)} mm up, the electrical reading is above the middle of its readings while the measured sample is below the middle of its own.`;
          break;
        }
      }
    }
    if (mismatch || obs.efflorescence) {
      const supports: string[] = [];
      if (mismatch) supports.push(detail);
      if (obs.efflorescence) supports.push('Salt crystals or efflorescence were seen on the surface.');
      out.push({
        id: `salts:${wall.id}`,
        title: `Hygroscopic salts: ${wall.name}`,
        status: mismatch && obs.efflorescence ? 'supporting' : 'possible',
        summary: `${where}: ${mismatch ? 'electrical readings run high where measured samples do not' : 'salts were seen on the surface'}${mismatch && obs.efflorescence ? ', and salts were seen on the surface' : ''}.`,
        supports,
        against:
          reference.length && !mismatch
            ? ['The measured samples are not low where the electrical readings are high.']
            : [],
        cannotConclude: [
          'How much salt there is, or which salts: that needs a laboratory test.',
          'That salts are the only reason for the readings.',
        ],
        next: [
          'Take samples for a laboratory salt analysis and a moisture content, and compare readings on dry and humid days.',
        ],
      });
    }
  }

  // Residual or construction moisture
  {
    if (obs.recentLeak || obs.recentWork) {
      const supports: string[] = [];
      const against: string[] = [];
      if (obs.recentLeak) supports.push('A leak was repaired recently.');
      if (obs.recentWork) supports.push('There was recent building work, plastering or screeding.');
      if (trend?.trend === 'falling') supports.push('The readings at the same places have fallen across visits.');
      if (trend && trend.trend !== 'falling')
        against.push(
          `The readings at the same places have not fallen across visits (${trend.trend}), so a source may still be active.`,
        );
      out.push({
        id: `residual:${wall.id}`,
        title: `Residual or construction moisture: ${wall.name}`,
        status: trend?.trend === 'falling' ? 'supporting' : trend ? 'further' : 'possible',
        summary: trend
          ? `${where}: readings at the same places have ${trend.trend === 'falling' ? 'fallen' : trend.trend === 'steady' ? 'stayed about the same' : 'risen'} across visits, after ${obs.recentLeak ? 'a repaired leak' : 'recent work'}.`
          : `${where}: there was ${obs.recentLeak ? 'a repaired leak' : 'recent work'}, and there is only one visit to show whether the wall is drying.`,
        supports,
        against,
        cannotConclude: [
          'How long drying will take, or whether it will finish: drying depends on the material, the thickness and the conditions.',
          'That nothing else is adding moisture.',
        ],
        next: [
          'Repeat the same readings at the same places over weeks, in similar conditions, and keep the instrument and mode the same.',
        ],
      });
    }
  }

  // Below ground
  if (obs.belowGround) {
    out.push({
      id: `belowGround:${wall.id}`,
      title: `Moisture from the ground at depth: ${wall.name}`,
      status: 'possible',
      summary: `${where}: the wall is below outside ground level, where ground water can reach it from the side as well as from below.`,
      supports: ['The wall is below outside ground level.'],
      against: [],
      cannotConclude: [
        'Whether the wall is tanked or drained, or how much water reaches it.',
        'Whether a reading comes from the ground or from another source.',
      ],
      next: [
        'Find out how the wall is protected (tanking, drained cavity, external drainage) and check the outside drainage and ground levels.',
      ],
    });
  }

  // Interstitial condensation: needs construction and a calculation this tool does not make
  if (obs.impermeableFinish) {
    out.push({
      id: `interstitial:${wall.id}`,
      title: `Interstitial condensation: ${wall.name}`,
      status: 'insufficient',
      summary: `${where}: an impermeable finish is present, but interstitial condensation depends on the layers of the wall, which have not been entered, and on a calculation this tool does not make.`,
      supports: ['An impermeable finish is present.'],
      against: [],
      cannotConclude: [
        'Whether condensation forms inside the wall: it needs the layers, their vapour resistances and conditions over a year.',
      ],
      next: [
        'Record the make-up of the wall and work through the interstitial condensation calculation in BS EN ISO 13788 (or the dynamic method in BS EN 15026 where it is needed).',
      ],
    });
  }
  return out;
}

/** Plain notes on the readings themselves, one per series, so each is read on its own scale. */
export function readingNotes(inv: Investigation): string[] {
  const readings = usableReadings(inv.meter);
  const keys = new Set(readings.map(seriesKey));
  return [...keys].map((k) => {
    const r = readings.find((x) => seriesKey(x) === k)!;
    const sc = scaleProfile(r.scale);
    return `${methodProfile(r.method).label} on ${sc.label.toLowerCase()} (${sc.unit}): ${sc.notThis} ${materialProfile(r.material).cautions[0] ?? ''}`.trim();
  });
}
