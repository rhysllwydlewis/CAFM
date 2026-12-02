/**
 * From an investigation to everything that can be worked out from it. What cannot be worked out is reported as missing
 * (and what is needed), never filled in with a guess.
 */
import type { AirReading, Investigation, SurfaceReading } from './investigation';
import {
  STANDARD_PRESSURE_PA,
  TEMPERATURE_LIMITS,
  airState,
  type AirProperties,
  type HumiditySpec,
} from './psychrometrics';
import {
  analyseSurface,
  moistureExcess,
  temperatureFactor,
  ventilationEffect,
  type SurfaceAnalysis,
  type TemperatureFactor,
  type VentilationEffect,
} from './surface';

export type Slot<T> =
  { status: 'missing'; needs: string[] } | { status: 'invalid'; error: string } | { status: 'ok'; value: T };

export const missing = <T>(...needs: string[]): Slot<T> => ({ status: 'missing', needs });

/** Converts a humidity reading from the unit it was entered in to the unit the engine uses. */
export function humiditySpec(air: AirReading): HumiditySpec | null {
  if (air.humidity === null) return null;
  const v = air.humidity;
  switch (air.humidityKind) {
    case 'humidityRatio':
    case 'specificHumidity':
      return { kind: air.humidityKind, value: v / 1000 };
    default:
      return { kind: air.humidityKind, value: v } as HumiditySpec;
  }
}

export function airSlot(air: AirReading, pressure: number, label: string): Slot<AirProperties> {
  const needs: string[] = [];
  if (air.temperature === null) needs.push(`${label} air temperature`);
  if (air.humidity === null) needs.push(`${label} humidity`);
  if (needs.length) return { status: 'missing', needs };
  const spec = humiditySpec(air)!;
  const r = airState(air.temperature!, spec, pressure);
  return r.ok ? { status: 'ok', value: r.value } : { status: 'invalid', error: `${label}: ${r.error}` };
}

export interface SurfaceDerived {
  surface: SurfaceReading;
  analysis: Slot<SurfaceAnalysis>;
  /** Needs inside and outside air temperatures as well as the surface. */
  factor: Slot<TemperatureFactor>;
}

export interface Derived {
  pressure: { pascals: number; assumed: boolean };
  inside: Slot<AirProperties>;
  outside: Slot<AirProperties>;
  surfaces: SurfaceDerived[];
  excess: Slot<number>;
  ventilation: Slot<VentilationEffect>;
  /** Messages about readings that cannot be used, to show the user. */
  problems: string[];
  /** True once there is anything to show at all. */
  hasAnyResult: boolean;
}

export function derive(inv: Investigation): Derived {
  const assumed = inv.pressureHpa === null;
  const pascals = assumed ? STANDARD_PRESSURE_PA : inv.pressureHpa! * 100;
  const inside = airSlot(inv.inside, pascals, 'Inside');
  const outside = airSlot(inv.outside, pascals, 'Outside');
  const problems: string[] = [];
  if (inv.pressureHpa !== null && (inv.pressureHpa < 500 || inv.pressureHpa > 1100)) {
    problems.push(
      'Atmospheric pressure must be between 500 and 1,100 hPa. Standard pressure is not used while an invalid value is entered.',
    );
  }
  for (const slot of [inside, outside]) if (slot.status === 'invalid') problems.push(slot.error);

  const surfaces: SurfaceDerived[] = inv.surfaces.map((surface) => {
    let analysis: Slot<SurfaceAnalysis>;
    // A temperature outside what the calculations accept is reported whether or not the air is known.
    const badTemperature =
      surface.temperature !== null &&
      (!Number.isFinite(surface.temperature) ||
        surface.temperature < TEMPERATURE_LIMITS.min ||
        surface.temperature > TEMPERATURE_LIMITS.max);
    if (badTemperature)
      analysis = {
        status: 'invalid',
        error: `${surface.label}: surface temperature must be between ${TEMPERATURE_LIMITS.min} °C and ${TEMPERATURE_LIMITS.max} °C.`,
      };
    else if (surface.temperature === null) analysis = missing(`${surface.label} temperature`);
    else if (inside.status !== 'ok')
      analysis = inside.status === 'invalid' ? { status: 'invalid', error: inside.error } : missing(...inside.needs);
    else {
      const r = analyseSurface(inside.value, surface.temperature, inv.threshold);
      analysis = r.ok ? { status: 'ok', value: r.value } : { status: 'invalid', error: `${surface.label}: ${r.error}` };
    }
    if (analysis.status === 'invalid') problems.push(analysis.error);

    let factor: Slot<TemperatureFactor>;
    if (badTemperature) factor = { status: 'invalid', error: analysis.status === 'invalid' ? analysis.error : '' };
    else if (surface.temperature === null || inv.inside.temperature === null || inv.outside.temperature === null) {
      const needs: string[] = [];
      if (surface.temperature === null) needs.push(`${surface.label} temperature`);
      if (inv.inside.temperature === null) needs.push('inside air temperature');
      if (inv.outside.temperature === null) needs.push('outside air temperature');
      factor = missing(...needs);
    } else {
      const r = temperatureFactor(
        surface.temperature,
        inv.inside.temperature,
        inv.outside.temperature,
        inside.status === 'ok' ? { air: inside.value, threshold: inv.threshold } : null,
      );
      factor = r.ok ? { status: 'ok', value: r.value } : { status: 'invalid', error: r.error };
    }
    return { surface, analysis, factor };
  });

  const bothAir = inside.status === 'ok' && outside.status === 'ok';
  const airNeeds = [
    ...(inside.status === 'ok' ? [] : ['inside air readings']),
    ...(outside.status === 'ok' ? [] : ['outside air readings']),
  ];
  const excess: Slot<number> = bothAir
    ? { status: 'ok', value: moistureExcess(inside.value, outside.value) }
    : missing(...airNeeds);
  const ventilation: Slot<VentilationEffect> = bothAir
    ? { status: 'ok', value: ventilationEffect(inside.value, outside.value) }
    : missing(...airNeeds);

  return {
    pressure: { pascals, assumed },
    inside,
    outside,
    surfaces,
    excess,
    ventilation,
    problems: [...new Set(problems)],
    hasAnyResult: inside.status === 'ok' || outside.status === 'ok',
  };
}
