import { describe, expect, it } from 'vitest';
import { airState } from '../src';

/**
 * Values from PsychroLib 1.1.1 (SI units, 101,325 Pa), an independent implementation of the same ASHRAE equations,
 * taken once and fixed here. Over a wider grid (0 to 45 °C, 10 to 100 % RH) the engine agreed with PsychroLib to
 * within 0.001 K for wet bulb, 0.01 % for humidity ratio and vapour pressure, and 0.001 kJ/kg for enthalpy. Dew point
 * differs below 0 °C only because PsychroLib takes saturation over ice there; our frost point matches its value.
 * Columns: dry bulb °C, RH %, dew point °C, wet bulb °C, humidity ratio g/kg, enthalpy kJ/kg, specific volume m³/kg, density kg/m³.
 */
const FROM_PSYCHROLIB: Array<[number, number, number, number, number, number, number, number]> = [
  [5, 90, 3.4985, 4.3017, 4.85753, 17.2239, 0.79412, 1.26537],
  [15, 70, 9.5794, 11.9214, 7.41514, 33.8421, 0.82603, 1.21959],
  [17.5, 68, 11.5351, 13.9449, 8.46247, 39.0451, 0.83458, 1.20835],
  [20, 50, 9.2724, 13.7834, 7.26174, 38.5517, 0.84016, 1.1989],
  [20, 75, 15.4375, 17.0669, 10.95657, 47.93, 0.84509, 1.19627],
  [25, 60, 16.7011, 19.4711, 11.89505, 55.4526, 0.86078, 1.17556],
  [30, 85, 27.1986, 27.8494, 22.97147, 88.9135, 0.89051, 1.14875],
  [35, 30, 14.8436, 21.5235, 10.53888, 62.2538, 0.88775, 1.13832],
];

describe('against PsychroLib', () => {
  it.each(FROM_PSYCHROLIB)('%f °C and %f %% RH', (t, rh, dew, wet, w, h, v, rho) => {
    const r = airState(t, { kind: 'relativeHumidity', value: rh });
    if (!r.ok) throw new Error(r.error);
    const a = r.value;
    expect(a.dewPoint).toBeCloseTo(dew, 2);
    expect(Math.abs(a.wetBulb - wet)).toBeLessThan(0.005);
    expect(Math.abs((a.humidityRatio * 1000) / w - 1)).toBeLessThan(2e-4);
    expect(Math.abs(a.enthalpy - h)).toBeLessThan(0.005);
    expect(Math.abs(a.specificVolume / v - 1)).toBeLessThan(2e-4);
    expect(Math.abs(a.density / rho - 1)).toBeLessThan(2e-4);
  });

  // Below freezing PsychroLib's dew point is the frost point (saturation over ice).
  it.each([
    [-5, 0.002, -7.4653],
    [-10, 0.0013, -12.3088],
    [-15, 0.0009, -16.3083],
  ])('frost point at %f °C and humidity ratio %f is %f °C', (t, w, frost) => {
    const r = airState(t, { kind: 'humidityRatio', value: w });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.frostPoint).toBeCloseTo(frost, 3);
  });
});
