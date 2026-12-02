/**
 * The record of one inspection: what was measured and where. Every reading is optional. A blank reading is `null`,
 * never zero, and nothing downstream may treat it as a value.
 */
import { MATERIALS, type MaterialId } from './materials';
import {
  CHANNEL_ROLES,
  MAX_CHANNELS,
  MAX_POINTS_PER_CHANNEL,
  MAX_TOTAL_POINTS,
  emptyLogger,
  isValidReading,
  type Channel,
  type LoggerData,
} from './logger';
import { isTimeBasis } from './timezone';
import { METHODS, SCALES, checkReading, type MeterMethod, type MeterReading, type ScaleId } from './meter';
import type { HumiditySpec } from './psychrometrics';
import {
  MAX_READINGS,
  MAX_VISITS,
  MAX_WALLS,
  OBSERVATIONS,
  blankObservations,
  emptyMeter,
  type MeterData,
} from './wall';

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
  /** Moisture meter readings, the walls and visits they were taken on, and what was observed. */
  meter: MeterData;
  /** Environmental logger readings over time, if a file was imported. */
  logger: LoggerData;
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
  meter: emptyMeter(),
  logger: emptyLogger(),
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

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads the moisture meter part of a record. It is optional: a file from before it existed has none. */
function parseMeter(v: unknown): { ok: true; value: MeterData } | { ok: false; error: string } {
  const bad = { ok: false as const, error: 'The moisture meter readings in that file are not valid.' };
  if (v === undefined || v === null) return { ok: true, value: emptyMeter() };
  if (!isObject(v)) return bad;
  const walls = v.walls ?? [];
  const visits = v.visits ?? [];
  const readings = v.readings ?? [];
  if (!Array.isArray(walls) || !Array.isArray(visits) || !Array.isArray(readings)) return bad;
  if (walls.length > MAX_WALLS || visits.length > MAX_VISITS || readings.length > MAX_READINGS) return bad;
  const out = emptyMeter();
  const ids = new Set<string>();
  const unique = (id: string) => {
    let next = id.slice(0, 60);
    for (let n = 2; ids.has(next); n++) next = `${id.slice(0, 54)}-${n}`;
    ids.add(next);
    return next;
  };
  const num = (x: unknown, min: number, max: number) =>
    typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null;
  for (const w of walls) {
    if (!isObject(w) || !isString(w.id) || !isString(w.name)) return bad;
    const widthMm = num(w.widthMm, 100, 30000);
    const heightMm = num(w.heightMm, 100, 30000);
    if (widthMm === null || heightMm === null) return bad;
    out.walls.push({
      id: w.id.slice(0, 60),
      name: w.name.slice(0, 80),
      widthMm,
      heightMm,
      hasPhoto: w.hasPhoto === true,
    });
  }
  if (new Set(out.walls.map((w) => w.id)).size !== out.walls.length) return bad;
  for (const x of visits) {
    if (!isObject(x) || !isString(x.id) || !isString(x.label)) return bad;
    out.visits.push({
      id: x.id.slice(0, 60),
      label: x.label.slice(0, 80),
      date: isString(x.date) ? x.date.slice(0, 20) : '',
    });
  }
  if (new Set(out.visits.map((x) => x.id)).size !== out.visits.length) return bad;
  for (const r of readings) {
    if (!isObject(r) || !isString(r.id) || !isString(r.wallId) || !isString(r.visitId)) return bad;
    if (
      !METHODS.some((m) => m.id === r.method) ||
      !SCALES.some((s) => s.id === r.scale) ||
      !MATERIALS.some((m) => m.id === r.material)
    )
      return bad;
    const reading: MeterReading = {
      id: unique(r.id),
      wallId: r.wallId.slice(0, 60),
      visitId: r.visitId.slice(0, 60),
      xMm: typeof r.xMm === 'number' ? r.xMm : Number.NaN,
      yMm: typeof r.yMm === 'number' ? r.yMm : Number.NaN,
      depthMm:
        r.depthMm === null || r.depthMm === undefined ? null : typeof r.depthMm === 'number' ? r.depthMm : Number.NaN,
      method: r.method as MeterMethod,
      scale: r.scale as ScaleId,
      value: typeof r.value === 'number' ? r.value : Number.NaN,
      material: r.material as MaterialId,
      instrument: isString(r.instrument) ? r.instrument.slice(0, 120) : '',
      note: isString(r.note) ? r.note.slice(0, 300) : '',
    };
    if (checkReading(reading) !== null) return bad;
    out.readings.push(reading);
  }
  if (isObject(v.observations)) {
    const o = blankObservations();
    for (const { key } of OBSERVATIONS) {
      const x = (v.observations as Record<string, unknown>)[key];
      if (x === true || x === false || x === null) o[key] = x;
    }
    out.observations = o;
  }
  return { ok: true, value: out };
}

/** Reads the logger part of a record. It is optional, and each series must be in time order. */
function parseLogger(v: unknown): { ok: true; value: LoggerData } | { ok: false; error: string } {
  const bad = { ok: false as const, error: 'The logger readings in that file are not valid.' };
  if (v === undefined || v === null) return { ok: true, value: emptyLogger() };
  if (!isObject(v) || !Array.isArray(v.channels) || v.channels.length > MAX_CHANNELS) return bad;
  const channels: Channel[] = [];
  let total = 0;
  for (const c of v.channels) {
    if (
      !isObject(c) ||
      !isString(c.id) ||
      !isString(c.label) ||
      !CHANNEL_ROLES.some((r) => r.role === c.role) ||
      !Array.isArray(c.points)
    )
      return bad;
    if (c.points.length > MAX_POINTS_PER_CHANNEL) return bad;
    const points: Array<[number, number]> = [];
    let last = Number.NEGATIVE_INFINITY;
    for (const p of c.points) {
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        typeof p[0] !== 'number' ||
        typeof p[1] !== 'number' ||
        !Number.isFinite(p[0]) ||
        !Number.isFinite(p[1]) ||
        p[0] <= last ||
        !isValidReading(c.role as Channel['role'], p[1])
      )
        return bad;
      last = p[0];
      points.push([p[0], p[1]]);
    }
    total += points.length;
    const kind = SURFACE_KINDS.some((k) => k.kind === c.surfaceKind) ? (c.surfaceKind as SurfaceKind) : undefined;
    channels.push({
      id: c.id.slice(0, 60),
      label: c.label.slice(0, 80),
      role: c.role as Channel['role'],
      ...(kind ? { surfaceKind: kind } : {}),
      points,
    });
  }
  if (total > MAX_TOTAL_POINTS || new Set(channels.map((c) => c.id)).size !== channels.length) return bad;
  const timeBasis = isTimeBasis(v.timeBasis) ? v.timeBasis : undefined;
  return {
    ok: true,
    value: { source: isString(v.source) ? v.source.slice(0, 120) : '', channels, ...(timeBasis ? { timeBasis } : {}) },
  };
}

/** The photographs in an exported file, by wall id. They are held apart from the record, and only images are accepted. */
export function extractPhotos(json: string): Record<string, string> {
  try {
    const raw = JSON.parse(json) as { photos?: unknown };
    if (!isObject(raw.photos)) return {};
    const out: Record<string, string> = {};
    for (const [id, value] of Object.entries(raw.photos)) {
      if (
        typeof value === 'string' &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) &&
        value.length < 3_500_000
      )
        out[id.slice(0, 60)] = value;
    }
    return out;
  } catch {
    return {};
  }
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
  const meter = parseMeter(r.meter);
  if (!meter.ok) return meter;
  const logger = parseLogger(r.logger);
  if (!logger.ok) return logger;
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
      meter: meter.value,
      logger: logger.value,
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
  const wall = (id: string) => inv.meter.walls.find((w) => w.id === id)?.name ?? id;
  const visit = (id: string) => inv.meter.visits.find((v) => v.id === id);
  for (const r of inv.meter.readings) {
    const v = visit(r.visitId);
    const where = `${wall(r.wallId)}, ${v?.date || v?.label || r.visitId}, ${r.xMm} mm along, ${r.yMm} mm up, ${r.depthMm === null ? 'surface' : `${r.depthMm} mm deep`}, ${r.method}${r.instrument ? `, ${r.instrument}` : ''}`;
    rows.push(['Meter reading', where, r.value, SCALES.find((s) => s.id === r.scale)?.unit ?? r.scale]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
