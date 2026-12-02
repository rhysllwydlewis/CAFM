import { describe, expect, it } from 'vitest';
import { coolingStory, simpleRoom, warmCool, airState } from '../src';

describe('the simple view’s figures', () => {
  it('keeps the water the same and changes only what the air could hold', () => {
    const cool = warmCool(10);
    const warm = warmCool(24);
    expect(cool.water).toBe(warm.water);
    expect(warm.capacity).toBeGreaterThan(cool.capacity * 2);
    expect(warm.relativeHumidity).toBeLessThan(cool.relativeHumidity);
    // Checked against the engine: 7 g/kg at 10 °C is about 91 % of the 7.66 g/kg the air could hold.
    expect(cool.capacity).toBeCloseTo(7.66, 1);
    expect(cool.relativeHumidity).toBeCloseTo((7 / cool.capacity) * 100, 0);
  });
  it('shows humidity rising to 100 % at the dew point as the air cools, and no further', () => {
    const story = coolingStory();
    expect(story.dewPoint).toBeCloseTo(13.2, 1);
    const rh = story.stages.map((s) => s.relativeHumidity);
    for (let i = 1; i < rh.length; i++) expect(rh[i]!).toBeGreaterThanOrEqual(rh[i - 1]! - 1e-9);
    expect(story.stages[0]!.relativeHumidity).toBeCloseTo(65, 0);
    expect(story.stages[story.stages.length - 1]!.relativeHumidity).toBeCloseTo(100, 6);
    // Only the last stage, the dew point itself, is full.
    expect(story.stages.filter((s) => s.saturated)).toHaveLength(1);
    expect(story.stages[story.stages.length - 1]!.saturated).toBe(true);
    expect(story.stages[story.stages.length - 1]!.temperature).toBeCloseTo(story.dewPoint, 6);
    expect(story.surfaceTemperature).toBeLessThan(story.dewPoint);
  });
  it('has a room where the cold corner and reveal are below the dew point and the warm walls are not', () => {
    const room = simpleRoom();
    const by = (id: string) => room.surfaces.find((s) => s.id === id)!.analysis;
    expect(by('externalCorner').belowDewPoint).toBe(true);
    expect(by('windowReveal').belowDewPoint).toBe(true);
    expect(by('internalWall').belowDewPoint).toBe(false);
    expect(by('ceiling').belowDewPoint).toBe(false);
    const direct = airState(20, { kind: 'relativeHumidity', value: 65 });
    expect(direct.ok && room.air.dewPoint).toBeCloseTo(direct.ok ? direct.value.dewPoint : 0, 9);
  });
});
