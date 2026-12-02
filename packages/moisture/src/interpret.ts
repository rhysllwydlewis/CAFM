/**
 * Evidence-based reading of the entered measurements. It reports what the readings show, what supports each possible
 * explanation, what weighs against it, what cannot be concluded, and what to measure next. It never gives a
 * percentage of certainty, never forces a conclusion, and never blames how the building is used.
 */
import type { Derived } from './derive';
import { fixed, temp } from './format';
import { interpretMeter } from './meter-evidence';
import { TEMPERATURE_LIMITS } from './psychrometrics';
import type { Investigation } from './investigation';

export type EvidenceStatus =
  | 'demonstrated' // Condition demonstrated by measurements
  | 'supporting' // Supporting evidence present
  | 'possible' // Possible mechanism
  | 'further' // Further investigation required
  | 'notDemonstrated' // Measured, and the measurements do not show it
  | 'insufficient'; // Insufficient evidence

export const STATUS_LABELS: Record<EvidenceStatus, string> = {
  demonstrated: 'Condition demonstrated by measurements',
  supporting: 'Supporting evidence present',
  possible: 'Possible mechanism',
  further: 'Further investigation required',
  notDemonstrated: 'Not demonstrated by these measurements',
  insufficient: 'Insufficient evidence',
};

export interface Assessment {
  id: string;
  title: string;
  status: EvidenceStatus;
  summary: string;
  supports: string[];
  against: string[];
  cannotConclude: string[];
  next: string[];
}

/** Two surface readings can differ by about this much through instrument tolerance alone, so a smaller difference is not evidence. */
const READING_TOLERANCE_K = 1;

export function interpret(inv: Investigation, d: Derived): Assessment[] {
  const out: Assessment[] = [];
  const measured = d.surfaces.filter((s) => s.analysis.status === 'ok');

  // Surface condensation
  if (d.inside.status !== 'ok' || measured.length === 0) {
    const needs = [
      ...(d.inside.status === 'ok' ? [] : ['inside air temperature and humidity']),
      ...(measured.length === 0 ? ['at least one surface temperature'] : []),
    ];
    out.push({
      id: 'surfaceCondensation',
      title: 'Surface condensation',
      status: 'insufficient',
      summary: 'Condensation conditions need the room air and a surface temperature to be compared.',
      supports: [],
      against: [],
      cannotConclude: ['Whether any surface is cold enough for condensation.'],
      next: needs.map((n) => `Enter ${n}.`),
    });
  } else {
    const air = d.inside.value;
    const below = measured.filter((s) => s.analysis.status === 'ok' && s.analysis.value.belowDewPoint);
    const above = measured.filter((s) => s.analysis.status === 'ok' && !s.analysis.value.belowDewPoint);
    out.push({
      id: 'surfaceCondensation',
      title: 'Surface condensation',
      status: below.length ? 'demonstrated' : 'notDemonstrated',
      summary: below.length
        ? `At the time of the readings ${below.map((s) => s.surface.label).join(', ')} ${below.length === 1 ? 'was' : 'were'} at or below the room air's dew point of ${temp(air.dewPoint)}, so condensation is possible on ${below.length === 1 ? 'it' : 'them'}.`
        : `None of the ${measured.length} measured surface${measured.length === 1 ? '' : 's'} is at or below the room air's dew point of ${temp(air.dewPoint)} at the time of the readings.`,
      supports: below.map((s) => {
        const a = s.analysis.status === 'ok' ? s.analysis.value : null;
        return a
          ? `${s.surface.label} at ${temp(a.surfaceTemperature)} is ${fixed(Math.abs(a.marginToDewPoint), 1)} K below the dew point.`
          : '';
      }),
      against: above.map((s) => {
        const a = s.analysis.status === 'ok' ? s.analysis.value : null;
        return a
          ? `${s.surface.label} at ${temp(a.surfaceTemperature)} is ${fixed(a.marginToDewPoint, 1)} K above the dew point.`
          : '';
      }),
      cannotConclude: [
        'That condensation has formed, or forms regularly: a single set of readings is a snapshot.',
        'The surface temperature or humidity at places that were not measured.',
        ...(d.pressure.assumed
          ? ['The effect of the actual atmospheric pressure, which was assumed to be standard (a small effect).']
          : []),
      ],
      next: [
        'Log inside temperature and humidity for several days, including cold mornings, to see how often the dew point is reached.',
        ...(measured.length < 3
          ? ['Measure more surfaces, including corners, reveals and the middle of the wall.']
          : []),
      ],
    });
  }

  // Elevated surface humidity (screening)
  if (d.inside.status === 'ok' && measured.length > 0) {
    const elevated = measured.filter((s) => s.analysis.status === 'ok' && s.analysis.value.atOrAboveThreshold);
    out.push({
      id: 'elevatedSurfaceHumidity',
      title: `Elevated surface humidity (screening at ${fixed(inv.threshold, 0)} %)`,
      status: elevated.length ? 'demonstrated' : 'notDemonstrated',
      summary: elevated.length
        ? `${elevated.map((s) => s.surface.label).join(', ')} ${elevated.length === 1 ? 'reaches' : 'reach'} a calculated surface humidity of ${fixed(inv.threshold, 0)} % or more at the time of the readings.`
        : `No measured surface reaches a calculated surface humidity of ${fixed(inv.threshold, 0)} %.`,
      supports: elevated.map((s) =>
        s.analysis.status === 'ok'
          ? `${s.surface.label}: ${fixed(s.analysis.value.surfaceRelativeHumidity, 0)} % at ${temp(s.analysis.value.surfaceTemperature)}.`
          : '',
      ),
      against: measured
        .filter((s) => s.analysis.status === 'ok' && !s.analysis.value.atOrAboveThreshold)
        .map((s) =>
          s.analysis.status === 'ok'
            ? `${s.surface.label}: ${fixed(s.analysis.value.surfaceRelativeHumidity, 0)} %.`
            : '',
        ),
      cannotConclude: [
        `That mould is growing: ${fixed(inv.threshold, 0)} % is a screening level, not a biological threshold. Growth depends on how long the conditions last, the temperature and the surface.`,
        'Conditions over time from an instantaneous reading.',
      ],
      next: ['Inspect the surface for staining and growth, and log conditions over time before judging risk.'],
    });
  }

  // Thermal bridging
  // Only temperatures that are real readings count as evidence; one outside the supported range is reported as a problem
  // elsewhere and is not compared here. Temperatures alone are enough: humidity is not needed for this comparison.
  const usable = (t: number | null) =>
    t !== null && Number.isFinite(t) && t >= TEMPERATURE_LIMITS.min && t <= TEMPERATURE_LIMITS.max;
  const wall = d.surfaces.find((s) => s.surface.kind === 'externalWall' && usable(s.surface.temperature));
  const local = d.surfaces.filter(
    (s) => (s.surface.kind === 'externalCorner' || s.surface.kind === 'windowReveal') && usable(s.surface.temperature),
  );
  if (!wall || local.length === 0) {
    out.push({
      id: 'thermalBridging',
      title: 'Thermal bridging',
      status: 'insufficient',
      summary:
        'Comparing a corner, reveal or junction with the main wall needs both to have a measured surface temperature.',
      supports: [],
      against: [],
      cannotConclude: ['Whether any part of the construction is acting as a thermal bridge.'],
      next: [
        'Measure the main external wall and each corner or reveal in the same period, with a clear temperature difference between inside and outside.',
      ],
    });
  } else {
    // A difference smaller than the combined tolerance of two surface readings (typically about ±0.5 K each) is not a
    // finding, so it is not counted as colder.
    const colder = local.filter((s) => wall.surface.temperature! - s.surface.temperature! > READING_TOLERANCE_K);
    const warm =
      d.inside.status === 'ok' && d.outside.status === 'ok' ? d.inside.value.dryBulb - d.outside.value.dryBulb : null;
    const weak = warm !== null && warm < 5;
    out.push({
      id: 'thermalBridging',
      title: 'Thermal bridging',
      status: colder.length ? (weak ? 'further' : 'possible') : 'notDemonstrated',
      summary: colder.length
        ? `${colder.map((s) => `${s.surface.label} (${temp(s.surface.temperature!)})`).join(', ')} ${colder.length === 1 ? 'is' : 'are'} colder than the main external wall (${temp(wall.surface.temperature!)}) in the same air.`
        : `No measured corner or reveal is more than ${fixed(READING_TOLERANCE_K, 0)} K colder than the main external wall, which is within what two surface readings can differ by.`,
      supports: colder.map(
        (s) =>
          `${s.surface.label} is ${fixed(wall.surface.temperature! - s.surface.temperature!, 1)} K colder than the main wall.`,
      ),
      against: [
        ...(warm !== null && warm < 5
          ? [
              `The inside and outside temperatures are only ${fixed(warm, 1)} K apart, so differences between surfaces are small and unreliable.`,
            ]
          : []),
        ...(warm === null
          ? ['The outside temperature was not entered, so the comparison cannot be judged against it.']
          : []),
        ...(colder.length === 0 ? ['The measured local surfaces are not clearly colder than the main wall.'] : []),
      ],
      cannotConclude: [
        'That a thermal bridge exists: a cold spot can also come from air movement, furniture, a cold draught, or the thermal mass of the surface.',
        'Where the insulation is missing or what the construction is.',
        'The surface temperature factor with confidence, without steady conditions and a good temperature difference.',
      ],
      next: [
        'Repeat in colder, steadier conditions, or take a thermographic survey (in line with the instrument and survey standards you use).',
        'Check junction details, lintels and any insulation discontinuity on site or from drawings.',
      ],
    });
  }

  // Water in the room air compared with outside
  if (d.inside.status === 'ok' && d.outside.status === 'ok' && d.excess.status === 'ok') {
    const e = d.excess.value;
    out.push({
      id: 'moistureInAir',
      title: 'Water in the room air compared with outside',
      status: 'demonstrated',
      summary:
        e >= 0
          ? `The room air holds ${fixed(d.inside.value.absoluteHumidity, 1)} g/m³ and the outside air ${fixed(d.outside.value.absoluteHumidity, 1)} g/m³: an excess of ${fixed(e, 1)} g/m³ at the time of the readings.`
          : `The room air holds ${fixed(d.inside.value.absoluteHumidity, 1)} g/m³ and the outside air ${fixed(d.outside.value.absoluteHumidity, 1)} g/m³: less than outside, by ${fixed(-e, 1)} g/m³, at the time of the readings.`,
      supports: [],
      against: [],
      cannotConclude: [
        'The source of the moisture, or how it varies through the day.',
        'That the occupants’ activities are the cause: moisture can come from the building fabric, a leak, drying construction, ground moisture or inadequate ventilation as well.',
      ],
      next: [
        'Log inside and outside conditions over a few days.',
        'Look for other sources before attributing the moisture to any one cause.',
      ],
    });
  }

  out.push(...interpretMeter(inv));
  return out;
}
