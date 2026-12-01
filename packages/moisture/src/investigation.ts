/**
 * The record of one inspection: what was measured and where. Every reading is optional. A blank reading is `null`,
 * never zero, and nothing downstream may treat it as a value.
 */
import type { HumiditySpec } from './psychrometrics';

export type HumidityKind = HumiditySpec['kind'];

/**
 * The units a humidity reading is entered in. Humidity ratio and specific humidity are entered in g/kg because that is
 * how instruments and charts show them; the calculations convert to kg/kg.
 */
export const HUMIDITY_KINDS: Array<{
  kind: HumidityKind;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}> = [
  { kind: 'relativeHumidity', label: 'Relative humidity', unit: '%', min: 0, max: 100, step: 0.5 },
  { kind: 'dewPoint', label: 'Dew point', unit: '°C', min: -40, max: 60, step: 0.1 },
  { kind: 'wetBulb', label: 'Wet-bulb temperature', unit: '°C', min: -40, max: 60, step: 0.1 },
  { kind: 'vapourPressure', label: 'Vapour pressure', unit: 'Pa', min: 0, max: 20000, step: 10 },
  { kind: 'humidityRatio', label: 'Humidity ratio', unit: 'g/kg', min: 0, max: 100, step: 0.1 },
  { kind: 'specificHumidity', label: 'Specific humidity', unit: 'g/kg', min: 0, max: 100, step: 0.1 },
  { kind: 'absoluteHumidity', label: 'Absolute humidity', unit: 'g/m³', min: 0, max: 150, step: 0.1 },
];

export interface AirReading {
  /** Dry-bulb air temperature, °C. */
  temperature: number | null;
  humidityKind: HumidityKind;
  /** In the unit for `humidityKind` (see HUMIDITY_KINDS). */
  humidity: number | null;
}

export type SurfaceKind =
  'externalWall' | 'externalCorner' | 'windowReveal' | 'internalWall' | 'ceiling' | 'floor' | 'custom';

export const SURFACE_KINDS: Array<{ kind: SurfaceKind; label: string }> = [
  { kind: 'externalWall', label: 'Main external wall' },
  { kind: 'externalCorner', label: 'External corner' },
  { kind: 'windowReveal', label: 'Window reveal' },
  { kind: 'internalWall', label: 'Internal wall' },
  { kind: 'ceiling', label: 'Ceiling' },
  { kind: 'floor', label: 'Floor' },
  { kind: 'custom', label: 'Other surface' },
];

export interface SurfaceReading {
  id: string;
  label: string;
  kind: SurfaceKind;
  /** Measured surface temperature, °C. */
  temperature: number | null;
  /** Where on the surface it was taken and how, free text. */
  note: string;
}

export interface Investigation {
  schema: 1;
  title: string;
  location: string;
  room: string;
  instrument: string;
  /** ISO date the readings were taken. */
  date: string;
  observations: string;
  /** Atmospheric pressure in hPa. Blank means standard pressure is assumed, and the page says so. */
  pressureHpa: number | null;
  inside: AirReading;
  outside: AirReading;
  surfaces: SurfaceReading[];
  /** The surface relative humidity used for screening, %. */
  threshold: number;
  /** True for the built-in examples, so they are always labelled as illustrative. */
  example: boolean;
}

export const blankAir = (): AirReading => ({ temperature: null, humidityKind: 'relativeHumidity', humidity: null });

export const defaultSurfaces = (): SurfaceReading[] =>
  SURFACE_KINDS.filter((s) => s.kind !== 'custom' && s.kind !== 'floor').map((s) => ({
    id: s.kind,
    label: s.label,
    kind: s.kind,
    temperature: null,
    note: '',
  }));

export const blankInvestigation = (): Investigation => ({
  schema: 1,
  title: '',
  location: '',
  room: '',
  instrument: '',
  date: '',
  observations: '',
  pressureHpa: null,
  inside: blankAir(),
  outside: blankAir(),
  surfaces: defaultSurfaces(),
  threshold: 80,
  example: false,
});

/** The most surfaces one investigation holds. The page stops adding at this number, and the parser accepts as many. */
export const MAX_SURFACES = 40;

const isNumberOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));
const isString = (v: unknown): v is string => typeof v === 'string';

function parseAir(v: unknown): AirReading | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Record<string, unknown>;
  if (!isNumberOrNull(a.temperature) || !isNumberOrNull(a.humidity) || !isString(a.humidityKind)) return null;
  if (!HUMIDITY_KINDS.some((k) => k.kind === a.humidityKind)) return null;
  return { temperature: a.temperature, humidityKind: a.humidityKind as HumidityKind, humidity: a.humidity };
}

/** Reads an investigation from JSON that came from outside (a file, local storage). Anything malformed is refused whole. */
export function parseInvestigation(json: string): { ok: true; value: Investigation } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'That is not a valid investigation file.' };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'That is not a valid investigation file.' };
  const r = raw as Record<string, unknown>;
  if (r.schema !== 1) return { ok: false, error: 'That file is from a version of the tool this page does not know.' };
  const inside = parseAir(r.inside);
  const outside = parseAir(r.outside);
  if (!inside || !outside) return { ok: false, error: 'The air readings in that file are not valid.' };
  if (!Array.isArray(r.surfaces) || r.surfaces.length > MAX_SURFACES)
    return { ok: false, error: 'The surfaces in that file are not valid.' };
  const surfaces: SurfaceReading[] = [];
  for (const s of r.surfaces) {
    if (!s || typeof s !== 'object') return { ok: false, error: 'The surfaces in that file are not valid.' };
    const o = s as Record<string, unknown>;
    if (!isString(o.id) || !isString(o.label) || !isString(o.kind) || !isNumberOrNull(o.temperature))
      return { ok: false, error: 'The surfaces in that file are not valid.' };
    if (!SURFACE_KINDS.some((k) => k.kind === o.kind))
      return { ok: false, error: 'The surfaces in that file are not valid.' };
    // Two surfaces with the same id would collide on screen, so a repeat gets a suffix.
    let id = o.id.slice(0, 60);
    for (let n = 2; surfaces.some((x) => x.id === id); n++) id = `${o.id.slice(0, 54)}-${n}`;
    surfaces.push({
      id,
      label: o.label.slice(0, 80),
      kind: o.kind as SurfaceKind,
      temperature: o.temperature,
      note: isString(o.note) ? o.note.slice(0, 500) : '',
    });
  }
  const text = (key: string, max: number) => (isString(r[key]) ? (r[key] as string).slice(0, max) : '');
  const threshold = typeof r.threshold === 'number' && r.threshold > 0 && r.threshold <= 100 ? r.threshold : 80;
  const pressure = isNumberOrNull(r.pressureHpa) ? r.pressureHpa : null;
  return {
    ok: true,
    value: {
      schema: 1,
      title: text('title', 120),
      location: text('location', 200),
      room: text('room', 120),
      instrument: text('instrument', 120),
      date: text('date', 20),
      observations: text('observations', 4000),
      pressureHpa: pressure,
      inside,
      outside,
      surfaces,
      threshold,
      example: r.example === true,
    },
  };
}

export const serialiseInvestigation = (inv: Investigation): string => JSON.stringify(inv, null, 2);

/** The raw readings as CSV, for a spreadsheet. Blank readings are blank cells. */
export function readingsToCsv(inv: Investigation): string {
  const cell = (v: string | number | null) => {
    if (v === null) return '';
    let s = String(v);
    // A text cell that starts like a formula could run in a spreadsheet, so it is marked as text. Numbers are left alone.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const kind = (k: HumidityKind) => HUMIDITY_KINDS.find((x) => x.kind === k)!;
  const rows: Array<Array<string | number | null>> = [['Group', 'Item', 'Value', 'Unit']];
  for (const [group, air] of [
    ['Inside air', inv.inside],
    ['Outside air', inv.outside],
  ] as const) {
    rows.push([group, 'Air temperature', air.temperature, '°C']);
    rows.push([group, kind(air.humidityKind).label, air.humidity, kind(air.humidityKind).unit]);
  }
  rows.push(['Conditions', 'Atmospheric pressure', inv.pressureHpa, 'hPa']);
  for (const s of inv.surfaces) rows.push(['Surface', s.label, s.temperature, '°C']);
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
