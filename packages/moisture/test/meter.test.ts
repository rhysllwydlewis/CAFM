import { describe, expect, it } from 'vitest';
import {
  checkReading,
  extractPhotos,
  interpretReading,
  parseInvestigation,
  scaleFitsMethod,
  serialiseInvestigation,
  timberEquilibriumMoisture,
  blankInvestigation,
  DEMOS,
  type MeterReading,
} from '../src';

const reading = (over: Partial<MeterReading> = {}): MeterReading => ({
  id: 'a',
  wallId: 'w',
  visitId: 'v',
  xMm: 500,
  yMm: 500,
  depthMm: null,
  method: 'capacitance',
  scale: 'relative',
  value: 40,
  material: 'brick',
  instrument: '',
  note: '',
  ...over,
});

describe('what a single reading means', () => {
  it('screens timber moisture content at about 20 %', () => {
    expect(
      interpretReading({ scale: 'timberMC', method: 'pin', material: 'timber', value: 22, depthMm: null }).kind,
    ).toBe('aboveScreening');
    expect(
      interpretReading({ scale: 'timberMC', method: 'pin', material: 'timber', value: 17, depthMm: null }).kind,
    ).toBe('belowScreening');
  });
  it('screens in-situ relative humidity at 75 % only for a screed or concrete base', () => {
    expect(
      interpretReading({ scale: 'insituRH', method: 'hygrometer', material: 'screed', value: 78, depthMm: 40 }).kind,
    ).toBe('aboveScreening');
    expect(
      interpretReading({ scale: 'insituRH', method: 'hygrometer', material: 'brick', value: 78, depthMm: 40 }).kind,
    ).toBe('comparativeOnly');
  });
  it('never gives a dry, damp or wet band to a scale that has none', () => {
    for (const scale of ['wme', 'relative', 'gravimetric', 'carbide', 'erh'] as const) {
      const m = interpretReading({ scale, method: 'capacitance', material: 'brick', value: 30, depthMm: null });
      expect(m.kind).toBe('comparativeOnly');
      expect(m.screening).toBeNull();
      expect(m.summary).not.toMatch(/\b(dry|damp|wet)\b band is/);
    }
  });
  it('says a reading of 25 % WME on masonry is not 25 % water', () => {
    const m = interpretReading({ scale: 'wme', method: 'pin', material: 'brick', value: 25, depthMm: null });
    expect(m.notThis).toMatch(/does not mean the masonry holds 25 % water/);
    expect(m.cautions.join(' ')).toMatch(/not a moisture content/);
  });
  it('warns that a non-invasive reading is shallow and that salts raise masonry readings', () => {
    const m = interpretReading({
      scale: 'relative',
      method: 'capacitance',
      material: 'brick',
      value: 60,
      depthMm: null,
    });
    expect(m.cautions.join(' ')).toMatch(/shallow/);
    expect(m.cautions.join(' ')).toMatch(/salts/i);
  });
});

describe('what is accepted as a reading', () => {
  it('refuses values off the scale, positions off the wall and scales a method cannot give', () => {
    expect(checkReading(reading())).toBeNull();
    expect(checkReading(reading({ value: 120 }))).toMatch(/run from/);
    expect(checkReading(reading({ value: Number.NaN }))).toMatch(/number/);
    expect(checkReading(reading({ xMm: -5 }))).toMatch(/position/);
    expect(checkReading(reading({ depthMm: 5000 }))).toMatch(/Depth/);
    expect(checkReading(reading({ method: 'capacitance', scale: 'gravimetric' }))).toMatch(/not given/);
    expect(scaleFitsMethod('sample', 'gravimetric')).toBe(true);
    expect(scaleFitsMethod('pin', 'gravimetric')).toBe(false);
  });
});

describe('timber equilibrium moisture content', () => {
  // USDA Wood Handbook, chapter 4: moisture content timber reaches in air at 70 °F (21.1 °C).
  it.each([
    [30, 6.3],
    [50, 9.2],
    [65, 12.0],
    [80, 16.0],
    [90, 20.6],
  ])('at 21.1 °C and %i %% RH is about %f %%', (rh, expected) => {
    expect(Math.abs(timberEquilibriumMoisture(rh, 21.1111) - expected)).toBeLessThan(0.4);
  });
  it('rises with humidity and falls a little with temperature', () => {
    expect(timberEquilibriumMoisture(70, 20)).toBeGreaterThan(timberEquilibriumMoisture(50, 20));
    expect(timberEquilibriumMoisture(65, 5)).toBeGreaterThan(timberEquilibriumMoisture(65, 30));
  });
});

describe('saving meter readings', () => {
  it('round-trips the meter data of every example', () => {
    for (const demo of DEMOS) {
      const parsed = parseInvestigation(serialiseInvestigation(demo.investigation));
      expect(parsed.ok && parsed.value.meter).toEqual(demo.investigation.meter);
    }
  });
  it('accepts a file from before meter readings existed', () => {
    const inv = blankInvestigation();
    const { meter: _meter, ...older } = inv;
    const parsed = parseInvestigation(JSON.stringify(older));
    expect(parsed.ok && parsed.value.meter.readings).toEqual([]);
  });
  it('refuses a file with an impossible reading', () => {
    const demo = DEMOS.find((d) => d.id === 'low-level-readings')!.investigation;
    const bad = { ...demo, meter: { ...demo.meter, readings: [{ ...demo.meter.readings[0]!, value: 500 }] } };
    expect(parseInvestigation(JSON.stringify(bad)).ok).toBe(false);
    const wrongScale = {
      ...demo,
      meter: { ...demo.meter, readings: [{ ...demo.meter.readings[0]!, scale: 'nonsense' }] },
    };
    expect(parseInvestigation(JSON.stringify(wrongScale)).ok).toBe(false);
  });
  it('takes photographs only if they are images', () => {
    const photos = extractPhotos(
      JSON.stringify({
        photos: {
          w1: 'data:image/jpeg;base64,/9j/4AAQ',
          w2: 'data:text/html;base64,PGI+',
          w3: 'https://example.test/x.jpg',
          w4: 'data:image/png;base64,iVBOR',
        },
      }),
    );
    expect(Object.keys(photos).sort()).toEqual(['w1', 'w4']);
    expect(extractPhotos('not json')).toEqual({});
  });
});
