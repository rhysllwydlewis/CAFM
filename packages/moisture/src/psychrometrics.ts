/**
 * Moist-air properties, from first principles.
 *
 * The method is the one in the ASHRAE Handbook of Fundamentals (chapter 1, "Psychrometrics"): the Hyland and Wexler
 * saturation pressure equations, the ideal-gas mixture relations, and the adiabatic saturation relation for the
 * wet bulb. The same equations sit behind PsychroLib. Every function here is deterministic: the same inputs always
 * give the same outputs, and nothing is looked up, estimated by a model or fitted to a curve beyond those equations.
 *
 * Simplifications, all stated on the page too:
 * - Moist air is treated as an ideal mixture of ideal gases. The enhancement factor (about 0.4 % on vapour pressure at
 *   room conditions) is left out.
 * - Relative humidity is always taken against saturation over liquid water, as hygrometers read it, including below
 *   0 °C (supercooled water). The frost point is given separately, against ice.
 * - Units are °C, Pa, kg/kg of dry air, g/m³ and kJ/kg of dry air.
 */

/** Standard atmospheric pressure at sea level, in pascals. Used when the user gives no pressure. */
export const STANDARD_PRESSURE_PA = 101325;

/** Ratio of the molar masses of water and dry air. */
const MOLAR_MASS_RATIO = 0.621945;
/** Specific gas constant of dry air, J/(kg·K). */
const R_DRY_AIR = 287.042;
/** Specific gas constant of water vapour, J/(kg·K). */
const R_VAPOUR = 461.524;

/** The temperatures the equations are good for. Outside this range inputs are refused rather than extrapolated. */
export const TEMPERATURE_LIMITS = { min: -40, max: 60 } as const;

/** Saturation vapour pressure over liquid water, in pascals (ASHRAE Fundamentals 2017, ch. 1, eq. 6). */
export function saturationPressureWater(tC: number): number {
  const T = tC + 273.15;
  return Math.exp(
    -5.8002206e3 / T +
      1.3914993 +
      -4.8640239e-2 * T +
      4.1764768e-5 * T ** 2 +
      -1.4452093e-8 * T ** 3 +
      6.5459673 * Math.log(T),
  );
}

/** Saturation vapour pressure over ice, in pascals (ASHRAE Fundamentals 2017, ch. 1, eq. 5). Meaningful below 0 °C. */
export function saturationPressureIce(tC: number): number {
  const T = tC + 273.15;
  return Math.exp(
    -5.6745359e3 / T +
      6.3925247 +
      -9.677843e-3 * T +
      6.2215701e-7 * T ** 2 +
      2.0747825e-9 * T ** 3 +
      -9.484024e-13 * T ** 4 +
      4.1635019 * Math.log(T),
  );
}

/** The temperature at which liquid water has the given saturation pressure: the dew point of air at that vapour pressure. */
export function dewPointFromVapourPressure(pw: number): number {
  if (!(pw > 0)) return Number.NaN;
  let lo = -100;
  let hi = 150;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (saturationPressureWater(mid) < pw) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The temperature at which ice has the given saturation pressure: the frost point. */
export function frostPointFromVapourPressure(pw: number): number {
  if (!(pw > 0)) return Number.NaN;
  let lo = -100;
  let hi = 0.01;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (saturationPressureIce(mid) < pw) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export const humidityRatioFromVapourPressure = (pw: number, pressure: number): number =>
  (MOLAR_MASS_RATIO * pw) / (pressure - pw);

export const vapourPressureFromHumidityRatio = (w: number, pressure: number): number =>
  (pressure * w) / (MOLAR_MASS_RATIO + w);

/** Humidity ratio of air at the wet-bulb temperature `tw` and dry-bulb `t` (ASHRAE eqs. 33 and 35). */
function humidityRatioFromWetBulb(t: number, tw: number, pressure: number): number {
  const pwsStar = tw >= 0 ? saturationPressureWater(tw) : saturationPressureIce(tw);
  const wsStar = humidityRatioFromVapourPressure(pwsStar, pressure);
  return tw >= 0
    ? ((2501 - 2.326 * tw) * wsStar - 1.006 * (t - tw)) / (2501 + 1.86 * t - 4.186 * tw)
    : ((2830 - 0.24 * tw) * wsStar - 1.006 * (t - tw)) / (2830 + 1.86 * t - 2.1 * tw);
}

/** The wet-bulb temperature of air with the given dry bulb and humidity ratio, found by bisection. */
export function wetBulbFromHumidityRatio(t: number, w: number, pressure: number): number {
  const pw = vapourPressureFromHumidityRatio(w, pressure);
  let lo = dewPointFromVapourPressure(pw) - 1;
  let hi = t + 1e-9;
  // The wet bulb lies between the dew point and the dry bulb. A tolerance of 1e-9 keeps saturated air exact.
  lo = Math.min(lo, t);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (humidityRatioFromWetBulb(t, mid, pressure) < w) lo = mid;
    else hi = mid;
  }
  return Math.min(t, (lo + hi) / 2);
}

/** Which humidity measurement the user has, alongside the dry-bulb temperature. */
export type HumiditySpec =
  | { kind: 'relativeHumidity'; value: number } // %
  | { kind: 'dewPoint'; value: number } // °C
  | { kind: 'wetBulb'; value: number } // °C
  | { kind: 'vapourPressure'; value: number } // Pa
  | { kind: 'humidityRatio'; value: number } // kg water per kg dry air
  | { kind: 'specificHumidity'; value: number } // kg water per kg moist air
  | { kind: 'absoluteHumidity'; value: number }; // g/m³

/** Everything that can be known about a body of air once its temperature and one humidity measurement are known. */
export interface AirProperties {
  /** Dry-bulb temperature, °C. */
  dryBulb: number;
  /** Relative humidity against liquid water, %. */
  relativeHumidity: number;
  /** Dew point, °C. */
  dewPoint: number;
  /** Frost point, °C. Only given when it is below 0 °C. */
  frostPoint: number | null;
  /** Wet-bulb temperature (thermodynamic), °C. */
  wetBulb: number;
  /** Actual water vapour pressure, Pa. */
  vapourPressure: number;
  /** Saturation vapour pressure at the dry bulb, Pa. */
  saturationPressure: number;
  /** Vapour pressure deficit: how far the air is from saturation, Pa. */
  vapourPressureDeficit: number;
  /** Humidity ratio, kg water per kg dry air. */
  humidityRatio: number;
  /** Specific humidity, kg water per kg moist air. */
  specificHumidity: number;
  /** Absolute humidity (vapour density), g of water per m³ of air. */
  absoluteHumidity: number;
  /** Absolute humidity at saturation, g/m³. The most the air could carry at this temperature. */
  saturationAbsoluteHumidity: number;
  /** Moist-air enthalpy, kJ per kg of dry air. */
  enthalpy: number;
  /** Specific volume, m³ per kg of dry air. */
  specificVolume: number;
  /** Density of the moist air, kg/m³. */
  density: number;
  /** Atmospheric pressure used, Pa. */
  pressure: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Total checks on a temperature. */
function checkTemperature(label: string, t: number): string | null {
  if (!Number.isFinite(t)) return `${label} must be a number.`;
  if (t < TEMPERATURE_LIMITS.min || t > TEMPERATURE_LIMITS.max)
    return `${label} must be between ${TEMPERATURE_LIMITS.min} °C and ${TEMPERATURE_LIMITS.max} °C.`;
  return null;
}

/** The properties of air from its dry-bulb temperature and one humidity measurement. */
export function airState(
  dryBulb: number,
  humidity: HumiditySpec,
  pressure: number = STANDARD_PRESSURE_PA,
): Result<AirProperties> {
  const tempError = checkTemperature('Air temperature', dryBulb);
  if (tempError) return fail(tempError);
  if (!Number.isFinite(pressure) || pressure < 50000 || pressure > 110000)
    return fail('Atmospheric pressure must be between 500 and 1,100 hPa.');
  if (!Number.isFinite(humidity.value)) return fail('The humidity reading must be a number.');

  const pws = saturationPressureWater(dryBulb);
  let pw: number;
  switch (humidity.kind) {
    case 'relativeHumidity':
      if (humidity.value < 0 || humidity.value > 100) return fail('Relative humidity must be between 0 and 100 %.');
      pw = (humidity.value / 100) * pws;
      break;
    case 'dewPoint': {
      const e = checkTemperature('Dew point', humidity.value);
      if (e) return fail(e);
      if (humidity.value > dryBulb + 1e-9) return fail('The dew point cannot be higher than the air temperature.');
      pw = saturationPressureWater(humidity.value);
      break;
    }
    case 'wetBulb': {
      const e = checkTemperature('Wet-bulb temperature', humidity.value);
      if (e) return fail(e);
      if (humidity.value > dryBulb + 1e-9)
        return fail('The wet-bulb temperature cannot be higher than the air temperature.');
      const w = humidityRatioFromWetBulb(dryBulb, humidity.value, pressure);
      if (!(w >= 0)) return fail('That wet-bulb and dry-bulb pair is drier than any real air.');
      pw = vapourPressureFromHumidityRatio(w, pressure);
      break;
    }
    case 'vapourPressure':
      if (humidity.value < 0) return fail('Vapour pressure cannot be negative.');
      pw = humidity.value;
      break;
    case 'humidityRatio':
      if (humidity.value < 0) return fail('Humidity ratio cannot be negative.');
      pw = vapourPressureFromHumidityRatio(humidity.value, pressure);
      break;
    case 'specificHumidity':
      if (humidity.value < 0 || humidity.value >= 1) return fail('Specific humidity must be between 0 and 1 kg/kg.');
      pw = vapourPressureFromHumidityRatio(humidity.value / (1 - humidity.value), pressure);
      break;
    case 'absoluteHumidity':
      if (humidity.value < 0) return fail('Absolute humidity cannot be negative.');
      pw = (humidity.value / 1000) * R_VAPOUR * (dryBulb + 273.15);
      break;
  }
  if (pw > pws * (1 + 1e-9))
    return fail('That much water vapour cannot exist as vapour at this air temperature: it is more than saturation.');
  pw = Math.min(pw, pws);
  return { ok: true, value: describeAir(dryBulb, pw, pressure) };
}

/** Builds the full property set from a dry bulb and a vapour pressure that is already known to be possible. */
function describeAir(t: number, pw: number, pressure: number): AirProperties {
  const T = t + 273.15;
  const pws = saturationPressureWater(t);
  const w = humidityRatioFromVapourPressure(pw, pressure);
  const dewPoint = pw > 0 ? Math.min(t, dewPointFromVapourPressure(pw)) : Number.NEGATIVE_INFINITY;
  const frost = pw > 0 ? frostPointFromVapourPressure(pw) : Number.NaN;
  const specificVolume = (R_DRY_AIR * T * (1 + 1.607858 * w)) / pressure;
  return {
    dryBulb: t,
    relativeHumidity: (pw / pws) * 100,
    dewPoint: Number.isFinite(dewPoint) ? dewPoint : TEMPERATURE_LIMITS.min,
    frostPoint: Number.isFinite(frost) && dewPoint < 0 ? frost : null,
    wetBulb: pw > 0 ? wetBulbFromHumidityRatio(t, w, pressure) : t,
    vapourPressure: pw,
    saturationPressure: pws,
    vapourPressureDeficit: pws - pw,
    humidityRatio: w,
    specificHumidity: w / (1 + w),
    absoluteHumidity: (pw / (R_VAPOUR * T)) * 1000,
    saturationAbsoluteHumidity: (pws / (R_VAPOUR * T)) * 1000,
    enthalpy: 1.006 * t + w * (2501 + 1.86 * t),
    specificVolume,
    density: (1 + w) / specificVolume,
    pressure,
  };
}

/** Rebuilds the air state at a different temperature with the same water content: warming or cooling without adding or removing moisture. */
export function atTemperature(air: AirProperties, t: number): Result<AirProperties> {
  const e = checkTemperature('Air temperature', t);
  if (e) return fail(e);
  const pws = saturationPressureWater(t);
  // At constant humidity ratio and pressure the vapour pressure is unchanged. Cooling past the dew point leaves the
  // air saturated at the lower temperature (the extra water would have condensed out), so cap at saturation.
  const pw = Math.min(air.vapourPressure, pws);
  return { ok: true, value: describeAir(t, pw, air.pressure) };
}

/** The air after adding (positive) or removing (negative) water at constant temperature, by a change in humidity ratio. */
export function withHumidityRatioChange(air: AirProperties, deltaW: number): Result<AirProperties> {
  const w = Math.max(0, air.humidityRatio + deltaW);
  const pw = vapourPressureFromHumidityRatio(w, air.pressure);
  if (pw > air.saturationPressure) return fail('That would take the air past saturation.');
  return { ok: true, value: describeAir(air.dryBulb, pw, air.pressure) };
}

/** Mixes two air streams by mass of dry air. `fraction` is the share of `b` in the mix, from 0 to 1. Used for ventilation. */
export function mixAir(a: AirProperties, b: AirProperties, fraction: number): Result<AirProperties> {
  const f = Math.min(1, Math.max(0, fraction));
  const w = (1 - f) * a.humidityRatio + f * b.humidityRatio;
  const h = (1 - f) * a.enthalpy + f * b.enthalpy;
  const t = (h - 2501 * w) / (1.006 + 1.86 * w);
  const pressure = a.pressure;
  const pw = vapourPressureFromHumidityRatio(w, pressure);
  const pws = saturationPressureWater(t);
  // Mixing two unsaturated streams can leave a mixture past saturation (fog). Report the saturated state.
  return { ok: true, value: describeAir(t, Math.min(pw, pws), pressure) };
}

/** Temperature at which the saturation pressure over liquid water equals `p`. Alias for readability in surface checks. */
export const temperatureAtSaturationPressure = dewPointFromVapourPressure;
