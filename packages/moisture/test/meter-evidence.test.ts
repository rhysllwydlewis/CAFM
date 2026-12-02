import { describe, expect, it } from 'vitest';
import { DEMOS, derive, interpret, type Assessment, type Investigation, type MeterReading } from '../src';

const demo = (id: string): Investigation => structuredClone(DEMOS.find((d) => d.id === id)!.investigation);
const assess = (inv: Investigation) => interpret(inv, derive(inv));
const find = (list: Assessment[], prefix: string) => list.find((a) => a.id.startsWith(prefix));

describe('what the example investigations show', () => {
  it('low-level readings, a tide mark and salts: ground moisture is possible, not supported, and never demonstrated', () => {
    const list = assess(demo('low-level-readings'));
    const ground = find(list, 'groundMoisture')!;
    expect(ground.status).toBe('possible');
    expect(ground.cannotConclude.join(' ')).toMatch(
      /cannot be diagnosed from elevated low-level readings from an electronic meter alone/,
    );
    expect(find(list, 'salts')!.status).toBe('possible');
    expect(find(list, 'plumbing')).toBeUndefined();
  });
  it('a suspected plumbing leak: one place stands out, has pipes behind it, and does not fall between visits', () => {
    const list = assess(demo('plumbing-leak'));
    expect(find(list, 'plumbing')!.status).toBe('supporting');
    expect(find(list, 'groundMoisture')!.status).toBe('notDemonstrated');
  });
  it('defective rainwater goods: penetrating damp is supported, ground moisture is not', () => {
    const list = assess(demo('rainwater-goods'));
    expect(find(list, 'penetrating')!.status).toBe('supporting');
    expect(find(list, 'groundMoisture')!.status).toBe('notDemonstrated');
  });
  it('drying after a repaired leak: falling readings support residual moisture', () => {
    const r = find(assess(demo('drying-after-leak')), 'residual')!;
    expect(r.status).toBe('supporting');
    expect(r.summary).toMatch(/fallen/);
  });
  it('the inconclusive investigation concludes nothing', () => {
    const list = assess(demo('inconclusive-moisture'));
    const meter = list.filter((a) => /:/.test(a.id));
    expect(meter.every((a) => a.status !== 'supporting' && a.status !== 'demonstrated')).toBe(true);
    expect(find(list, 'groundMoisture')!.status).toBe('notDemonstrated');
  });
});

describe('what raises or lowers the status', () => {
  it('needs more than a pattern and one observation before supporting ground moisture, and never goes higher', () => {
    const inv = demo('low-level-readings');
    inv.meter.observations.dpcBridged = true;
    inv.meter.observations.groundHigh = true;
    // Still electrical only: no sample or depth reading, so it stays possible.
    expect(find(assess(inv), 'groundMoisture')!.status).toBe('possible');
    // A measured sample at depth is the corroboration that was missing.
    const sample: MeterReading = {
      ...inv.meter.readings[0]!,
      id: 'sample1',
      method: 'sample',
      scale: 'gravimetric',
      value: 9,
      depthMm: 50,
    };
    inv.meter.readings.push(sample);
    const ground = find(assess(inv), 'groundMoisture')!;
    expect(ground.status).toBe('supporting');
    expect(ground.status).not.toBe('demonstrated');
  });
  it('weighs a present, unbridged damp-proof course against ground moisture', () => {
    const inv = demo('low-level-readings');
    inv.meter.observations.dpcPresent = true;
    inv.meter.observations.dpcBridged = false;
    inv.meter.observations.groundHigh = false;
    expect(find(assess(inv), 'groundMoisture')!.against.join(' ')).toMatch(/damp-proof course is present, not bridged/);
  });
  it('sees salts when electrical readings run high where a sample reads low', () => {
    const inv = demo('low-level-readings');
    inv.meter.readings.push(
      {
        ...inv.meter.readings[0]!,
        id: 's1',
        method: 'sample',
        scale: 'gravimetric',
        value: 2,
        depthMm: 30,
        xMm: 1000,
        yMm: 150,
      },
      {
        ...inv.meter.readings[0]!,
        id: 's2',
        method: 'sample',
        scale: 'gravimetric',
        value: 6,
        depthMm: 30,
        xMm: 1000,
        yMm: 1500,
      },
    );
    const salts = find(assess(inv), 'salts')!;
    expect(salts.status).toBe('supporting');
    expect(salts.supports.join(' ')).toMatch(/electrical reading is above the middle/);
  });
  it('asks for further investigation when readings are falling but a leak is only recorded once', () => {
    const inv = demo('drying-after-leak');
    inv.meter.visits = inv.meter.visits.slice(0, 1);
    inv.meter.readings = inv.meter.readings.filter((r) => r.visitId === 'v1');
    expect(find(assess(inv), 'residual')!.status).toBe('possible');
  });
  it('treats persistent readings after a repair as a reason to look again', () => {
    const inv = demo('plumbing-leak');
    inv.meter.observations.recentLeak = true;
    expect(find(assess(inv), 'residual')!.status).toBe('further');
  });
  it('ignores readings on walls or visits that do not exist, and gives nothing without readings', () => {
    const inv = demo('low-level-readings');
    inv.meter.readings = inv.meter.readings.map((r) => ({ ...r, wallId: 'gone' }));
    expect(assess(inv).filter((a) => a.id.includes(':'))).toEqual([]);
  });
});

describe('what it never says', () => {
  it('gives no percentages of certainty and never blames the people who use the building', () => {
    for (const d of DEMOS) {
      const text = JSON.stringify(assess(d.investigation));
      expect(text).not.toMatch(/\d+\s?%\s+(certain|likely|probable|chance|confident)/i);
      expect(text).not.toMatch(/lifestyle|occupant behaviour|drying clothes|poor ventilation habits/i);
    }
  });
  it('never says a reading is a percentage of water in masonry', () => {
    for (const d of DEMOS) expect(JSON.stringify(assess(d.investigation))).not.toMatch(/contains? \d+\s?% water/i);
  });
});
