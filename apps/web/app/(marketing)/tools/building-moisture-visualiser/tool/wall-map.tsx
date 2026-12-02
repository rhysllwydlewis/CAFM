'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  compareVisits,
  depthSets,
  fixed,
  horizontalProfile,
  interpolate,
  interpretReading,
  methodProfile,
  scaleProfile,
  screeningFor,
  seriesKey,
  seriesOf,
  usableReadings,
  type Investigation,
  type MaterialId,
  type MeterReading,
} from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Badge, NumField, scrollable } from './fields';
import type { MeterUi } from './meter-panel';
import { newId, resizeImage } from './photo-store';
import { readingColour } from './scales';
import styles from '../tool.module.css';

const SURFACE_MM = 30;
const W = 1000;

type DepthMode = 'surface' | 'deep' | 'all';

/**
 * Eases between two sets of readings when the visit, comparison, scale or depth shown changes. Progress is kept with the
 * key it belongs to, so the first render after a change starts at the beginning rather than showing the end of the last one.
 */
function useVisitTransition(key: string): number {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ key, p: 1 });
  useEffect(() => {
    if (reduced) {
      setState({ key, p: 1 });
      return;
    }
    const start = performance.now();
    let frame = 0;
    setState({ key, p: 0 });
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 700));
      setState({ key, p: 1 - (1 - t) ** 3 });
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [key, reduced]);
  return state.key === key ? state.p : reduced ? 1 : 0;
}

const SERIES_COLOURS = ['var(--petrol-200)', 'var(--amber-500)', 'var(--green-500)', 'var(--graphite-100)'];

/** Evenly spaced tick values from `from` to `to`, rounded to whole numbers. */
const ticksBetween = (from: number, to: number, n = 4) =>
  Array.from({ length: n + 1 }, (_, i) => Math.round(from + ((to - from) * i) / n));

function ProfileChart({
  title,
  series,
  vertical,
  extent,
  min,
  max,
  unit,
}: {
  title: string;
  /** One line for each column of readings, or a single line along the wall. */
  series: Array<{ label: string; points: Array<{ pos: number; value: number }> }>;
  vertical: boolean;
  extent: number;
  min: number;
  max: number;
  unit: string;
}) {
  const w = 360;
  const h = 260;
  const pad = 44;
  const span = max > min ? max - min : 1;
  const vx = (v: number) => pad + ((v - min) / span) * (w - pad - 12);
  const px = (p: number) => pad + (p / extent) * (w - pad - 12);
  const py = (p: number) => h - pad - (p / extent) * (h - pad - 12);
  const vy = (v: number) => h - pad - ((v - min) / span) * (h - pad - 12);
  const pos = (p: { pos: number; value: number }) =>
    vertical ? { x: vx(p.value), y: py(p.pos) } : { x: px(p.pos), y: vy(p.value) };
  const readingTicks = ticksBetween(min, max);
  const placeTicks = ticksBetween(0, extent).map((t) => Math.round(t / 50) * 50);
  const all = series.flatMap((s) => s.points);
  const colour = (i: number) => SERIES_COLOURS[i % SERIES_COLOURS.length]!;
  return (
    <figure className={styles.profile}>
      <figcaption>{title}</figcaption>
      <svg
        data-image={title}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${title}: ${all.map((p) => `${fixed(p.value, 0)} at ${fixed(p.pos, 0)} millimetres`).join(', ') || 'no readings'}`}
      >
        <rect width={w} height={h} className={styles.chartBg} />
        {/* Gridlines, so a reading can be traced to its value and its place. */}
        {(vertical ? readingTicks : placeTicks).map((t, i) => (
          <line
            key={`gx${i}`}
            x1={vertical ? vx(t) : px(t)}
            x2={vertical ? vx(t) : px(t)}
            y1="8"
            y2={h - pad}
            className={styles.gridLine}
          />
        ))}
        {(vertical ? placeTicks : readingTicks).map((t, i) => (
          <line
            key={`gy${i}`}
            x1={pad}
            x2={w - 8}
            y1={vertical ? py(t) : vy(t)}
            y2={vertical ? py(t) : vy(t)}
            className={styles.gridLine}
          />
        ))}
        <line x1={pad} y1={h - pad} x2={w - 8} y2={h - pad} className={styles.axis} />
        <line x1={pad} y1={8} x2={pad} y2={h - pad} className={styles.axis} />
        {(vertical ? readingTicks : placeTicks).map((t, i) => (
          <text
            key={`tx${i}`}
            x={vertical ? vx(t) : px(t)}
            y={h - pad + 14}
            textAnchor="middle"
            className={styles.tick}
          >
            {t}
          </text>
        ))}
        {(vertical ? placeTicks : readingTicks).map((t, i) => (
          <text key={`ty${i}`} x={pad - 6} y={(vertical ? py(t) : vy(t)) + 4} textAnchor="end" className={styles.tick}>
            {t}
          </text>
        ))}
        <text x={(w + pad) / 2} y={h - 8} textAnchor="middle" className={styles.tick}>
          {vertical ? `Reading, ${unit}` : 'Along the wall, mm'}
        </text>
        <text x="12" y={h / 2} textAnchor="middle" transform={`rotate(-90 12 ${h / 2})`} className={styles.tick}>
          {vertical ? 'Height above floor, mm' : `Reading, ${unit}`}
        </text>
        {series.map((sr, si) => {
          const line = [...sr.points].sort((a, b) => a.pos - b.pos).map(pos);
          return (
            <g key={sr.label}>
              {line.length > 1 && (
                <polyline
                  points={line.map((q) => `${q.x},${q.y}`).join(' ')}
                  className={styles.profileLine}
                  style={{ stroke: colour(si) }}
                />
              )}
              {line.map((q, i) => (
                <circle key={i} cx={q.x} cy={q.y} r="5" className={styles.profileDot} style={{ fill: colour(si) }} />
              ))}
            </g>
          );
        })}
      </svg>
      {series.length > 1 && (
        <ul className={styles.profileKey} aria-label="Which line is which">
          {series.map((sr, si) => (
            <li key={sr.label}>
              <span className={styles.keySwatch} style={{ background: colour(si) }} aria-hidden="true" /> {sr.label}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

/** The readings grouped into columns by how far along the wall they were taken, each column running up the wall. */
function columnsOf(points: Array<{ xMm: number; yMm: number; value: number }>) {
  const columns = new Map<number, Array<{ xMm: number; pos: number; value: number }>>();
  for (const p of points) {
    // Readings within 300 mm of each other along the wall are one column.
    const key = Math.round(p.xMm / 300);
    columns.set(key, [...(columns.get(key) ?? []), { xMm: p.xMm, pos: p.yMm, value: p.value }]);
  }
  return [...columns.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, pts]) => {
      // Named for where the readings really are, not for the edge of the group.
      const mean = pts.reduce((sum, q) => sum + q.xMm, 0) / pts.length;
      return {
        label: `${Math.round(mean / 50) * 50} mm along`,
        points: pts.map((q) => ({ pos: q.pos, value: q.value })),
      };
    });
}

export function WallMap({
  investigation,
  update,
  ui,
  setUi,
  photos,
  setPhoto,
}: {
  investigation: Investigation;
  update: (change: (inv: Investigation) => Investigation) => void;
  ui: MeterUi;
  setUi: (ui: MeterUi) => void;
  photos: Record<string, string>;
  setPhoto: (wallId: string, dataUrl: string | null) => Promise<boolean>;
}) {
  const m = investigation.meter;
  const wall = m.walls.find((w) => w.id === ui.wallId) ?? m.walls[0] ?? null;
  const visit = m.visits.find((v) => v.id === ui.visitId) ?? m.visits[m.visits.length - 1] ?? null;
  const all = useMemo(() => usableReadings(m).filter((r) => r.wallId === wall?.id), [m, wall?.id]);
  const seriesList = useMemo(() => seriesOf(all), [all]);
  const [seriesSel, setSeriesSel] = useState<string | null>(null);
  const series = seriesList.find((s) => s.key === seriesSel) ?? seriesList[0] ?? null;
  const [depthMode, setDepthMode] = useState<DepthMode>('surface');
  const [compareId, setCompareId] = useState<string | null>(null);
  const [showEstimate, setShowEstimate] = useState(true);
  const [showPhoto, setShowPhoto] = useState(true);
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);
  const [quickValue, setQuickValue] = useState<number | null>(null);
  const [quickDepth, setQuickDepth] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [band, setBand] = useState(600);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const ofSeries = useMemo(() => {
    if (!series) return [];
    const inDepth = (r: MeterReading) =>
      depthMode === 'all'
        ? true
        : depthMode === 'surface'
          ? (r.depthMm ?? 0) <= SURFACE_MM
          : (r.depthMm ?? 0) > SURFACE_MM;
    return all.filter((r) => seriesKey(r) === series.key && inDepth(r));
  }, [all, series, depthMode]);
  const now = ofSeries.filter((r) => r.visitId === visit?.id);
  const before = ofSeries.filter((r) => r.visitId === (compareId ?? '__none__'));

  // Colours are shared by every visit, so a falling reading reads as a change of colour.
  const values = ofSeries.map((r) => r.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const material: MaterialId = now[0]?.material ?? ofSeries[0]?.material ?? 'other';
  const screening = series ? (screeningFor(series.scale, material)?.level ?? null) : null;

  // Animate from the visit shown before (or the comparison visit) to the one now shown.
  const p = useVisitTransition(`${visit?.id}|${compareId}|${series?.key}|${depthMode}`);
  // Switching visit eases from the readings that were showing; comparing eases from the earlier visit chosen.
  const settled = useRef<{ visitId: string | undefined; points: MeterReading[] }>({ visitId: undefined, points: [] });
  const from = compareId
    ? before
    : settled.current.visitId !== undefined && settled.current.visitId !== visit?.id
      ? settled.current.points
      : [];
  const easing = compareId !== null || from.length > 0;
  const displayed = now.map((r) => {
    const prior = from.find(
      (b) => Math.hypot(b.xMm - r.xMm, b.yMm - r.yMm) <= 75 && (b.depthMm ?? 0) === (r.depthMm ?? 0),
    );
    return { ...r, shown: prior ? prior.value + (r.value - prior.value) * (easing ? p : 1) : r.value };
  });

  useEffect(() => {
    if (p >= 1) settled.current = { visitId: visit?.id, points: now };
  });

  const svgH = wall ? Math.round(Math.min(800, Math.max(280, (W * wall.heightMm) / wall.widthMm))) : 400;
  const sx = wall ? W / wall.widthMm : 1;
  const sy = wall ? svgH / wall.heightMm : 1;
  const cols = 40;
  const rows = wall ? Math.max(8, Math.round((cols * wall.heightMm) / wall.widthMm)) : 10;
  const cells = useMemo(
    () =>
      wall && showEstimate && displayed.length >= 2
        ? interpolate(
            displayed.map((r) => ({ xMm: r.xMm, yMm: r.yMm, value: r.shown })),
            wall.widthMm,
            wall.heightMm,
            cols,
            rows,
            Math.max(wall.widthMm, wall.heightMm) * 0.18,
          )
        : [],
    [wall, showEstimate, displayed.map((r) => `${r.id}:${r.shown.toFixed(2)}`).join('|'), rows], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!wall) {
    return (
      <section className={styles.lab} aria-labelledby="wall-title">
        <h2 id="wall-title">Wall moisture map</h2>
        <p>
          Add a wall and some meter readings in the Meter readings tab, and they are drawn here on an elevation of the
          wall.
        </p>
      </section>
    );
  }
  const photo = photos[wall.id];
  const unit = series ? scaleProfile(series.scale).unit : '';
  const selected = displayed.find((r) => r.id === selectedId) ?? null;
  const pairs = compareId && visit ? compareVisits(before, now) : [];
  const sets = depthSets(all.filter((r) => (series ? seriesKey(r) === series.key : true) && r.visitId === visit?.id));

  const onMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const xMm = ((e.clientX - rect.left) / rect.width) * wall.widthMm;
    const yMm = wall.heightMm - ((e.clientY - rect.top) / rect.height) * wall.heightMm;
    setSelectedId(null);
    setPending({
      x: Math.round(Math.min(wall.widthMm, Math.max(0, xMm)) / 10) * 10,
      y: Math.round(Math.min(wall.heightMm, Math.max(0, yMm)) / 10) * 10,
    });
  };

  const addQuick = () => {
    if (!pending || !visit || quickValue === null) return;
    const base = ofSeries[0] ?? all[0];
    const reading: MeterReading = {
      id: newId('r'),
      wallId: wall.id,
      visitId: visit.id,
      xMm: pending.x,
      yMm: pending.y,
      depthMm: quickDepth,
      method: series?.method ?? 'capacitance',
      scale: series?.scale ?? 'relative',
      value: quickValue,
      material: base?.material ?? 'brick',
      instrument: base?.instrument ?? '',
      note: '',
    };
    update((i) => ({ ...i, meter: { ...i.meter, readings: [...i.meter.readings, reading] } }));
    setPending(null);
    setQuickValue(null);
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = await resizeImage(file);
      const ok = await setPhoto(wall.id, url);
      setPhotoError(
        ok
          ? null
          : 'The photograph is shown for now, but this browser would not keep it. Export the investigation to keep it.',
      );
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'That photograph could not be used.');
    }
  };

  return (
    <section className={styles.lab} aria-labelledby="wall-title">
      <div className={styles.labHead}>
        <h2 id="wall-title">Wall moisture map</h2>
        <p id="wall-explain">
          Your readings, drawn where they were taken. <Badge kind="measured" /> The solid circles are measurements.{' '}
          <Badge kind="illustrative" /> The faint hatched colour between them is an estimate worked out from the
          measured points. It is not a measurement of the wall between them. Colours compare these readings with each
          other: they are not dry, damp or wet bands.
        </p>
      </div>

      <div className={styles.mapControls}>
        <div className={styles.field}>
          <label htmlFor="map-wall">Wall</label>
          <select id="map-wall" value={wall.id} onChange={(e) => setUi({ ...ui, wallId: e.target.value })}>
            {m.walls.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="map-visit">Visit</label>
          <select id="map-visit" value={visit?.id ?? ''} onChange={(e) => setUi({ ...ui, visitId: e.target.value })}>
            {m.visits.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} {v.date}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="map-compare">Compare with an earlier visit</label>
          <select id="map-compare" value={compareId ?? ''} onChange={(e) => setCompareId(e.target.value || null)}>
            <option value="">None</option>
            {m.visits
              .filter((v) => v.id !== visit?.id)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} {v.date}
                </option>
              ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="map-series">Readings to show</label>
          <select
            id="map-series"
            value={series?.key ?? ''}
            onChange={(e) => setSeriesSel(e.target.value)}
            disabled={seriesList.length === 0}
          >
            {seriesList.map((s) => (
              <option key={s.key} value={s.key}>
                {scaleProfile(s.scale).label}, {methodProfile(s.method).label.split(' (')[0]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="map-depth">Depth</label>
          <select id="map-depth" value={depthMode} onChange={(e) => setDepthMode(e.target.value as DepthMode)}>
            <option value="surface">Surface (to {SURFACE_MM} mm)</option>
            <option value="deep">Deeper than {SURFACE_MM} mm</option>
            <option value="all">All depths</option>
          </select>
        </div>
      </div>
      <div className={styles.buttonRow}>
        <label className={styles.check}>
          <input type="checkbox" checked={showEstimate} onChange={(e) => setShowEstimate(e.target.checked)} /> Show the
          estimated colour between points
        </label>
        {photo && (
          <label className={styles.check}>
            <input type="checkbox" checked={showPhoto} onChange={(e) => setShowPhoto(e.target.checked)} /> Show the
            photograph
          </label>
        )}
        <label className={`btn ${styles.fileButton}`}>
          {photo ? 'Replace the photograph' : 'Add a photograph of the wall'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              void onPhoto(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {photo && (
          <button type="button" className="btn" onClick={() => void setPhoto(wall.id, null)}>
            Remove the photograph
          </button>
        )}
      </div>
      {photoError && (
        <p className={styles.fieldError} role="alert">
          {photoError}
        </p>
      )}
      {photo && (
        <p className={styles.fieldHint}>
          The photograph is stretched to the size you gave the wall, so take it square-on and frame the whole wall. It
          stays in this browser.
        </p>
      )}

      <div className={styles.mapFrame} {...scrollable('The wall map, scrolls sideways on a narrow screen')}>
        <svg
          ref={svgRef}
          data-image="Wall map"
          data-image-notes="wall-explain wall-legend"
          viewBox={`0 0 ${W} ${svgH}`}
          role="group"
          aria-label={`Elevation of ${wall.name}, ${wall.widthMm} by ${wall.heightMm} millimetres, with ${displayed.length} readings`}
          className={styles.mapSvg}
          onClick={onMapClick}
        >
          <defs>
            <pattern id="estimated" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="var(--graphite-0)" strokeWidth="1.2" opacity="0.5" />
            </pattern>
            <pattern id="wallBrick" width="60" height="30" patternUnits="userSpaceOnUse">
              <path
                d="M0 0H60M0 15H60M30 0V15M0 15V30M60 15V30"
                fill="none"
                stroke="var(--graphite-950)"
                strokeOpacity="0.35"
                strokeWidth="1.2"
              />
            </pattern>
            <linearGradient id="wallShade" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--graphite-700)" />
              <stop offset="1" stopColor="var(--graphite-800)" />
            </linearGradient>
            {/* The estimate is smoothed, so it reads as a soft field and not as a grid of squares. */}
            <filter id="estimateBlur" x="-5%" y="-5%" width="110%" height="110%">
              <feGaussianBlur stdDeviation={Math.max(6, (W / cols) * 0.9)} />
            </filter>
            <clipPath id="wallClip">
              <rect width={W} height={svgH} />
            </clipPath>
            <mask id="estimateMask">
              <g filter="url(#estimateBlur)" clipPath="url(#wallClip)">
                {cells.map((c, i) =>
                  c.value === null ? null : (
                    <rect
                      key={i}
                      x={(c.xMm - wall.widthMm / cols / 2) * sx}
                      y={svgH - (c.yMm + wall.heightMm / rows / 2) * sy}
                      width={(wall.widthMm / cols) * sx + 0.5}
                      height={(wall.heightMm / rows) * sy + 0.5}
                      fill="#fff"
                    />
                  ),
                )}
              </g>
            </mask>
          </defs>
          <rect width={W} height={svgH} fill="url(#wallShade)" />
          <rect width={W} height={svgH} fill="url(#wallBrick)" />
          {photo && showPhoto && <image href={photo} width={W} height={svgH} preserveAspectRatio="none" />}
          {cells.length > 0 && (
            <g clipPath="url(#wallClip)">
              <g filter="url(#estimateBlur)" opacity="0.62">
                {cells.map((c, i) =>
                  c.value === null ? null : (
                    <rect
                      key={i}
                      x={(c.xMm - wall.widthMm / cols / 2) * sx}
                      y={svgH - (c.yMm + wall.heightMm / rows / 2) * sy}
                      width={(wall.widthMm / cols) * sx + 0.5}
                      height={(wall.heightMm / rows) * sy + 0.5}
                      fill={readingColour(c.value, min, max, screening)}
                    />
                  ),
                )}
              </g>
              <rect width={W} height={svgH} fill="url(#estimated)" opacity="0.3" mask="url(#estimateMask)" />
            </g>
          )}
          <rect width={W} height={svgH} fill="none" className={styles.wallOutline} />
          <line x1="0" y1={svgH - 1} x2={W} y2={svgH - 1} className={styles.floorLine} />
          {[500, 1000, 1500, 2000]
            .filter((h) => h < wall.heightMm)
            .map((h) => (
              <g key={h}>
                <line x1="0" x2="14" y1={svgH - h * sy} y2={svgH - h * sy} className={styles.axis} />
                <text x="18" y={svgH - h * sy + 4} className={styles.tick}>
                  {h} mm
                </text>
              </g>
            ))}
          {displayed.map((r) => (
            <g
              key={r.id}
              className={styles.mapPoint}
              role="button"
              tabIndex={0}
              aria-label={`${fixed(r.value, 0)} ${unit}, ${r.xMm} millimetres along and ${r.yMm} up${r.depthMm ? `, ${r.depthMm} millimetres deep` : ''}`}
              aria-pressed={selectedId === r.id}
              onClick={(e) => {
                e.stopPropagation();
                setPending(null);
                setSelectedId(selectedId === r.id ? null : r.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedId(selectedId === r.id ? null : r.id);
                }
              }}
            >
              <circle
                cx={r.xMm * sx}
                cy={svgH - r.yMm * sy}
                r="20"
                fill={readingColour(r.shown, min, max, screening)}
                className={selectedId === r.id ? styles.pointSelected : styles.pointFill}
              />
              <text x={r.xMm * sx} y={svgH - r.yMm * sy + 5} textAnchor="middle" className={styles.pointValue}>
                {fixed(r.shown, 0)}
              </text>
            </g>
          ))}
          {pending && <circle cx={pending.x * sx} cy={svgH - pending.y * sy} r="14" className={styles.pendingPoint} />}
        </svg>
        {displayed.length === 0 && (
          <p className={styles.sceneEmpty}>
            No readings of this kind for this visit. Click the wall to add one, or use the Meter readings tab.
          </p>
        )}
      </div>
      <p className={styles.scrollHint}>Drag sideways to see all of it.</p>

      <p id="wall-legend" className={styles.legendRow}>
        <i className={styles.scaleReading} aria-hidden="true" />{' '}
        {screening !== null
          ? `Red from ${screening} ${unit} up (screening level), green below. Readings are ${unit}.`
          : `Lowest (${fixed(min, 0)}) to highest (${fixed(max, 0)}) of these readings, in ${unit || 'the instrument’s unit'}, across all visits to this wall.`}
      </p>
      <p className={styles.fieldHint}>
        Click the wall to add a reading there, or enter a position by number in the Meter readings tab. The circle
        values are measured; the numbers move between visits when you compare two.
      </p>

      {pending && (
        <div className={styles.callout}>
          <h3>
            New reading at {pending.x} mm along, {pending.y} mm up
          </h3>
          <div className={styles.twoUp}>
            <NumField
              label="Reading"
              unit={unit}
              value={quickValue}
              min={series ? scaleProfile(series.scale).min : 0}
              max={series ? scaleProfile(series.scale).max : 100}
              step={0.1}
              onChange={setQuickValue}
            />
            <NumField
              label="Depth (blank is the surface)"
              unit="mm"
              value={quickDepth}
              min={0}
              max={1000}
              step={5}
              onChange={setQuickDepth}
            />
          </div>
          <p className={styles.fieldHint}>
            {series
              ? `On the same scale and method as the readings shown: ${scaleProfile(series.scale).label}, ${methodProfile(series.method).label.split(' (')[0]}.`
              : 'Uses a non-invasive relative scale. Use the Meter readings tab for another scale.'}
          </p>
          <div className={styles.buttonRow}>
            <button type="button" className="btn primary" onClick={addQuick} disabled={quickValue === null || !visit}>
              Add reading
            </button>
            <button type="button" className="btn" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {selected && (
        <div className={styles.callout} aria-live="polite">
          <h3>
            {selected.value} {unit} at {selected.xMm} mm along, {selected.yMm} mm up
          </h3>
          <p>{interpretReading(selected).summary}</p>
          <p className={styles.fieldHint}>{interpretReading(selected).notThis}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              update((i) => ({
                ...i,
                meter: { ...i.meter, readings: i.meter.readings.filter((x) => x.id !== selected.id) },
              }));
              setSelectedId(null);
            }}
          >
            Remove this reading
          </button>
        </div>
      )}

      {now.length >= 2 && (
        <>
          <h3>Profiles</h3>
          <div className={styles.profiles}>
            <ProfileChart
              title="Up the wall: reading against height"
              vertical
              series={columnsOf(now)}
              extent={wall.heightMm}
              min={Math.min(0, min)}
              max={max}
              unit={unit}
            />
            <div>
              <div className={styles.field}>
                <label htmlFor="band">Height for the profile along the wall: {band} mm</label>
                <input
                  id="band"
                  className={styles.range}
                  type="range"
                  min={0}
                  max={wall.heightMm}
                  step={50}
                  value={Math.min(band, wall.heightMm)}
                  onChange={(e) => setBand(Number(e.target.value))}
                />
              </div>
              <ProfileChart
                title={`Along the wall at about ${band} mm`}
                vertical={false}
                series={[
                  {
                    label: `About ${band} mm up`,
                    points: horizontalProfile(now, band, 150).map((q) => ({ pos: q.xMm, value: q.value })),
                  },
                ]}
                extent={wall.widthMm}
                min={Math.min(0, min)}
                max={max}
                unit={unit}
              />
            </div>
          </div>
        </>
      )}

      {sets.length > 0 && (
        <div
          className={styles.tableWrap}
          role="region"
          aria-label="Surface against depth, scrolls sideways on narrow screens"
          tabIndex={0}
        >
          <table className={styles.table}>
            <caption>Surface against depth, where a place was read at more than one depth</caption>
            <thead>
              <tr>
                <th scope="col">Place</th>
                <th scope="col">Readings by depth</th>
              </tr>
            </thead>
            <tbody>
              {sets.map((s, i) => (
                <tr key={i}>
                  <th scope="row">
                    {s.xMm} mm along, {s.yMm} mm up
                  </th>
                  <td>
                    {s.depths.map((d) => `${d.depthMm === 0 ? 'surface' : `${d.depthMm} mm`}: ${d.value}`).join('; ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {compareId && (
        <div
          className={styles.tableWrap}
          role="region"
          aria-label="Change between visits, scrolls sideways on narrow screens"
          tabIndex={0}
        >
          <table className={styles.table}>
            <caption>
              Change since {m.visits.find((v) => v.id === compareId)?.label}, at the same places (within 75 mm) and
              depths
            </caption>
            <thead>
              <tr>
                <th scope="col">Place</th>
                <th scope="col">Then</th>
                <th scope="col">Now</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {pairs.length === 0 && (
                <tr>
                  <td colSpan={4}>No readings at the same places on both visits.</td>
                </tr>
              )}
              {pairs.map((q, i) => (
                <tr key={i}>
                  <th scope="row">
                    {q.xMm} mm along, {q.yMm} mm up
                  </th>
                  <td>{fixed(q.before, 1)}</td>
                  <td>{fixed(q.after, 1)}</td>
                  <td>
                    {q.change > 0 ? '+' : q.change < 0 ? '−' : ''}
                    {fixed(Math.abs(q.change), 1)} {unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.fieldHint}>
        <Badge kind="calculated" /> Profiles, the table and the comparison between visits. The map and the colours
        between the points are not a model of moisture moving through the wall.
      </p>
    </section>
  );
}
