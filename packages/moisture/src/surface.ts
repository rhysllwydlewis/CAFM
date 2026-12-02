/**
 * What the air at a surface does to that surface: surface relative humidity, the margin to the dew point, and the
 * surface temperature factor. These are calculations from readings, not a model of heat flow or moisture movement.
 */
import {
  type AirProperties,
  type Result,
  dewPointFromVapourPressure,
  saturationPressureWater,
  TEMPERATURE_LIMITS,
} from './psychrometrics';

/**
 * A screening value for mould risk. Surface relative humidity of 80 % or more, sustained, is the figure commonly used
 * for screening (BS EN ISO 13788 uses it to set the critical surface temperature factor). It is not a universal
 * biological threshold and it does not show that mould is growing: that depends on time, temperature, the surface
 * and its nutrients. The user can change it.
 */
export const DEFAULT_SURFACE_RH_THRESHOLD = 80;

export interface SurfaceAnalysis {
  surfaceTemperature: number;
  /** Relative humidity of the room air once cooled to the surface temperature at constant vapour pressure, %. Can exceed 100. */
  surfaceRelativeHumidity: number;
  /** Surface temperature minus dew point, K. Negative means the surface is below the dew point. */
  marginToDewPoint: number;
  /** True when the surface is at or below the dew point, so condensation is possible on it. */
  belowDewPoint: boolean;
  /** True when the surface relative humidity reaches the screening threshold. */
  atOrAboveThreshold: boolean;
  threshold: number;
  /** The lowest surface temperature that stays clear of condensation in this air, °C. This is the dew point. */
  minimumTemperatureToAvoidCondensation: number;
  /** The lowest surface temperature that keeps surface relative humidity under the threshold in this air, °C. */
  minimumTemperatureForThreshold: number;
  /** The highest room relative humidity that avoids condensation on this surface at the room temperature, %. */
  maximumRoomRHToAvoidCondensation: number;
  /** The highest room relative humidity that keeps this surface under the threshold at the room temperature, %. */
  maximumRoomRHForThreshold: number;
}

/**
 * Surface conditions for room air against a surface at a measured temperature.
 *
 * Assumes the air at the surface has the same water vapour pressure as the room air. That is the standard way to
 * screen surfaces (BS EN ISO 13788), and it is why this is a screening value: real air next to a cold surface is cooler
 * and may hold a different amount of water.
 */
export function analyseSurface(
  air: AirProperties,
  surfaceTemperature: number,
  threshold: number = DEFAULT_SURFACE_RH_THRESHOLD,
): Result<SurfaceAnalysis> {
  if (
    !Number.isFinite(surfaceTemperature) ||
    surfaceTemperature < TEMPERATURE_LIMITS.min ||
    surfaceTemperature > TEMPERATURE_LIMITS.max
  )
    return {
      ok: false,
      error: `Surface temperature must be between ${TEMPERATURE_LIMITS.min} °C and ${TEMPERATURE_LIMITS.max} °C.`,
    };
  if (!(threshold > 0 && threshold <= 100))
    return { ok: false, error: 'The surface humidity threshold must be above 0 and at most 100 %.' };
  const pwsSurface = saturationPressureWater(surfaceTemperature);
  const pwsRoom = air.saturationPressure;
  const surfaceRH = (air.vapourPressure / pwsSurface) * 100;
  return {
    ok: true,
    value: {
      surfaceTemperature,
      surfaceRelativeHumidity: surfaceRH,
      marginToDewPoint: surfaceTemperature - air.dewPoint,
      belowDewPoint: surfaceTemperature <= air.dewPoint,
      atOrAboveThreshold: surfaceRH >= threshold,
      threshold,
      minimumTemperatureToAvoidCondensation: air.dewPoint,
      minimumTemperatureForThreshold: dewPointFromVapourPressure(air.vapourPressure / (threshold / 100)),
      maximumRoomRHToAvoidCondensation: Math.min(100, (pwsSurface / pwsRoom) * 100),
      maximumRoomRHForThreshold: Math.min(100, (((threshold / 100) * pwsSurface) / pwsRoom) * 100),
    },
  };
}

/**
 * The smallest gap between inside and outside air temperature for which a surface temperature factor means anything.
 * With a small gap, a fraction of a degree of reading error swings the factor wildly.
 */
export const MINIMUM_TEMPERATURE_DIFFERENCE_FOR_FRSI = 5;

export interface TemperatureFactor {
  /** (surface − outside) / (inside − outside). Close to 1 is a warm surface; close to 0 is as cold as outside. */
  value: number;
  /** False when inside and outside are too close for the factor to be reliable. */
  reliable: boolean;
  /** The factor a surface would need to stay under the threshold in these conditions, from the room air and the outside temperature. */
  critical: number | null;
}

/**
 * The surface temperature factor, fRsi. It is a property of the construction at that point and it only holds when the
 * readings were taken in steady conditions with a real temperature difference across the wall. A snapshot on a mild
 * day can show a different factor from the same wall on a cold one. It is not proof of a thermal bridge on its own.
 */
export function temperatureFactor(
  surfaceTemperature: number,
  insideTemperature: number,
  outsideTemperature: number,
  critical: { air: AirProperties; threshold?: number } | null = null,
): Result<TemperatureFactor> {
  const delta = insideTemperature - outsideTemperature;
  if (![surfaceTemperature, insideTemperature, outsideTemperature].every(Number.isFinite))
    return { ok: false, error: 'The temperature factor needs three temperatures.' };
  if (delta < 0)
    return { ok: false, error: 'The temperature factor applies when the inside is warmer than the outside.' };
  if (Math.abs(delta) < 0.5)
    return { ok: false, error: 'Inside and outside temperatures are the same, so there is no temperature factor.' };
  let criticalFactor: number | null = null;
  if (critical && delta > 0) {
    const threshold = critical.threshold ?? DEFAULT_SURFACE_RH_THRESHOLD;
    const minimum = dewPointFromVapourPressure(critical.air.vapourPressure / (threshold / 100));
    criticalFactor = (minimum - outsideTemperature) / delta;
  }
  return {
    ok: true,
    value: {
      value: (surfaceTemperature - outsideTemperature) / delta,
      reliable: Math.abs(delta) >= MINIMUM_TEMPERATURE_DIFFERENCE_FOR_FRSI,
      critical: criticalFactor,
    },
  };
}

/**
 * Internal moisture excess: how much more water vapour the inside air holds than the outside air, in g/m³. Positive
 * means the activities inside are adding water faster than ventilation removes it, at the time of the readings.
 */
export function moistureExcess(inside: AirProperties, outside: AirProperties): number {
  return inside.absoluteHumidity - outside.absoluteHumidity;
}

export type VentilationEffect = 'dries' | 'adds' | 'negligible';

/**
 * Whether swapping the room air for the outside air would take water out of the room or bring it in, judged on the
 * water the air holds (humidity ratio), not on the relative humidity percentage. Cold, damp-feeling outside air is
 * often much drier in absolute terms than warm room air.
 */
export function ventilationEffect(
  inside: AirProperties,
  outside: AirProperties,
  tolerance = 0.0002,
): VentilationEffect {
  const delta = outside.humidityRatio - inside.humidityRatio;
  if (Math.abs(delta) <= tolerance) return 'negligible';
  return delta < 0 ? 'dries' : 'adds';
}
