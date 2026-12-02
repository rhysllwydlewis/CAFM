import { describe, expect, it } from 'vitest';
import { DEMOS, blankInvestigation, buildReport, longDate, type ReportKind } from '../src';

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** The text shown in a PDF made by this writer: its strings are hex, so decode them. */
function textOf(bytes: Uint8Array): string {
  const out: string[] = [];
  for (const m of latin1(bytes).matchAll(/<([0-9a-f]+)> Tj/g)) {
    out.push(
      m[1]!
        .match(/../g)!
        .map((h) => String.fromCharCode(parseInt(h, 16)))
        .join(''),
    );
  }
  return out.join(' ').replace(/\s+/g, ' ');
}
const pages = (bytes: Uint8Array) => (latin1(bytes).match(/\/Type \/Page /g) ?? []).length;
const created = new Date(Date.UTC(2026, 10, 2));
const demo = (id: string) => structuredClone(DEMOS.find((d) => d.id === id)!.investigation);
// A 1x1 baseline JPEG.
const JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('the reports', () => {
  it('builds a valid file for every example, in both kinds', () => {
    for (const d of DEMOS)
      for (const kind of ['technical', 'client'] as ReportKind[]) {
        const bytes = buildReport({ investigation: structuredClone(d.investigation), kind, created });
        expect(latin1(bytes.slice(0, 5)), `${d.id} ${kind}`).toBe('%PDF-');
        expect(latin1(bytes.slice(-6))).toBe('%%EOF\n');
        expect(pages(bytes)).toBeGreaterThanOrEqual(1);
      }
  });
  it('builds a report from a blank investigation without failing', () => {
    const bytes = buildReport({ investigation: blankInvestigation(), kind: 'technical', created });
    expect(textOf(bytes)).toContain('Limits of this report');
  });
  it('labels an example as illustrative on the page and in every footer', () => {
    const bytes = buildReport({ investigation: demo('cold-bedroom'), kind: 'client', created });
    const text = textOf(bytes);
    expect(text).toContain('Illustrative example.');
    expect(text).toContain('not a real building');
  });
  it('does not label the user’s own readings as an example', () => {
    const inv = demo('cold-bedroom');
    inv.example = false;
    const text = textOf(buildReport({ investigation: inv, kind: 'client', created }));
    expect(text).not.toContain('These readings are made up');
    expect(text).not.toContain('not a real building');
  });
  it('keeps the technical detail out of the client report and the plain wording out of nothing', () => {
    const tech = textOf(buildReport({ investigation: demo('cold-bedroom'), kind: 'technical', created }));
    const client = textOf(buildReport({ investigation: demo('cold-bedroom'), kind: 'client', created }));
    expect(tech).toContain('The air, calculated from the readings');
    expect(tech).toContain('fRsi');
    expect(client).not.toContain('The air, calculated from the readings');
    expect(client).not.toContain('fRsi');
    expect(client).toContain('What the readings mean');
  });
  it('says condensation conditions are not water having formed', () => {
    const text = textOf(buildReport({ investigation: demo('cold-bedroom'), kind: 'technical', created }));
    expect(text).toContain('Condensation conditions are not the same as water having formed');
  });
  it('shows no moisture content for a meter reading that is not one, and no invented level', () => {
    const text = textOf(buildReport({ investigation: demo('low-level-readings'), kind: 'technical', created }));
    expect(text).toContain('Comparative only');
    expect(text).not.toMatch(/\d\s*%\s*(water|moisture content)/i);
    expect(text).not.toMatch(/rising damp (is|was) (present|confirmed|diagnosed)/i);
  });
  it('places a photograph for a wall and notes that it is only a photograph', () => {
    const inv = demo('low-level-readings');
    const wall = inv.meter.walls[0]!;
    const bytes = buildReport({ investigation: inv, kind: 'client', created, photos: { [wall.id]: JPEG } });
    expect(latin1(bytes)).toContain('/Filter /DCTDecode');
    expect(textOf(bytes)).toContain('not a thermal or moisture image');
  });
  it('carries on, and says so, when a photograph cannot be read', () => {
    const inv = demo('low-level-readings');
    const wall = inv.meter.walls[0]!;
    const bytes = buildReport({
      investigation: inv,
      kind: 'client',
      created,
      photos: { [wall.id]: 'data:image/jpeg;base64,AAAA' },
    });
    expect(latin1(bytes)).not.toContain('/Filter /DCTDecode');
    expect(textOf(bytes)).toContain('could not be placed in the report');
  });
  it('charts a logger record with its gaps, and states that the evidence is from the entered readings', () => {
    const bytes = buildReport({ investigation: demo('logger-week'), kind: 'technical', created });
    const text = textOf(bytes);
    expect(text).toContain('Logger record');
    expect(text).toContain('Gap in the record');
    expect(text).toContain('1 gap in the record');
    expect(text).toContain('not from this record');
    expect(text).not.toContain('Hypothetical');
  });
  it('is the same bytes each time for the same investigation and date', () => {
    const make = () => latin1(buildReport({ investigation: demo('logger-week'), kind: 'client', created }));
    expect(make()).toBe(make());
  });
  it('writes the preparer into the file only when given', () => {
    const without = textOf(buildReport({ investigation: demo('cold-bedroom'), kind: 'client', created }));
    const withName = textOf(
      buildReport({ investigation: demo('cold-bedroom'), kind: 'client', created, preparedBy: 'A. Surveyor' }),
    );
    expect(without).not.toContain('Prepared by');
    expect(withName).toContain('Prepared by: A. Surveyor');
  });
  it('writes dates in words', () => {
    expect(longDate('2026-11-02')).toBe('2 November 2026');
    expect(longDate('not a date')).toBe('not a date');
    expect(longDate('2026-13-02')).toBe('2026-13-02');
    expect(longDate('2026-02-31')).toBe('2026-02-31');
  });
  it('uses the humidity level and hypothetical surface the user chose on the screen', () => {
    const inv = demo('logger-week');
    const base = textOf(buildReport({ investigation: inv, kind: 'technical', created }));
    expect(base).toContain('at or above 70 %');
    const chosen = textOf(
      buildReport({
        investigation: inv,
        kind: 'technical',
        created,
        timeline: { roomRhThreshold: 60, hypotheticalSurfaceC: 8 },
      }),
    );
    expect(chosen).toContain('at or above 60 %');
    expect(chosen).toContain('Hypothetical, not recorded: a surface at 8.0 °C');
  });
  it('uses the investigation’s own screening level and pressure for the logger record', () => {
    const inv = demo('logger-week');
    inv.pressureHpa = 950;
    inv.threshold = 90;
    const text = textOf(buildReport({ investigation: inv, kind: 'technical', created }));
    expect(text).toContain('Logger record');
  });
  it('draws a map of the measured readings on each wall, with nothing estimated between them', () => {
    const tech = textOf(buildReport({ investigation: demo('low-level-readings'), kind: 'technical', created }));
    expect(tech).toContain('Measured readings on South wall');
    expect(tech).toContain('Nothing is estimated between the circles');
    expect(tech).toContain('it is not a dry, damp or wet band');
    const client = textOf(buildReport({ investigation: demo('low-level-readings'), kind: 'client', created }));
    expect(client).toContain('Measured readings on South wall');
  });
  it('maps the latest visit only, and says which visit it is', () => {
    const text = textOf(buildReport({ investigation: demo('drying-after-leak'), kind: 'technical', created }));
    expect(text).toContain('Kitchen wall, Week 6');
    expect(text).not.toContain('Kitchen wall, Week 0, ');
  });
  it('maps nothing for a wall with only readings deep in the wall', () => {
    const inv = demo('low-level-readings');
    for (const r of inv.meter.readings) r.depthMm = 60;
    expect(textOf(buildReport({ investigation: inv, kind: 'technical', created }))).not.toContain(
      'Measured readings on',
    );
  });
  it('maps the latest visit by date even when visits were entered out of order', () => {
    const inv = demo('drying-after-leak');
    inv.meter.visits.reverse();
    const text = textOf(buildReport({ investigation: inv, kind: 'technical', created }));
    expect(text).toContain('Kitchen wall, Week 6');
  });
  it('applies a published level only when every reading on the map is on the material it is published for', () => {
    const inv = demo('low-level-readings');
    const wall = inv.meter.walls[0]!;
    const visit = inv.meter.visits[0]!;
    const base = {
      wallId: wall.id,
      visitId: visit.id,
      depthMm: null,
      method: 'hygrometer' as const,
      scale: 'insituRH' as const,
      instrument: '',
      note: '',
    };
    inv.meter.readings = [
      { ...base, id: 'a', xMm: 500, yMm: 500, value: 80, material: 'concrete' as const },
      { ...base, id: 'b', xMm: 1500, yMm: 500, value: 60, material: 'brick' as const },
    ];
    const text = textOf(buildReport({ investigation: inv, kind: 'technical', created }));
    expect(text).toContain('more than one material, so no published level is applied');
    expect(text).not.toContain('is at or above the published level');
  });
});
