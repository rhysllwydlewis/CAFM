import { describe, expect, it } from 'vitest';
import {
  airState,
  atTemperature,
  dewPointFromVapourPressure,
  mixAir,
  saturationPressureIce,
  saturationPressureWater,
  withHumidityRatioChange,
  type AirProperties,
  type HumiditySpec,
} from '../src';

const air = (t: number, spec: HumiditySpec, p?: number): AirProperties => {
  const result = airState(t, spec, p);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const rh = (t: number, value: number) => air(t, { kind: 'relativeHumidity', value });

// Saturation pressures from published tables (Goff–Gratch / WMO, which Hyland–Wexler matches closely), in pascals.
describe('saturation vapour pressure against published values', () => {
  const water: Array<[number, number]> = [
    [-10, 286.4],
    [0, 611.2],
    [10, 1228.1],
    [15, 1705.6],
    [20, 2338.8],
    [25, 3169.9],
    [30, 4246.0],
    [40, 7381.0],
    [50, 12349],
  ];
  it.each(water)('over water at %i °C is about %f Pa', (t, expected) => {
    expect(saturationPressureWater(t)).toBeCloseTo(expected, -Math.floor(Math.log10(expected)) + 2);
    expect(Math.abs(saturationPressureWater(t) / expected - 1)).toBeLessThan(0.003);
  });
  it.each([
    [-10, 259.9],
    [-20, 103.2],
  ])('over ice at %i °C is about %f Pa', (t, expected) => {
    expect(Math.abs(saturationPressureIce(t) / expected - 1)).toBeLessThan(0.005);
  });
  it('is the same over water and ice at the freezing point', () => {
    expect(Math.abs(saturationPressureIce(0) / saturationPressureWater(0) - 1)).toBeLessThan(0.002);
  });
  it('is lower over ice than over water below freezing', () => {
    expect(saturationPressureIce(-10)).toBeLessThan(saturationPressureWater(-10));
  });
});

describe('dew point', () => {
  it('is about 15.4 °C for 20 °C and 75 % RH (the brief)', () => {
    expect(rh(20, 75).dewPoint).toBeCloseTo(15.4, 1);
  });
  it.each([
    [20, 50, 9.3],
    [25, 60, 16.7],
    [20, 100, 20],
    [5, 90, 3.5],
  ])('at %i °C and %i %% RH is about %f °C', (t, h, expected) => {
    expect(rh(t, h).dewPoint).toBeCloseTo(expected, 0);
  });
  it('equals the air temperature at saturation', () => {
    expect(rh(18, 100).dewPoint).toBeCloseTo(18, 6);
  });
  it('inverts the saturation pressure exactly', () => {
    for (const t of [-20, -5, 0, 7, 20, 35, 55]) {
      expect(dewPointFromVapourPressure(saturationPressureWater(t))).toBeCloseTo(t, 6);
    }
  });
  it('gives a frost point below 0 °C that is a little above the dew point, because ice holds less vapour than water', () => {
    const cold = rh(-5, 80);
    expect(cold.frostPoint).not.toBeNull();
    expect(cold.frostPoint!).toBeGreaterThan(cold.dewPoint);
    expect(cold.frostPoint!).toBeLessThan(cold.dewPoint + 1.5);
    expect(saturationPressureIce(cold.frostPoint!)).toBeCloseTo(cold.vapourPressure, 6);
    expect(rh(20, 50).frostPoint).toBeNull();
  });
});

describe('other properties against psychrometric chart values', () => {
  it('wet bulb of 20 °C and 50 % is about 13.8 °C', () => {
    expect(rh(20, 50).wetBulb).toBeCloseTo(13.8, 0);
  });
  it('wet bulb of 30 °C and 50 % is about 22 °C', () => {
    expect(Math.abs(rh(30, 50).wetBulb - 22)).toBeLessThan(0.3);
  });
  it('humidity ratio of 20 °C and 50 % is about 7.26 g/kg (ideal-gas basis)', () => {
    expect(rh(20, 50).humidityRatio * 1000).toBeCloseTo(7.26, 1);
  });
  it('enthalpy of 20 °C and 50 % is about 38.6 kJ/kg', () => {
    expect(rh(20, 50).enthalpy).toBeCloseTo(38.6, 0);
  });
  it('specific volume of 20 °C and 50 % is about 0.840 m³/kg', () => {
    expect(rh(20, 50).specificVolume).toBeCloseTo(0.84, 2);
  });
  it('density of moist air is below that of dry air at the same temperature and pressure', () => {
    expect(rh(20, 90).density).toBeLessThan(rh(20, 10).density);
  });
  it('saturated air at 20 °C holds about 17.3 g/m³', () => {
    expect(rh(20, 100).absoluteHumidity).toBeCloseTo(17.3, 1);
  });
  it('the brief example: external 5 °C 90 % holds about 6.1 g/m³ and internal 20 °C 65 % about 11.2 g/m³', () => {
    expect(rh(5, 90).absoluteHumidity).toBeCloseTo(6.1, 1);
    expect(rh(20, 65).absoluteHumidity).toBeCloseTo(11.2, 1);
  });
  it('vapour pressure deficit is saturation pressure minus actual', () => {
    const a = rh(20, 60);
    expect(a.vapourPressureDeficit).toBeCloseTo(a.saturationPressure - a.vapourPressure, 9);
  });
  it('specific humidity is humidity ratio over one plus humidity ratio', () => {
    const a = rh(22, 55);
    expect(a.specificHumidity).toBeCloseTo(a.humidityRatio / (1 + a.humidityRatio), 12);
  });
  it('uses standard atmospheric pressure unless told otherwise, and pressure changes the humidity ratio', () => {
    const standard = rh(20, 50);
    const high = air(20, { kind: 'relativeHumidity', value: 50 }, 90000);
    expect(standard.pressure).toBe(101325);
    expect(high.humidityRatio).toBeGreaterThan(standard.humidityRatio);
    expect(high.relativeHumidity).toBeCloseTo(50, 9);
  });
});

describe('every humidity input describes the same air', () => {
  const base = rh(21, 62);
  const specs: HumiditySpec[] = [
    { kind: 'dewPoint', value: base.dewPoint },
    { kind: 'wetBulb', value: base.wetBulb },
    { kind: 'vapourPressure', value: base.vapourPressure },
    { kind: 'humidityRatio', value: base.humidityRatio },
    { kind: 'specificHumidity', value: base.specificHumidity },
    { kind: 'absoluteHumidity', value: base.absoluteHumidity },
  ];
  it.each(specs.map((s) => [s.kind, s] as const))('from %s', (_kind, spec) => {
    const a = air(21, spec);
    expect(a.relativeHumidity).toBeCloseTo(62, 3);
    expect(a.dewPoint).toBeCloseTo(base.dewPoint, 3);
  });
});

describe('ordering of temperatures', () => {
  it('dew point ≤ wet bulb ≤ dry bulb across a grid of conditions', () => {
    for (let t = -10; t <= 40; t += 5) {
      for (let h = 5; h <= 100; h += 5) {
        const a = rh(t, h);
        expect(a.dewPoint).toBeLessThanOrEqual(a.wetBulb + 1e-6);
        expect(a.wetBulb).toBeLessThanOrEqual(a.dryBulb + 1e-6);
      }
    }
  });
  it('wet bulb equals dry bulb at saturation', () => {
    expect(rh(15, 100).wetBulb).toBeCloseTo(15, 4);
  });
});

describe('invalid and impossible inputs are refused, never silently fixed', () => {
  it('relative humidity over 100 %', () => {
    expect(airState(20, { kind: 'relativeHumidity', value: 120 }).ok).toBe(false);
  });
  it('negative relative humidity', () => {
    expect(airState(20, { kind: 'relativeHumidity', value: -1 }).ok).toBe(false);
  });
  it('a dew point above the air temperature', () => {
    const r = airState(20, { kind: 'dewPoint', value: 22 });
    expect(r.ok).toBe(false);
  });
  it('a wet bulb above the dry bulb', () => {
    expect(airState(20, { kind: 'wetBulb', value: 25 }).ok).toBe(false);
  });
  it('vapour pressure above saturation', () => {
    expect(airState(20, { kind: 'vapourPressure', value: 4000 }).ok).toBe(false);
  });
  it('absolute humidity above what the air can carry', () => {
    expect(airState(20, { kind: 'absoluteHumidity', value: 25 }).ok).toBe(false);
  });
  it('temperatures outside the supported range and non-numbers', () => {
    expect(airState(80, { kind: 'relativeHumidity', value: 50 }).ok).toBe(false);
    expect(airState(Number.NaN, { kind: 'relativeHumidity', value: 50 }).ok).toBe(false);
    expect(airState(20, { kind: 'relativeHumidity', value: Number.NaN }).ok).toBe(false);
  });
  it('zero humidity, which no real air has and which has no dew point', () => {
    expect(airState(20, { kind: 'relativeHumidity', value: 0 }).ok).toBe(false);
    expect(airState(20, { kind: 'vapourPressure', value: 0 }).ok).toBe(false);
  });
  it('a pressure no building is at', () => {
    expect(airState(20, { kind: 'relativeHumidity', value: 50 }, 20000).ok).toBe(false);
  });
});

describe('processes', () => {
  it('heating air without adding moisture keeps the humidity ratio and lowers the relative humidity (the brief)', () => {
    const outside = rh(5, 90);
    const heated = atTemperature(outside, 20);
    expect(heated.ok).toBe(true);
    if (!heated.ok) return;
    expect(heated.value.humidityRatio).toBeCloseTo(outside.humidityRatio, 12);
    expect(heated.value.dewPoint).toBeCloseTo(outside.dewPoint, 6);
    expect(heated.value.relativeHumidity).toBeCloseTo(33.6, 0);
  });
  it('cooling air to its dew point saturates it, and cooling further caps at saturation', () => {
    const room = rh(20, 75);
    const atDew = atTemperature(room, room.dewPoint);
    expect(atDew.ok && atDew.value.relativeHumidity).toBeCloseTo(100, 4);
    const past = atTemperature(room, 10);
    expect(past.ok && past.value.relativeHumidity).toBeCloseTo(100, 6);
  });
  it('adding moisture raises, and removing it lowers, relative humidity at the same temperature', () => {
    const room = rh(20, 60);
    const wetter = withHumidityRatioChange(room, 0.002);
    const drier = withHumidityRatioChange(room, -0.002);
    expect(wetter.ok && wetter.value.relativeHumidity).toBeGreaterThan(60);
    expect(drier.ok && drier.value.relativeHumidity).toBeLessThan(60);
  });
  it('refuses to take all the water out of the air', () => {
    expect(withHumidityRatioChange(rh(20, 40), -0.02).ok).toBe(false);
  });
  it('refuses to add so much water the air passes saturation', () => {
    expect(withHumidityRatioChange(rh(20, 95), 0.01).ok).toBe(false);
  });
  it('mixing returns each stream at its end and the water-weighted mix between', () => {
    const inside = rh(20, 65);
    const outside = rh(5, 90);
    const none = mixAir(inside, outside, 0);
    const all = mixAir(inside, outside, 1);
    const half = mixAir(inside, outside, 0.5);
    expect(none.ok && none.value.relativeHumidity).toBeCloseTo(65, 6);
    expect(all.ok && all.value.relativeHumidity).toBeCloseTo(90, 4);
    expect(half.ok && half.value.humidityRatio).toBeCloseTo((inside.humidityRatio + outside.humidityRatio) / 2, 4);
  });
});
