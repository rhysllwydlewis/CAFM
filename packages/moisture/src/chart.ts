/**
 * Geometry for the psychrometric chart. Every curve is computed from the same equations as the rest of the package,
 * so what is drawn and what is reported cannot disagree.
 */
import {
  STANDARD_PRESSURE_PA,
  humidityRatioFromVapourPressure,
  humidityRatioFromWetBulb,
  saturationPressureWater,
} from './psychrometrics';

export interface ChartPoint {
  /** Dry-bulb temperature, °C. */
  t: number;
  /** Humidity ratio, g of water per kg of dry air. */
  w: number;
}

const STEP = 0.5;

/** A line of constant relative humidity from `tMin` to `tMax`. 100 is the saturation curve. */
export function relativeHumidityCurve(
  rh: number,
  tMin: number,
  tMax: number,
  pressure = STANDARD_PRESSURE_PA,
): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (let t = tMin; t <= tMax + 1e-9; t += STEP) {
    const pw = (rh / 100) * saturationPressureWater(t);
    points.push({ t, w: humidityRatioFromVapourPressure(pw, pressure) * 1000 });
  }
  return points;
}

/**
 * A line of constant wet-bulb temperature: from the saturation curve at that temperature to where the humidity ratio
 * reaches zero or the chart's right edge. The humidity ratio at each dry bulb comes straight from the wet-bulb relation.
 */
export function wetBulbLine(tw: number, tMax: number, pressure = STANDARD_PRESSURE_PA): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (let t = tw; t <= tMax + 1e-9; t += STEP) {
    const w = humidityRatioFromWetBulb(t, tw, pressure);
    if (!(w > 1e-9)) {
      if (t > tw) break;
    }
    points.push({ t, w: Math.max(0, w) * 1000 });
  }
  return points;
}

/** A line of constant enthalpy, in kJ per kg of dry air, clipped to the chart's temperature range and to W ≥ 0 and under saturation. */
export function enthalpyLine(h: number, tMin: number, tMax: number, pressure = STANDARD_PRESSURE_PA): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (let t = tMin; t <= tMax + 1e-9; t += STEP) {
    const w = (h - 1.006 * t) / (2501 + 1.86 * t);
    const ws = humidityRatioFromVapourPressure(saturationPressureWater(t), pressure);
    if (w < 0 || w > ws) continue;
    points.push({ t, w: w * 1000 });
  }
  return points;
}
