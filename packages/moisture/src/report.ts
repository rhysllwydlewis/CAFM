/**
 * The written reports: a technical report for the surveyor's file and a plain report for the client. Both are made
 * from the same investigation and the same calculations as the screen, so a number in the report is the number that was
 * on the screen. Nothing here decides anything: the evidence wording comes from interpret() and the meter rules.
 */
import { derive, type Derived } from './derive';
import { explanations as explain } from './explain';
import { clock, fixed } from './format';
import { HUMIDITY_KINDS, type Investigation } from './investigation';
import { interpret, STATUS_LABELS, type Assessment } from './interpret';
import { interpretReading, screeningFor, SCALES } from './meter';
import { PdfBuilder, jpegFromDataUrl, type ChartSeries, type PdfChart, type RGB } from './pdf';
import {
  analyseTimeline,
  defaultTimelineOptions,
  describeTimeline,
  splitAtGaps,
  type TimelineOptions,
} from './timeline';
import { TIME_BASES } from './timezone';
import { OBSERVATIONS, seriesKey, seriesOf, usableReadings } from './wall';

export type ReportKind = 'technical' | 'client';

export interface ReportInput {
  investigation: Investigation;
  /** Photographs by wall id, as JPEG data URLs. */
  photos?: Record<string, string>;
  kind: ReportKind;
  /** Who prepared it, if they want it on the report. */
  preparedBy?: string;
  created?: Date;
  timeline?: Partial<TimelineOptions>;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-11-02" as "2 November 2026". Anything else is shown as it was written. */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  const real = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  // A date that does not exist (31 February) is shown as it was written, not as a date it is not.
  return month && real.getUTCDate() === Number(m[3]) ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

const PAIRS: Array<[string, string]> = [
  ['Temperature', 'dryBulb'],
  ['Relative humidity', 'relativeHumidity'],
  ['Dew point', 'dewPoint'],
  ['Wet-bulb temperature', 'wetBulb'],
  ['Water in the air (absolute humidity)', 'absoluteHumidity'],
  ['Most the air could hold at this temperature', 'saturationAbsoluteHumidity'],
  ['Humidity ratio', 'humidityRatio'],
  ['Vapour pressure', 'vapourPressure'],
  ['Enthalpy', 'enthalpy'],
];

function airCell(a: NonNullable<Extract<Derived['inside'], { status: 'ok' }>['value']>, key: string): string {
  switch (key) {
    case 'dryBulb':
      return `${fixed(a.dryBulb, 1)} °C`;
    case 'relativeHumidity':
      return `${fixed(a.relativeHumidity, 0)} %`;
    case 'dewPoint':
      return `${fixed(a.dewPoint, 1)} °C`;
    case 'wetBulb':
      return `${fixed(a.wetBulb, 1)} °C`;
    case 'absoluteHumidity':
      return `${fixed(a.absoluteHumidity, 1)} g/m³`;
    case 'saturationAbsoluteHumidity':
      return `${fixed(a.saturationAbsoluteHumidity, 1)} g/m³`;
    case 'humidityRatio':
      return `${fixed(a.humidityRatio * 1000, 1)} g/kg`;
    case 'vapourPressure':
      return `${fixed(a.vapourPressure, 0)} Pa`;
    case 'enthalpy':
      return `${fixed(a.enthalpy, 1)} kJ/kg`;
    default:
      return '';
  }
}

const BLUE: RGB = [0.05, 0.4, 0.5];
const ORANGE: RGB = [0.75, 0.45, 0.05];
const RED: RGB = [0.7, 0.2, 0.1];
const GREY: RGB = [0.3, 0.3, 0.35];

/** Points for a chart with a break wherever the channel has a gap, thinned to a size a page can show. */
function seriesFor(
  channel: { label: string; points: Array<[number, number]> },
  style: Omit<ChartSeries, 'points' | 'label'>,
  label = channel.label,
): ChartSeries {
  const runs = splitAtGaps(channel.points);
  const budget = Math.max(2, Math.floor(500 / Math.max(1, runs.length)));
  const points: ChartSeries['points'] = [];
  runs.forEach((run, i) => {
    const step = Math.max(1, Math.ceil(run.length / budget));
    run.forEach((p, k) => {
      if (k % step === 0 || k === run.length - 1) points.push(p);
    });
    if (i < runs.length - 1) points.push(null);
  });
  return { label, points, ...style };
}

function loggerCharts(inv: Investigation, options: TimelineOptions): { charts: PdfChart[]; lines: string[] } | null {
  const tl = analyseTimeline(inv.logger, options);
  if (!tl) return null;
  const gaps = tl.gaps;
  const bands = [...gaps.map((g) => ({ start: g.start, end: g.end, kind: 'gap' as const }))];
  const channels = inv.logger.channels;
  const dashes: Array<number[] | undefined> = [undefined, [4, 2], [1.5, 2], [6, 2, 1.5, 2]];
  const colours = [BLUE, ORANGE, RED, GREY];
  const pick = (roles: string[]) => channels.filter((c) => roles.includes(c.role));
  const charts: PdfChart[] = [];
  const temps = [...pick(['insideTemperature']), ...pick(['outsideTemperature']), ...pick(['surfaceTemperature'])];
  if (temps.length) {
    charts.push({
      title: 'Temperatures',
      unit: '°C',
      series: temps.map((c, i) =>
        seriesFor(c, { colour: colours[i % colours.length]!, dash: dashes[i % dashes.length] }),
      ),
      bands,
      formatX: (v: number) => clock(v, tl.timeBasis),
      summary: `Temperatures from ${clock(tl.start, tl.timeBasis)} to ${clock(tl.end, tl.timeBasis)}. Hatched bands are gaps in the record; lines stop at a gap.`,
    });
  }
  const humid = [...pick(['insideHumidity']), ...pick(['outsideHumidity'])];
  if (humid.length) {
    charts.push({
      title: 'Relative humidity',
      unit: '%',
      series: humid.map((c, i) =>
        seriesFor(c, { colour: colours[i % colours.length]!, dash: dashes[i % dashes.length] }),
      ),
      bands,
      level: { value: options.roomRhThreshold, label: `Level counted: ${fixed(options.roomRhThreshold, 0)} %` },
      formatX: (v: number) => clock(v, tl.timeBasis),
      summary: 'Relative humidity of the air. The dashed level is one chosen for counting time, not a standard.',
    });
  }
  return { charts, lines: describeTimeline(tl, options) };
}

function evidence(pdf: PdfBuilder, a: Assessment, kind: ReportKind) {
  pdf.heading(a.title, 3);
  pdf.labelled(`${STATUS_LABELS[a.status]}.`, a.summary);
  if (kind === 'client') {
    if (a.next.length) {
      pdf.paragraph('What would help find out more:', { gap: 2 });
      pdf.bullets(a.next);
    }
    return;
  }
  const list = (title: string, items: string[]) => {
    if (!items.length) return;
    pdf.paragraph(title, { gap: 2, colour: [0.36, 0.4, 0.45] });
    pdf.bullets(items);
  };
  list('Supports', a.supports);
  list('Against, or not supported', a.against);
  list('Cannot be concluded from these readings', a.cannotConclude);
  list('Next steps', a.next);
}

const PETROL: RGB = [0.31, 0.6, 0.65];
const AMBER_RGB: RGB = [0.79, 0.52, 0.06];
const RED_RGB: RGB = [0.82, 0.24, 0.24];
const GREEN_RGB: RGB = [0.12, 0.56, 0.33];
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The same colouring as the wall map on screen: readings compared with each other, or split at a published level. */
function readingRgb(value: number, min: number, max: number, screening: number | null): RGB {
  if (screening !== null) return value >= screening ? RED_RGB : GREEN_RGB;
  const p = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0.5;
  return p < 0.5 ? mixRgb(PETROL, AMBER_RGB, p * 2) : mixRgb(AMBER_RGB, RED_RGB, (p - 0.5) * 2);
}

const SURFACE_READING_MM = 30;
const MAX_MAPS_PER_WALL = 3;

/** One map for each series on a wall, at the latest visit that has surface readings of it. */
function wallMaps(inv: Investigation, wallId: string) {
  const m = inv.meter;
  const wall = m.walls.find((w) => w.id === wallId);
  if (!wall) return [];
  const all = usableReadings(m).filter((r) => r.wallId === wallId && (r.depthMm ?? 0) <= SURFACE_READING_MM);
  const maps: Array<{
    widthMm: number;
    heightMm: number;
    points: Array<{ xMm: number; yMm: number; label: string; colour: RGB }>;
    caption: string;
  }> = [];
  for (const series of seriesOf(all).slice(0, MAX_MAPS_PER_WALL)) {
    const ofSeries = all.filter((r) => seriesKey(r) === series.key);
    // The latest by date, the same order the interpretation uses, whatever order the visits were entered in.
    const visit = [...m.visits]
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
      .reverse()
      .find((v) => ofSeries.some((r) => r.visitId === v.id));
    if (!visit) continue;
    const now = ofSeries.filter((r) => r.visitId === visit.id);
    const values = ofSeries.map((r) => r.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    // A published level applies to a material, so it is used only when every reading on the map is on that one material.
    const materials = new Set(now.map((r) => r.material));
    const screening = materials.size === 1 ? (screeningFor(series.scale, [...materials][0]!)?.level ?? null) : null;
    const scale = SCALES.find((s) => s.id === series.scale);
    maps.push({
      widthMm: wall.widthMm,
      heightMm: wall.heightMm,
      points: now.map((r) => ({
        xMm: r.xMm,
        yMm: r.yMm,
        label: fixed(r.value, Math.abs(r.value) >= 100 ? 0 : 1).replace(/\.0$/, ''),
        colour: readingRgb(r.value, min, max, screening),
      })),
      caption:
        `Measured readings on ${wall.name}, ${visit.label}, ${scale?.label ?? series.scale}, drawn where they were taken. ` +
        (screening !== null
          ? `Red is at or above the published level for this quantity (${screening} ${scale?.unit ?? ''}), green is below it. `
          : `Colour compares these readings with each other, from the lowest (petrol) to the highest (red) on this wall and scale: it is not a dry, damp or wet band. ${materials.size > 1 ? 'The readings are on more than one material, so no published level is applied. ' : ''}`) +
        'Nothing is estimated between the circles.',
    });
  }
  return maps;
}

/** Builds the report and returns the PDF file's bytes. */
export function buildReport(input: ReportInput): Uint8Array {
  const inv = input.investigation;
  const kind = input.kind;
  const technical = kind === 'technical';
  const d = derive(inv);
  // The pressure and screening level are the investigation's own, as on the screen, unless the caller says otherwise.
  const options = {
    ...defaultTimelineOptions(),
    pressurePa: d.pressure.pascals,
    surfaceThreshold: inv.threshold,
    ...input.timeline,
  };
  const assessments = interpret(inv, d);
  const notes = explain(inv, d);
  const heading =
    inv.title || (technical ? 'Moisture investigation: technical report' : 'Moisture investigation summary');
  const pdf = new PdfBuilder({
    title: heading,
    subject: technical ? 'Technical moisture investigation report' : 'Moisture investigation summary for the client',
    ...(input.preparedBy ? { author: input.preparedBy } : {}),
    footer: `${technical ? 'Technical report' : 'Client summary'}${inv.example ? ' · illustrative example, not a real building' : ''} · FM Stead building moisture visualiser`,
    ...(input.created ? { created: input.created } : {}),
  });

  const where = [inv.location, inv.room, inv.date ? longDate(inv.date) : ''].filter(Boolean).join(' · ');
  pdf.title(heading, where || undefined);
  const meta = [
    inv.instrument ? `Instrument: ${inv.instrument}` : '',
    input.preparedBy ? `Prepared by: ${input.preparedBy}` : '',
    `Report: ${technical ? 'technical' : 'summary for the client'}`,
  ].filter(Boolean);
  pdf.paragraph(meta.join(' · '), { size: 9.5, colour: [0.36, 0.4, 0.45] });
  if (inv.example)
    pdf.note(
      'These readings are made up to show what the tool can do. They are not a real building.',
      'Illustrative example.',
    );

  // ---- readings and what they give ----
  pdf.heading('Readings');
  const kindOf = (k: string) => HUMIDITY_KINDS.find((x) => x.kind === k)!;
  const air = (a: Investigation['inside']) =>
    a.temperature === null && a.humidity === null
      ? 'No reading'
      : `${a.temperature === null ? 'no temperature' : `${fixed(a.temperature, 1)} °C`}, ${a.humidity === null ? 'no humidity' : `${a.humidity} ${kindOf(a.humidityKind).unit} ${kindOf(a.humidityKind).label.toLowerCase()}`}`;
  const readingRows: string[][] = [
    ['Inside air', air(inv.inside)],
    ['Outside air', air(inv.outside)],
    [
      'Atmospheric pressure',
      inv.pressureHpa === null ? 'Not entered: standard pressure (1,013.25 hPa) assumed' : `${inv.pressureHpa} hPa`,
    ],
    ...inv.surfaces.filter((s) => s.temperature !== null).map((s) => [s.label, `${fixed(s.temperature!, 1)} °C`]),
  ];
  pdf.table(['What', 'Reading'], readingRows, [2, 5]);
  for (const p of d.problems) pdf.note(p, 'Not used.');

  if (technical && (d.inside.status === 'ok' || d.outside.status === 'ok')) {
    pdf.heading('The air, calculated from the readings', 2);
    const cols = [
      ...(d.inside.status === 'ok' ? [['Inside', d.inside.value] as const] : []),
      ...(d.outside.status === 'ok' ? [['Outside', d.outside.value] as const] : []),
    ];
    pdf.table(
      ['Quantity', ...cols.map((c) => c[0])],
      PAIRS.map(([label, key]) => [label, ...cols.map((c) => airCell(c[1], key))]),
      [3, ...cols.map(() => 2)],
    );
    pdf.paragraph(
      `Calculated with the ASHRAE Handbook, Fundamentals, chapter 1 equations (Hyland and Wexler saturation pressure) at ${fixed(d.pressure.pascals / 100, 2)} hPa${d.pressure.assumed ? ' (assumed: no pressure was entered)' : ''}. Humidity is against liquid water.`,
      { size: 9, colour: [0.36, 0.4, 0.45] },
    );
  }

  const measured = d.surfaces.filter((s) => s.analysis.status === 'ok');
  if (measured.length) {
    pdf.heading(technical ? 'Surfaces against the dew point' : 'What the surfaces are doing', 2);
    pdf.table(
      technical
        ? ['Surface', 'Temperature', 'Surface humidity', 'Against the dew point', 'fRsi']
        : ['Surface', 'Temperature', 'Surface humidity', 'Against the dew point'],
      measured.map((s) => {
        const a = (s.analysis as Extract<typeof s.analysis, { status: 'ok' }>).value;
        const row = [
          s.surface.label,
          `${fixed(a.surfaceTemperature, 1)} °C`,
          a.surfaceRelativeHumidity > 100 ? 'above 100 %' : `${fixed(a.surfaceRelativeHumidity, 0)} %`,
          a.belowDewPoint
            ? `${fixed(Math.abs(a.marginToDewPoint), 1)} K below: condensation possible`
            : `${fixed(a.marginToDewPoint, 1)} K above`,
        ];
        if (technical)
          row.push(
            s.factor.status === 'ok'
              ? `${fixed(s.factor.value.value, 2)}${s.factor.value.reliable ? '' : ' (not reliable: too little temperature difference)'}`
              : 'not available',
          );
        return row;
      }),
      technical ? [3, 2, 2, 4, 2] : [3, 2, 2, 4],
    );
    pdf.paragraph(
      `Surface humidity is the humidity of the room air cooled to the surface temperature (the BS EN ISO 13788 screening approach), not a measurement at the surface. The screening level used is ${fixed(inv.threshold, 0)} %. Condensation conditions are not the same as water having formed.`,
      { size: 9, colour: [0.36, 0.4, 0.45] },
    );
  }

  if (d.excess.status === 'ok') {
    pdf.paragraph(
      `Moisture excess (inside minus outside water in the air): ${fixed(d.excess.value, 1)} g/m³. This is a snapshot, not a moisture load.`,
    );
  }
  if (technical && d.ventilation.status === 'ok') {
    pdf.paragraph(
      d.ventilation.value === 'dries'
        ? 'Ventilating with the outside air would take water out of the room at the time of the readings.'
        : d.ventilation.value === 'adds'
          ? 'Ventilating with the outside air would bring water into the room at the time of the readings.'
          : 'The outside and inside air hold about the same water, so ventilating would change the moisture in the room very little at the time of the readings.',
    );
  }

  // ---- what it means ----
  const wanted = technical
    ? notes
    : notes.filter((e) =>
        ['dewPoint', 'relativeHumidity', 'absoluteHumidity', 'surfaceRelativeHumidity', 'moistureExcess'].includes(
          e.id,
        ),
      );
  if (wanted.length) {
    pdf.heading(technical ? 'What each value means' : 'What the readings mean');
    for (const e of wanted) pdf.labelled(`${e.title}: ${e.value}.`, technical ? e.technical : e.client);
  }

  if (assessments.length) {
    pdf.heading(technical ? 'Evidence and interpretation' : 'What could be going on');
    pdf.paragraph(
      'Each statement says what the readings show, what they do not, and what would help find out more. None is a diagnosis, and none assigns a cause to anyone.',
      { colour: [0.36, 0.4, 0.45] },
    );
    for (const a of assessments) evidence(pdf, a, kind);
  }

  // ---- meter readings ----
  const m = inv.meter;
  if (m.readings.length) {
    pdf.heading('Moisture meter readings');
    pdf.paragraph(
      'Each reading is on its own scale and is not comparable with a reading on another scale. A reading on a meter scale is an indication, not a moisture content, unless the scale is one.',
    );
    for (const wall of m.walls) {
      const readings = m.readings.filter((r) => r.wallId === wall.id);
      if (!readings.length) continue;
      pdf.heading(`${wall.name} (${wall.widthMm} mm by ${wall.heightMm} mm)`, 3);
      const photo = input.photos?.[wall.id];
      if (photo) {
        const ok = pdf.image(
          jpegFromDataUrl(photo),
          `Photograph of ${wall.name}. It is a photograph, not a thermal or moisture image.`,
        );
        if (!ok)
          pdf.paragraph('A photograph is held for this wall, but it could not be placed in the report.', { size: 9 });
      }
      const rows = readings.slice(0, 150).map((r) => {
        const scale = SCALES.find((s) => s.id === r.scale);
        const meaning = technical ? interpretReading(r) : null;
        return [
          m.visits.find((v) => v.id === r.visitId)?.label ?? '',
          `${r.xMm} mm along, ${r.yMm} mm up`,
          r.depthMm === null ? 'Surface' : `${r.depthMm} mm deep`,
          scale?.label ?? r.scale,
          `${r.value} ${scale?.unit ?? ''}`,
          ...(technical ? [meaning!.screening ? meaning!.summary : 'Comparative only'] : []),
        ];
      });
      pdf.table(
        technical
          ? ['Visit', 'Place', 'Depth', 'Scale', 'Reading', 'What it is']
          : ['Visit', 'Place', 'Depth', 'Scale', 'Reading'],
        rows,
        technical ? [2, 3, 2, 3, 2, 4] : [2, 3, 2, 3, 2],
      );
      for (const map of wallMaps(inv, wall.id)) pdf.wallMap(map);
      if (readings.length > 150)
        pdf.paragraph(
          `The first 150 of ${readings.length} readings on this wall are listed. The full set is in the raw data export.`,
          {
            size: 9,
          },
        );
    }
    const seen = OBSERVATIONS.filter((o) => m.observations[o.key] !== null);
    if (seen.length) {
      pdf.heading('Observations at the wall', 3);
      pdf.table(
        ['Observation', 'Recorded'],
        seen.map((o) => [o.label, m.observations[o.key] ? 'Yes' : 'No']),
        [6, 1],
      );
    }
  }

  // ---- logger ----
  const logger = loggerCharts(inv, options);
  if (logger) {
    pdf.heading('Logger record');
    pdf.paragraph(
      `${inv.logger.source ? `From ${inv.logger.source}. ` : ''}${TIME_BASES.find((b) => b.basis === (inv.logger.timeBasis ?? 'asWritten'))!.note} Gaps are not filled and are not counted as time.`,
    );
    if (technical || logger.lines.length) pdf.bullets(logger.lines);
    pdf.paragraph(
      'The evidence statements earlier in this report are from the readings entered in the investigation, not from this record.',
      { size: 9, colour: [0.36, 0.4, 0.45] },
    );
    for (const c of logger.charts) pdf.chart(c);
  }

  if (inv.observations) {
    pdf.heading(technical ? 'Observations' : 'What was seen');
    pdf.paragraph(inv.observations);
  }

  pdf.heading('Limits of this report');
  pdf.paragraph(
    'This report is calculated from the readings entered, at the time they were taken. It is not a diagnosis, and a single set of readings does not show how conditions vary through the day or the year. Surface humidity is the humidity of the room air cooled to the surface temperature, not a measurement at the surface. A moisture meter reading on a masonry wall is an indication on that meter’s scale, not a percentage of water, unless it is a method such as a calcium carbide or gravimetric test. Calculations follow the ASHRAE Handbook, Fundamentals, chapter 1 and the screening method of BS EN ISO 13788; check the current edition of each before relying on a figure in a formal report.',
  );
  if (technical && logger)
    pdf.paragraph('Logger durations count recorded time only, and a gap is never filled.', {
      size: 9,
      colour: [0.36, 0.4, 0.45],
    });
  pdf.paragraph(
    'Produced with the FM Stead building moisture visualiser. The readings were processed in the browser and were not uploaded.',
    {
      size: 9,
      colour: [0.36, 0.4, 0.45],
    },
  );
  return pdf.finish();
}
