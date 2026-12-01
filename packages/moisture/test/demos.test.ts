import { describe, expect, it } from 'vitest';
import {
  MAX_SURFACES,
  DEMOS,
  derive,
  interpret,
  noScenario,
  parseInvestigation,
  readingsToCsv,
  serialiseInvestigation,
  runScenario,
  type Derived,
} from '../src';

const byId = (id: string) => {
  const demo = DEMOS.find((d) => d.id === id)!;
  return { inv: demo.investigation, d: derive(demo.investigation) };
};
const surface = (d: Derived, kind: string) => {
  const s = d.surfaces.find((x) => x.surface.kind === kind)!;
  if (s.analysis.status !== 'ok') throw new Error('no analysis');
  return s.analysis.value;
};

describe('the examples show what they say they show', () => {
  it('every example is marked as illustrative and derives cleanly', () => {
    for (const demo of DEMOS) {
      expect(demo.investigation.example).toBe(true);
      expect(derive(demo.investigation).problems).toEqual([]);
    }
  });
  it('cold bedroom: only the window reveal is below the dew point, the corner is elevated but clear', () => {
    const { d } = byId('cold-bedroom');
    expect(surface(d, 'windowReveal').belowDewPoint).toBe(true);
    expect(surface(d, 'externalCorner').belowDewPoint).toBe(false);
    expect(surface(d, 'externalCorner').atOrAboveThreshold).toBe(true);
    expect(surface(d, 'externalWall').atOrAboveThreshold).toBe(false);
  });
  it('bathroom: ceiling, wall, corner and reveal condense but the warm internal wall does not', () => {
    const { d } = byId('bathroom');
    for (const kind of ['externalWall', 'externalCorner', 'windowReveal', 'ceiling'])
      expect(surface(d, kind).belowDewPoint, kind).toBe(true);
    expect(surface(d, 'internalWall').belowDewPoint).toBe(false);
  });
  it('window reveal: only the reveal is below the dew point', () => {
    const { d } = byId('window-reveal');
    expect(surface(d, 'windowReveal').belowDewPoint).toBe(true);
    for (const kind of ['externalWall', 'externalCorner', 'internalWall', 'ceiling'])
      expect(surface(d, kind).belowDewPoint, kind).toBe(false);
  });
  it('external corner: nothing condenses, but the corner is above the threshold and the wall is not', () => {
    const { d } = byId('external-corner');
    for (const s of d.surfaces) if (s.analysis.status === 'ok') expect(s.analysis.value.belowDewPoint).toBe(false);
    expect(surface(d, 'externalCorner').atOrAboveThreshold).toBe(true);
    expect(surface(d, 'externalWall').atOrAboveThreshold).toBe(false);
  });
  it('warm against cold air: ventilation dries the room', () => {
    const { d } = byId('warm-vs-cold-air');
    expect(d.ventilation.status === 'ok' && d.ventilation.value).toBe('dries');
    expect(d.excess.status === 'ok' && d.excess.value).toBeGreaterThan(4);
  });
});

describe('what cannot be worked out is reported as missing, never as zero', () => {
  it('a blank investigation derives nothing and asks for the readings', () => {
    const d = derive({
      ...byId('cold-bedroom').inv,
      inside: { temperature: null, humidityKind: 'relativeHumidity', humidity: null },
      outside: { temperature: null, humidityKind: 'relativeHumidity', humidity: null },
    });
    expect(d.hasAnyResult).toBe(false);
    expect(d.inside.status).toBe('missing');
    expect(d.excess.status).toBe('missing');
    expect(d.surfaces.every((s) => s.analysis.status === 'missing')).toBe(true);
  });
  it('a surface without a temperature has no analysis even when the air is known', () => {
    const { inv } = byId('cold-bedroom');
    const d = derive({ ...inv, surfaces: inv.surfaces.map((s, i) => (i === 0 ? { ...s, temperature: null } : s)) });
    expect(d.surfaces[0]!.analysis.status).toBe('missing');
    expect(d.surfaces[1]!.analysis.status).toBe('ok');
  });
  it('the factor needs the outside temperature', () => {
    const { inv } = byId('cold-bedroom');
    const d = derive({ ...inv, outside: { temperature: null, humidityKind: 'relativeHumidity', humidity: null } });
    expect(d.surfaces[0]!.factor.status).toBe('missing');
    expect(d.surfaces[0]!.analysis.status).toBe('ok');
  });
  it('an invalid reading is reported, not used', () => {
    const { inv } = byId('cold-bedroom');
    const d = derive({ ...inv, inside: { temperature: 20, humidityKind: 'dewPoint', humidity: 25 } });
    expect(d.inside.status).toBe('invalid');
    expect(d.problems.length).toBeGreaterThan(0);
  });
  it('assumes standard pressure and says so, and uses an entered pressure', () => {
    const { inv } = byId('cold-bedroom');
    expect(derive(inv).pressure).toEqual({ pascals: 101325, assumed: true });
    expect(derive({ ...inv, pressureHpa: 990 }).pressure).toEqual({ pascals: 99000, assumed: false });
    expect(derive({ ...inv, pressureHpa: 50 }).problems.length).toBeGreaterThan(0);
  });
  it('converts g/kg entries for humidity ratio', () => {
    const { inv } = byId('cold-bedroom');
    const base = derive(inv).inside;
    if (base.status !== 'ok') throw new Error();
    const d = derive({
      ...inv,
      inside: { temperature: 17.5, humidityKind: 'humidityRatio', humidity: base.value.humidityRatio * 1000 },
    });
    expect(d.inside.status === 'ok' && d.inside.value.relativeHumidity).toBeCloseTo(68, 3);
  });
});

describe('scenarios', () => {
  it('an unchanged scenario reproduces the measured conditions', () => {
    const { inv, d } = byId('cold-bedroom');
    const r = runScenario(inv, d, noScenario());
    if (r.air.status !== 'ok' || d.inside.status !== 'ok') throw new Error('expected air');
    expect(r.air.value.dewPoint).toBeCloseTo(d.inside.value.dewPoint, 9);
    for (const s of r.surfaces)
      expect(s.after?.surfaceRelativeHumidity).toBeCloseTo(s.before!.surfaceRelativeHumidity, 9);
  });
  it('warming a surface by 3 K lowers its surface humidity (the brief)', () => {
    const { inv, d } = byId('cold-bedroom');
    const r = runScenario(inv, d, { ...noScenario(), surfaceDeltas: { windowReveal: 3 } });
    const reveal = r.surfaces.find((s) => s.id === 'windowReveal')!;
    expect(reveal.after!.surfaceRelativeHumidity).toBeLessThan(reveal.before!.surfaceRelativeHumidity);
    expect(reveal.after!.belowDewPoint).toBe(false);
  });
  it('heating the air does not warm any surface by itself', () => {
    const { inv, d } = byId('cold-bedroom');
    const r = runScenario(inv, d, { ...noScenario(), heatingDelta: 3 });
    for (const s of r.surfaces) expect(s.after!.surfaceTemperature).toBe(s.before!.surfaceTemperature);
    expect(r.notes.join(' ')).toMatch(/does not by itself warm/);
    // Heating at constant water content lowers relative humidity and keeps the dew point.
    if (r.air.status !== 'ok' || d.inside.status !== 'ok') throw new Error();
    expect(r.air.value.relativeHumidity).toBeLessThan(d.inside.value.relativeHumidity);
    expect(r.air.value.dewPoint).toBeCloseTo(d.inside.value.dewPoint, 6);
  });
  it('removing moisture lowers the dew point', () => {
    const { inv, d } = byId('cold-bedroom');
    const r = runScenario(inv, d, { ...noScenario(), moistureChange: -1.5 });
    if (r.air.status !== 'ok' || d.inside.status !== 'ok') throw new Error();
    expect(r.air.value.dewPoint).toBeLessThan(d.inside.value.dewPoint);
  });
  it('ventilating with cold, damp outside air lowers the moisture content of a damp room', () => {
    const { inv, d } = byId('warm-vs-cold-air');
    const r = runScenario(inv, d, { ...noScenario(), ventilationShare: 0.3 });
    if (r.air.status !== 'ok' || d.inside.status !== 'ok') throw new Error();
    expect(r.air.value.humidityRatio).toBeLessThan(d.inside.value.humidityRatio);
  });
  it('ventilation is not applied without outside readings, and says so', () => {
    const { inv } = byId('cold-bedroom');
    const noOutside = {
      ...inv,
      outside: { temperature: null, humidityKind: 'relativeHumidity' as const, humidity: null },
    };
    const r = runScenario(noOutside, derive(noOutside), { ...noScenario(), ventilationShare: 0.3 });
    expect(r.notes.join(' ')).toMatch(/needs the outside air readings/);
  });
  it('a scenario with no inside air has no result', () => {
    const { inv } = byId('cold-bedroom');
    const blank = { ...inv, inside: { temperature: null, humidityKind: 'relativeHumidity' as const, humidity: null } };
    expect(runScenario(blank, derive(blank), noScenario()).air.status).toBe('missing');
  });
});

describe('interpretation', () => {
  const find = (id: string, name: string) => interpret(byId(id).inv, byId(id).d).find((a) => a.id === name)!;
  it('demonstrates condensation where a surface is below the dew point, without claiming it formed', () => {
    const a = find('cold-bedroom', 'surfaceCondensation');
    expect(a.status).toBe('demonstrated');
    expect(a.summary).toMatch(/Window reveal/);
    expect(a.cannotConclude.join(' ')).toMatch(/snapshot/);
  });
  it('says there is insufficient evidence for condensation when no surfaces are measured', () => {
    expect(find('warm-vs-cold-air', 'surfaceCondensation').status).toBe('insufficient');
  });
  it('says condensation is not demonstrated, rather than unknown, when surfaces were measured and none is below the dew point', () => {
    const a = find('external-corner', 'surfaceCondensation');
    expect(a.status).toBe('notDemonstrated');
    expect(a.summary).toMatch(/None of the 5 measured surfaces/);
  });
  it('treats a colder corner as a possible mechanism, never as a confirmed thermal bridge', () => {
    const a = find('external-corner', 'thermalBridging');
    expect(a.status).toBe('possible');
    expect(a.cannotConclude.join(' ')).toMatch(/can also come from/);
  });
  it('never attributes moisture to occupants and never gives a percentage of certainty', () => {
    for (const demo of DEMOS) {
      const text = JSON.stringify(interpret(demo.investigation, derive(demo.investigation)));
      expect(text).not.toMatch(/lifestyle|occupant behaviour|drying clothes|%\s+(certain|likely|confidence)/i);
      expect(text).not.toMatch(/\d+\s?%\s+(certain|likely|probable|chance)/i);
    }
  });
});

describe('exported readings', () => {
  it('keeps text from running as a spreadsheet formula, but leaves negative numbers as numbers', () => {
    const { inv } = byId('cold-bedroom');
    const csv = readingsToCsv({
      ...inv,
      outside: { ...inv.outside, temperature: -3 },
      surfaces: [{ id: 'x', label: '=HYPERLINK("http://example.test")', kind: 'custom', temperature: -1.5, note: '' }],
    });
    expect(csv).toContain(`"'=HYPERLINK(""http://example.test"")"`);
    expect(csv).toContain('Outside air,Air temperature,-3,°C');
    expect(csv).toContain(',-1.5,°C');
  });
  it('gives repeated surface ids from an imported file their own ids', () => {
    const { inv } = byId('cold-bedroom');
    const s = inv.surfaces[0]!;
    const parsed = parseInvestigation(JSON.stringify({ ...inv, surfaces: [s, s, s] }));
    expect(parsed.ok && new Set(parsed.value.surfaces.map((x) => x.id)).size).toBe(3);
  });
});

describe('review fixes', () => {
  it('records which scenario changes were really applied, and keeps refused ones out', () => {
    const { inv, d } = byId('cold-bedroom');
    // 17.5 °C and 68 % RH cannot take another 6 g/kg without passing saturation.
    const refused = runScenario(inv, d, { ...noScenario(), moistureChange: 6 });
    expect(refused.applied.moisture).toBe(false);
    expect(refused.notes.join(' ')).toMatch(/not applied/);
    const noOutside = {
      ...inv,
      outside: { temperature: null, humidityKind: 'relativeHumidity' as const, humidity: null },
    };
    expect(
      runScenario(noOutside, derive(noOutside), { ...noScenario(), ventilationShare: 0.3 }).applied.ventilation,
    ).toBe(false);
    const ok = runScenario(inv, d, { ...noScenario(), heatingDelta: 2, moistureChange: -1 });
    expect(ok.applied).toEqual({ ventilation: false, heating: true, moisture: true });
  });
  it('reports a surface temperature outside the supported range, with or without the air, and does not use it', () => {
    const { inv } = byId('external-corner');
    const hot = {
      ...inv,
      surfaces: inv.surfaces.map((s) => (s.kind === 'externalWall' ? { ...s, temperature: 180 } : s)),
    };
    const d = derive(hot);
    expect(d.problems.join(' ')).toMatch(/Main external wall: surface temperature must be between/);
    expect(d.surfaces.find((s) => s.surface.kind === 'externalWall')!.analysis.status).toBe('invalid');
    const bridging = interpret(hot, d).find((a) => a.id === 'thermalBridging')!;
    expect(bridging.status).toBe('insufficient');
    // Even with no air readings, the bad temperature is still reported.
    const noAir = derive({ ...hot, inside: { temperature: null, humidityKind: 'relativeHumidity', humidity: null } });
    expect(noAir.problems.join(' ')).toMatch(/Main external wall/);
  });
  it('compares temperatures for thermal bridging even when no humidity was entered', () => {
    const { inv } = byId('external-corner');
    const tempsOnly = {
      ...inv,
      inside: { temperature: 21, humidityKind: 'relativeHumidity' as const, humidity: null },
    };
    const bridging = interpret(tempsOnly, derive(tempsOnly)).find((a) => a.id === 'thermalBridging')!;
    expect(bridging.status).toBe('possible');
  });
  it('round-trips an investigation with the most surfaces the page allows', () => {
    const { inv } = byId('cold-bedroom');
    const many = Array.from({ length: MAX_SURFACES }, (_, i) => ({
      ...inv.surfaces[0]!,
      id: `s${i}`,
      label: `Surface ${i}`,
    }));
    const parsed = parseInvestigation(serialiseInvestigation({ ...inv, surfaces: many }));
    expect(parsed.ok && parsed.value.surfaces.length).toBe(MAX_SURFACES);
    expect(parseInvestigation(serialiseInvestigation({ ...inv, surfaces: [...many, many[0]!] })).ok).toBe(false);
  });
});

describe('second review pass', () => {
  it('does not call a corner colder than the wall when the difference is inside reading tolerance', () => {
    const { inv } = byId('external-corner');
    const close = {
      ...inv,
      surfaces: inv.surfaces.map((s) =>
        s.kind === 'externalCorner' || s.kind === 'windowReveal' ? { ...s, temperature: 18.5 } : s,
      ),
    };
    const a = interpret(close, derive(close)).find((x) => x.id === 'thermalBridging')!;
    expect(a.status).toBe('notDemonstrated');
  });
  it('asks for further investigation, not a possible mechanism, when inside and outside are close together', () => {
    const { inv } = byId('external-corner');
    const mild = { ...inv, outside: { temperature: 18, humidityKind: 'relativeHumidity' as const, humidity: 60 } };
    expect(interpret(mild, derive(mild)).find((x) => x.id === 'thermalBridging')!.status).toBe('further');
  });
  it('words a negative moisture excess as less than outside', () => {
    const { inv } = byId('warm-vs-cold-air');
    const dry = { ...inv, inside: { temperature: 20, humidityKind: 'relativeHumidity' as const, humidity: 20 } };
    const a = interpret(dry, derive(dry)).find((x) => x.id === 'moistureInAir')!;
    expect(a.summary).toMatch(/less than outside, by/);
  });
});
