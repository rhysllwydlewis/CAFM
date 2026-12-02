/**
 * The numbers behind the simple view. The pictures there are drawn from the same calculations as the full tool, with
 * made-up readings that the page labels as an illustration, so nothing in them is hand-set to look right.
 */
import { analyseSurface, type SurfaceAnalysis } from './surface';
import { airState, atTemperature, type AirProperties } from './psychrometrics';
import type { SurfaceKind } from './investigation';

function must<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(`The simple view's own figures are not valid: ${r.error}`);
  return r.value;
}

/** Air at 20 °C and 65 % relative humidity: a typical room in the evening. Its dew point is about 13 °C. */
export const SIMPLE_ROOM_AIR = (): AirProperties => must(airState(20, { kind: 'relativeHumidity', value: 65 }));

export interface WarmCoolPoint {
  temperature: number;
  /** Water in each kilogram of dry air, g/kg. It does not change as the air warms or cools. */
  water: number;
  /** The most water each kilogram could hold at this temperature, g/kg. */
  capacity: number;
  relativeHumidity: number;
}

/** The same water in air at a different temperature: the jar gets bigger or smaller and the water in it does not change. */
export function warmCool(temperature: number, water = 7): WarmCoolPoint {
  const w = water / 1000;
  const air = must(airState(temperature, { kind: 'humidityRatio', value: w }));
  return {
    temperature,
    water,
    capacity: must(airState(temperature, { kind: 'relativeHumidity', value: 100 })).humidityRatio * 1000,
    relativeHumidity: air.relativeHumidity,
  };
}

export interface CoolingStage {
  temperature: number;
  relativeHumidity: number;
  /** True once the air cannot hold its water at this temperature. */
  saturated: boolean;
}

export interface CoolingStory {
  start: AirProperties;
  dewPoint: number;
  /** A surface colder than the dew point. */
  surfaceTemperature: number;
  stages: CoolingStage[];
}

/** Room air cooled step by step to its dew point: its humidity climbs and reaches 100 % there. */
export function coolingStory(steps = 6): CoolingStory {
  const start = SIMPLE_ROOM_AIR();
  const surfaceTemperature = 10.5;
  const stages: CoolingStage[] = [];
  for (let i = 0; i < steps; i++) {
    // The last stage is the dew point itself, where the air is full. Colder than that, water has to come out.
    const t = start.dryBulb + ((start.dewPoint - start.dryBulb) * i) / (steps - 1);
    const a = must(atTemperature(start, t));
    stages.push({ temperature: t, relativeHumidity: a.relativeHumidity, saturated: i === steps - 1 });
  }
  return { start, dewPoint: start.dewPoint, surfaceTemperature, stages };
}

export interface SimpleSurface {
  id: string;
  label: string;
  kind: SurfaceKind;
  temperature: number;
  analysis: SurfaceAnalysis;
}

export interface SimpleRoom {
  air: AirProperties;
  outsideTemperature: number;
  surfaces: SimpleSurface[];
}

/** A cold room with a few surfaces at different temperatures, worked out the way the full tool works them out. */
export function simpleRoom(threshold = 80): SimpleRoom {
  const air = SIMPLE_ROOM_AIR();
  const rows: Array<[string, string, SurfaceKind, number]> = [
    ['externalWall', 'Main external wall', 'externalWall', 15.8],
    ['externalCorner', 'External corner', 'externalCorner', 11.6],
    ['windowReveal', 'Window reveal', 'windowReveal', 12.2],
    ['internalWall', 'Internal wall', 'internalWall', 19.1],
    ['ceiling', 'Ceiling', 'ceiling', 18.4],
  ];
  return {
    air,
    outsideTemperature: 4,
    surfaces: rows.map(([id, label, kind, temperature]) => ({
      id,
      label,
      kind,
      temperature,
      analysis: must(analyseSurface(air, temperature, threshold)),
    })),
  };
}
