import { describe, expect, it } from 'vitest';
import {
  airState,
  analyseSurface,
  enthalpyLine,
  moistureExcess,
  relativeHumidityCurve,
  temperatureFactor,
  ventilationEffect,
  wetBulbLine,
  type AirProperties,
} from '../src';

const rh = (t: number, h: number): AirProperties => {
  const r = airState(t, { kind: 'relativeHumidity', value: h });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe('surface analysis', () => {
  const room = rh(20, 75);
  it('shows a 14 °C surface is below the dew point of 20 °C and 75 % air (the brief)', () => {
    const r = analyseSurface(room, 14);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(room.dewPoint).toBeCloseTo(15.4, 1);
    expect(r.value.belowDewPoint).toBe(true);
    expect(r.value.marginToDewPoint).toBeCloseTo(14 - room.dewPoint, 9);
    expect(r.value.surfaceRelativeHumidity).toBeGreaterThan(100);
    expect(r.value.surfaceRelativeHumidity).toBeCloseTo(109.7, 0);
  });
  it('shows a warm surface is clear of condensation and under the threshold', () => {
    const r = analyseSurface(rh(20, 50), 19);
    expect(r.ok && r.value.belowDewPoint).toBe(false);
    expect(r.ok && r.value.atOrAboveThreshold).toBe(false);
  });
  it('is exactly saturated when the surface is at the dew point', () => {
    const r = analyseSurface(room, room.dewPoint);
    expect(r.ok && r.value.surfaceRelativeHumidity).toBeCloseTo(100, 4);
    expect(r.ok && r.value.belowDewPoint).toBe(true);
  });
  it('reports the 80 % screening temperature above the dew point', () => {
    const r = analyseSurface(room, 17);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.minimumTemperatureForThreshold).toBeGreaterThan(r.value.minimumTemperatureToAvoidCondensation);
    expect(r.value.minimumTemperatureForThreshold).toBeCloseTo(18.97, 1);
    // A surface at that temperature sits at the threshold.
    const edge = analyseSurface(room, r.value.minimumTemperatureForThreshold);
    expect(edge.ok && edge.value.surfaceRelativeHumidity).toBeCloseTo(80, 3);
  });
  it('finds the room humidity that would just avoid condensation on the surface', () => {
    const r = analyseSurface(room, 14);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const limit = rh(20, r.value.maximumRoomRHToAvoidCondensation);
    expect(limit.dewPoint).toBeCloseTo(14, 4);
    const screening = rh(20, r.value.maximumRoomRHForThreshold);
    const check = analyseSurface(screening, 14);
    expect(check.ok && check.value.surfaceRelativeHumidity).toBeCloseTo(80, 3);
  });
  it('never gives a room humidity limit above 100 % for a surface warmer than the air', () => {
    const r = analyseSurface(room, 27);
    expect(r.ok && r.value.maximumRoomRHToAvoidCondensation).toBe(100);
    expect(r.ok && r.value.maximumRoomRHForThreshold).toBe(100);
  });
  it('uses the threshold the user sets', () => {
    const r = analyseSurface(room, 17, 70);
    expect(r.ok && r.value.threshold).toBe(70);
    expect(r.ok && r.value.atOrAboveThreshold).toBe(true);
  });
  it('refuses a surface temperature that is not a temperature and a threshold that makes no sense', () => {
    expect(analyseSurface(room, Number.NaN).ok).toBe(false);
    expect(analyseSurface(room, 100).ok).toBe(false);
    expect(analyseSurface(room, 14, 0).ok).toBe(false);
    expect(analyseSurface(room, 14, 120).ok).toBe(false);
  });
  it('gives different surface humidity for different surfaces in the same air (the brief)', () => {
    const humidity = [19, 18, 17, 13, 11].map((t) => {
      const r = analyseSurface(room, t);
      return r.ok ? r.value.surfaceRelativeHumidity : Number.NaN;
    });
    for (let i = 1; i < humidity.length; i++) expect(humidity[i]!).toBeGreaterThan(humidity[i - 1]!);
  });
});

describe('surface temperature factor', () => {
  it('is (surface − outside) / (inside − outside)', () => {
    const r = temperatureFactor(14, 20, 5);
    expect(r.ok && r.value.value).toBeCloseTo(0.6, 9);
    expect(r.ok && r.value.reliable).toBe(true);
  });
  it('is 1 at the inside temperature and 0 at the outside temperature', () => {
    const warm = temperatureFactor(20, 20, 5);
    const cold = temperatureFactor(5, 20, 5);
    expect(warm.ok && warm.value.value).toBeCloseTo(1, 9);
    expect(cold.ok && cold.value.value).toBeCloseTo(0, 9);
  });
  it('is flagged unreliable when the temperature difference is small', () => {
    const r = temperatureFactor(16, 18, 14);
    expect(r.ok && r.value.reliable).toBe(false);
  });
  it('has no meaning when the outside is warmer than the inside', () => {
    expect(temperatureFactor(24, 20, 28).ok).toBe(false);
  });
  it('refuses to divide by a zero temperature difference', () => {
    expect(temperatureFactor(14, 20, 20).ok).toBe(false);
  });
  it('gives the critical factor from the room air, so the surface at that factor sits at the threshold', () => {
    const room = rh(20, 60);
    const r = temperatureFactor(15, 20, 5, { air: room });
    expect(r.ok).toBe(true);
    if (!r.ok || r.value.critical === null) throw new Error('expected a critical factor');
    const surface = 5 + r.value.critical * 15;
    const check = analyseSurface(room, surface);
    expect(check.ok && check.value.surfaceRelativeHumidity).toBeCloseTo(80, 3);
  });
});

describe('moisture excess and ventilation', () => {
  it('excess is the difference in absolute humidity, positive when inside holds more', () => {
    const inside = rh(20, 65);
    const outside = rh(5, 90);
    expect(moistureExcess(inside, outside)).toBeCloseTo(inside.absoluteHumidity - outside.absoluteHumidity, 12);
    expect(moistureExcess(inside, outside)).toBeGreaterThan(4);
  });
  it('cold 90 % air dries a warm 65 % room, because it holds less water (the brief)', () => {
    expect(ventilationEffect(rh(20, 65), rh(5, 90))).toBe('dries');
  });
  it('warm humid air adds moisture to a cooler room', () => {
    expect(ventilationEffect(rh(18, 50), rh(26, 80))).toBe('adds');
  });
  it('similar water content is negligible either way', () => {
    expect(ventilationEffect(rh(20, 50), rh(20, 50))).toBe('negligible');
  });
});

describe('psychrometric chart geometry', () => {
  it('the saturation curve agrees with the air state at every point', () => {
    for (const p of relativeHumidityCurve(100, -10, 40)) {
      const a = rh(p.t, 100);
      expect(p.w).toBeCloseTo(a.humidityRatio * 1000, 9);
    }
  });
  it('a relative humidity curve agrees with the air state', () => {
    for (const p of relativeHumidityCurve(60, 0, 35)) {
      expect(p.w).toBeCloseTo(rh(p.t, 60).humidityRatio * 1000, 9);
    }
  });
  it('wet-bulb lines carry the wet-bulb temperature at every point', () => {
    const line = wetBulbLine(12, 35);
    expect(line.length).toBeGreaterThan(10);
    for (const p of line) {
      const a = airState(p.t, { kind: 'humidityRatio', value: p.w / 1000 });
      expect(a.ok && a.value.wetBulb).toBeCloseTo(12, 2);
    }
  });
  it('enthalpy lines carry the enthalpy at every point', () => {
    const line = enthalpyLine(50, 5, 40);
    expect(line.length).toBeGreaterThan(5);
    for (const p of line) {
      const a = airState(p.t, { kind: 'humidityRatio', value: p.w / 1000 });
      expect(a.ok && a.value.enthalpy).toBeCloseTo(50, 6);
    }
  });
});
