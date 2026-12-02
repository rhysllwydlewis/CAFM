'use client';

import { useId, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { fixed, type AirProperties, type SurfaceAnalysis, type SurfaceKind } from '@fmstead/moisture';
import { useInView, useReducedMotion, useTween } from './anim';
import { Badge, scrollable } from './fields';
import { humidityColour, temperatureColour } from './scales';
import { Kit, Molecule, seeded, stop } from './scene-kit';
import styles from '../tool.module.css';

export interface SceneSurface {
  id: string;
  label: string;
  kind: SurfaceKind;
  temperature: number | null;
  analysis: SurfaceAnalysis | null;
}

type Shape = { x: number; y: number; w: number; h: number };

/** Where each kind of surface is drawn, in the 960 × 540 drawing. All shapes are the room-side face of the construction. */
const SHAPES: Partial<Record<SurfaceKind, Shape[]>> = {
  externalWall: [
    { x: 160, y: 112, w: 12, h: 72 },
    { x: 160, y: 366, w: 12, h: 62 },
  ],
  windowReveal: [
    { x: 108, y: 184, w: 52, h: 8 },
    { x: 108, y: 348, w: 52, h: 8 },
  ],
  ceiling: [{ x: 172, y: 100, w: 656, h: 12 }],
  internalWall: [{ x: 828, y: 112, w: 12, h: 316 }],
  floor: [{ x: 172, y: 428, w: 656, h: 12 }],
};
const CORNER = { x: 160, y: 100, size: 52 };

/** Anchor points for condensation droplets, per kind. */
const DROPS: Partial<Record<SurfaceKind, Array<[number, number]>>> = {
  externalWall: [
    [178, 130],
    [178, 160],
    [178, 385],
    [178, 410],
    [178, 175],
  ],
  windowReveal: [
    [124, 196],
    [140, 196],
    [124, 345],
    [140, 345],
    [152, 196],
  ],
  ceiling: [
    [260, 118],
    [400, 118],
    [520, 118],
    [660, 118],
    [760, 118],
  ],
  internalWall: [
    [822, 150],
    [822, 230],
    [822, 310],
    [822, 390],
    [822, 190],
  ],
  floor: [
    [250, 422],
    [420, 422],
    [600, 422],
    [740, 422],
  ],
  externalCorner: [
    [182, 118],
    [196, 126],
    [208, 112],
  ],
};

const LABEL_AT: Partial<Record<SurfaceKind, { x: number; y: number; anchor: 'start' | 'middle' | 'end' }>> = {
  externalWall: { x: 184, y: 304, anchor: 'start' },
  externalCorner: { x: 222, y: 150, anchor: 'start' },
  windowReveal: { x: 186, y: 238, anchor: 'start' },
  ceiling: { x: 500, y: 140, anchor: 'middle' },
  internalWall: { x: 816, y: 304, anchor: 'end' },
  floor: { x: 500, y: 392, anchor: 'middle' },
};

function drawingId(raw: string) {
  return raw.replace(/[^a-zA-Z0-9]/g, '');
}

/** The most molecules drawn. Their number follows the water the air holds; the drawing is a picture of "more" and "less". */
const MAX_MOLECULES = 44;

/**
 * Where each molecule rests and how it drifts, fixed for the same index so the room looks the same every time. The room is
 * cut into a grid, one molecule to a cell with a little jitter, and the cells are taken in a shuffled order. However many
 * are drawn they are spread about the room, not clumped, and each new one lands in an empty cell.
 */
const COLS = 11;
const ROWS = 4;
const CELL_ORDER = Array.from({ length: MAX_MOLECULES }, (_, i) => i).sort((a, b) => seeded(a, 9) - seeded(b, 9));
const MOLECULES = Array.from({ length: MAX_MOLECULES }, (_, i) => {
  const cell = CELL_ORDER[i]!;
  const w = 600 / COLS;
  const h = 270 / ROWS;
  return {
    x: 196 + (cell % COLS) * w + w * (0.2 + seeded(i, 1) * 0.6),
    y: 132 + Math.floor(cell / COLS) * h + h * (0.2 + seeded(i, 2) * 0.6),
    size: 0.55 + seeded(i, 3) * 0.4,
    dx: (seeded(i, 4) - 0.5) * 60,
    dy: (seeded(i, 5) - 0.5) * 40,
    dur: 7 + seeded(i, 6) * 6,
    delay: -seeded(i, 7) * 8,
  };
});

/** A pill behind a value, so it reads clearly over whatever is drawn beneath it. */
function Chip({
  x,
  y,
  anchor,
  title,
  sub,
}: {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  title: string;
  sub?: string;
}) {
  const w = Math.max(title.length * 9 + 4, (sub?.length ?? 0) * 7.6) + 18;
  const h = sub ? 42 : 26;
  const left = anchor === 'start' ? x - 9 : anchor === 'end' ? x - w + 9 : x - w / 2;
  return (
    <g pointerEvents="none">
      <rect x={left} y={y - 18} width={w} height={h} rx="9" className={styles.sceneChip} />
      <text x={x} y={y} textAnchor={anchor} className={styles.sceneValue}>
        {title}
      </text>
      {sub && (
        <text x={x} y={y + 17} textAnchor={anchor} className={styles.sceneSub}>
          {sub}
        </text>
      )}
    </g>
  );
}

export function RoomScene({
  air,
  insideTemperature,
  outsideTemperature,
  surfaces,
  mode,
  selectedId,
  onSelect,
  threshold,
  label,
}: {
  air: AirProperties | null;
  insideTemperature: number | null;
  outsideTemperature: number | null;
  surfaces: SceneSurface[];
  mode: 'temperature' | 'humidity';
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  threshold: number;
  label?: string;
}) {
  const reduced = useReducedMotion();
  const uid = drawingId(useId());
  const svgRef = useRef<SVGSVGElement>(null);
  const inView = useInView(svgRef);
  const first = (kind: SurfaceKind) => surfaces.find((s) => s.kind === kind);
  const molecules = Math.round(
    useTween(air ? Math.min(MAX_MOLECULES, Math.round(air.absoluteHumidity * 2.4)) : 0, 600),
  );
  const wall = first('externalWall');
  const delta =
    insideTemperature !== null && outsideTemperature !== null ? insideTemperature - outsideTemperature : null;
  const flowSeconds = delta === null ? 3 : Math.max(0.8, Math.min(4, 40 / Math.max(2, Math.abs(delta))));
  // How warm the room feels in the picture: a soft glow behind the air, none at 12 °C or below, full at 26 °C.
  const warmth = insideTemperature === null ? 0 : Math.min(1, Math.max(0, (insideTemperature - 12) / 14));
  const outsideColour = outsideTemperature !== null ? temperatureColour(outsideTemperature) : null;
  const wallColour = wall?.temperature != null ? temperatureColour(wall.temperature) : null;
  const moving = !reduced && inView;

  const fillFor = (s: SceneSurface | undefined) => {
    if (!s || s.temperature === null) return 'var(--graphite-500)';
    if (mode === 'humidity')
      return s.analysis ? humidityColour(s.analysis.surfaceRelativeHumidity, threshold) : 'var(--graphite-500)';
    return temperatureColour(s.temperature);
  };
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(selectedId === id ? null : id);
    }
  };

  const kindsDrawn: SurfaceKind[] = [
    'externalWall',
    'windowReveal',
    'ceiling',
    'internalWall',
    'floor',
    'externalCorner',
  ];
  const isWet = (kind: SurfaceKind) => Boolean(first(kind)?.analysis?.belowDewPoint);

  return (
    <figure className={styles.scene}>
      <div className={styles.sceneFrame} {...scrollable('The room view, scrolls sideways on a narrow screen')}>
        <div className={styles.sceneInner}>
          <svg
            ref={svgRef}
            data-image="Room view"
            data-image-notes={`${uid}cap`}
            data-moving={moving ? '' : undefined}
            viewBox="0 50 920 440"
            role="group"
            aria-label={label ?? 'Cross-section of a room showing each surface'}
            className={styles.sceneSvg}
          >
            <defs>
              <Kit id={uid} />
              <linearGradient id={`${uid}bg`} x1="0" x2="0" y1="0" y2="1">
                {stop(0, 'graphite-800')}
                {stop(1, 'graphite-950')}
              </linearGradient>
              <linearGradient id={`${uid}wall`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor={outsideColour ?? 'var(--graphite-700)'} />
                <stop
                  offset="1"
                  stopColor={wallColour !== null && outsideColour !== null ? wallColour : 'var(--graphite-700)'}
                />
              </linearGradient>
              <linearGradient id={`${uid}outside`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--graphite-900)" />
                <stop offset="1" stopColor={outsideColour ?? 'var(--graphite-800)'} stopOpacity="0.4" />
              </linearGradient>
              <linearGradient id={`${uid}room`} x1="0" x2="0" y1="0" y2="1">
                {stop(0, 'graphite-900')}
                {stop(1, 'graphite-950')}
              </linearGradient>
              <linearGradient id={`${uid}shade`} x1="0" x2="1" y1="0" y2="0">
                {stop(0, 'graphite-950', 0.55)}
                {stop(1, 'graphite-950', 0)}
              </linearGradient>
              <linearGradient id={`${uid}shadeV`} x1="0" x2="0" y1="0" y2="1">
                {stop(0, 'graphite-950', 0.5)}
                {stop(1, 'graphite-950', 0)}
              </linearGradient>
              <pattern
                id={`${uid}hatch`}
                width="9"
                height="9"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="9" height="9" fill="var(--graphite-800)" />
                <line x1="0" y1="0" x2="0" y2="9" stroke="var(--graphite-600)" strokeWidth="1.4" />
              </pattern>
              <radialGradient id={`${uid}corner`} cx="0" cy="0" r="1">
                <stop offset="0" stopColor={fillFor(first('externalCorner'))} stopOpacity="0.9" />
                <stop offset="1" stopColor={fillFor(first('externalCorner'))} stopOpacity="0" />
              </radialGradient>
              <marker
                id={`${uid}arrow`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 z" fill="var(--amber-500)" />
              </marker>
              <clipPath id={`${uid}airclip`}>
                <rect x="172" y="112" width="656" height="316" />
              </clipPath>
            </defs>

            {/* The ground the section is drawn on */}
            <rect x="0" y="0" width="920" height="540" fill={`url(#${uid}bg)`} />

            {/* Outside, tinted by how cold it is, and the cold it gives off into the wall */}
            <rect x="0" y="0" width="70" height="540" fill={`url(#${uid}outside)`} />
            {outsideTemperature !== null && (
              <ellipse
                cx="30"
                cy="272"
                rx="150"
                ry="230"
                fill={`url(#${uid}-${delta !== null && delta < 0 ? 'warm' : 'cold'})`}
                opacity="0.55"
              />
            )}
            <text x="35" y="272" className={styles.sceneLabel} textAnchor="middle" transform="rotate(-90 35 272)">
              Outside{outsideTemperature !== null ? ` ${fixed(outsideTemperature, 1)} °C` : ''}
            </text>

            {/* The building fabric: the external wall takes the colour of the two temperatures either side of it. */}
            <rect
              x="70"
              y="100"
              width="90"
              height="340"
              fill={wallColour !== null && outsideColour !== null ? `url(#${uid}wall)` : `url(#${uid}hatch)`}
            />
            <rect x="70" y="100" width="90" height="340" fill={`url(#${uid}hatch)`} opacity="0.28" />
            <rect x="70" y="100" width="90" height="340" fill="none" className={styles.sceneEdge} />
            <rect x="160" y="70" width="720" height="30" fill={`url(#${uid}hatch)`} />
            <rect x="160" y="440" width="720" height="30" fill={`url(#${uid}hatch)`} />
            <rect x="840" y="100" width="40" height="340" fill={`url(#${uid}hatch)`} />

            {/* The window: a cavity through the wall, the frame and a pane of glass. */}
            <rect x="70" y="192" width="90" height="156" fill="var(--graphite-950)" opacity="0.62" />
            <rect x="70" y="192" width="90" height="6" fill={`url(#${uid}shadeV)`} />
            <rect x="98" y="196" width="26" height="148" rx="3" className={styles.sceneFrameLine} />
            <rect x="104" y="200" width="14" height="140" rx="2" fill={`url(#${uid}-glass)`} />
            <rect x="104" y="200" width="14" height="140" rx="2" fill="var(--petrol-300)" opacity="0.22" />
            <rect x="106" y="206" width="2.5" height="86" rx="1.2" fill="#fff" opacity="0.5" />
            {isWet('windowReveal') &&
              [232, 268, 304].map((y, i) => (
                <g key={y} transform={`translate(111 ${y}) scale(0.8)`}>
                  <g
                    className={styles.sceneBead}
                    data-rest=""
                    style={{ animationDelay: `${i * 0.9}s` }}
                    data-reduced={reduced}
                    aria-hidden="true"
                  >
                    <use href={`#${uid}-bead-shape`} />
                  </g>
                </g>
              ))}

            {/* The room air: a quiet gradient, warmer in the middle the warmer the room is, and tinted by its moisture. */}
            <rect x="172" y="112" width="656" height="316" fill={`url(#${uid}room)`} />
            <rect x="172" y="112" width="656" height="316" fill="var(--petrol-900)" opacity={air ? 0.4 : 0.08} />
            {warmth > 0 && (
              <ellipse cx="500" cy="270" rx="360" ry="200" fill={`url(#${uid}-warm)`} opacity={warmth * 0.75} />
            )}
            {/* Light falling off along the inner faces, so the room has depth. */}
            <rect x="172" y="112" width="40" height="316" fill={`url(#${uid}shade)`} />
            <rect x="172" y="112" width="656" height="26" fill={`url(#${uid}shadeV)`} />

            {/* Heat flow through the wall. Illustrative: direction follows the measured temperatures, speed is scaled to them. */}
            {delta !== null && Math.abs(delta) >= 1 && (
              <g
                className={styles.flow}
                style={{ ['--flow-seconds' as string]: `${flowSeconds}s` }}
                data-reduced={reduced}
                aria-hidden="true"
              >
                {[130, 270, 400].map((y) => {
                  const d = delta > 0 ? `M154 ${y} H78` : `M78 ${y} H154`;
                  return (
                    <g key={y}>
                      <path d={d} className={styles.flowGlow} filter={`url(#${uid}-soft)`} />
                      <path d={d} markerEnd={`url(#${uid}arrow)`} />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Water vapour: more molecules when the air holds more water. Their motion is illustrative. */}
            <g clipPath={`url(#${uid}airclip)`} aria-hidden="true">
              {MOLECULES.slice(0, molecules).map((m, i) => (
                <g key={i} transform={`translate(${m.x} ${m.y})`}>
                  <g
                    className={styles.sceneMolecule}
                    data-reduced={reduced}
                    style={
                      {
                        '--dx': `${m.dx}px`,
                        '--dy': `${m.dy}px`,
                        animationDuration: `0.6s, ${m.dur}s`,
                        animationDelay: `0s, ${m.delay}s`,
                      } as CSSProperties
                    }
                  >
                    <Molecule id={uid} x={0} y={0} size={m.size} loop={false} />
                  </g>
                </g>
              ))}
            </g>

            {/* The surfaces */}
            {kindsDrawn.map((kind) => {
              const s = first(kind);
              if (kind === 'externalCorner') {
                const measured = s?.temperature != null;
                return (
                  <g
                    key={kind}
                    className={styles.surface}
                    role="button"
                    tabIndex={s ? 0 : -1}
                    aria-label={
                      s ? `${s.label}${measured ? `, ${fixed(s.temperature!, 1)} degrees` : ', no reading'}` : undefined
                    }
                    aria-pressed={s ? selectedId === s.id : undefined}
                    onClick={() => s && onSelect(selectedId === s.id ? null : s.id)}
                    onKeyDown={s ? onKey(s.id) : undefined}
                    style={{ display: s ? undefined : 'none' }}
                  >
                    {measured && (
                      <path
                        d={`M${CORNER.x} ${CORNER.y} h${CORNER.size} a${CORNER.size} ${CORNER.size} 0 0 1 -${CORNER.size} ${CORNER.size} z`}
                        fill={`url(#${uid}corner)`}
                      />
                    )}
                    <rect x={CORNER.x} y={CORNER.y} width={CORNER.size} height={CORNER.size} fill="transparent" />
                    <circle
                      cx="172"
                      cy="112"
                      r="8"
                      fill={fillFor(s)}
                      stroke={selectedId === s?.id ? 'var(--graphite-0)' : 'var(--graphite-900)'}
                      strokeWidth="2.5"
                    />
                    <circle cx="170" cy="110" r="2.4" fill="#fff" opacity="0.45" />
                  </g>
                );
              }
              const shapes = SHAPES[kind] ?? [];
              return (
                <g
                  key={kind}
                  className={styles.surface}
                  role="button"
                  tabIndex={s ? 0 : -1}
                  aria-label={
                    s
                      ? `${s.label}${s.temperature != null ? `, ${fixed(s.temperature, 1)} degrees` : ', no reading'}`
                      : undefined
                  }
                  aria-pressed={s ? selectedId === s.id : undefined}
                  onClick={() => s && onSelect(selectedId === s.id ? null : s.id)}
                  onKeyDown={s ? onKey(s.id) : undefined}
                  style={{ display: s ? undefined : 'none' }}
                >
                  {shapes.map((r, i) => (
                    <g key={i}>
                      <rect x={r.x - 8} y={r.y - 8} width={r.w + 16} height={r.h + 16} fill="transparent" />
                      {s?.temperature != null && (
                        <rect
                          x={r.x - 2}
                          y={r.y - 2}
                          width={r.w + 4}
                          height={r.h + 4}
                          rx="5"
                          fill={fillFor(s)}
                          opacity="0.5"
                          className={styles.surfaceFx}
                          filter={`url(#${uid}-soft)`}
                        />
                      )}
                      <rect
                        x={r.x}
                        y={r.y}
                        width={r.w}
                        height={r.h}
                        rx="4"
                        fill={fillFor(s)}
                        stroke={selectedId === s?.id ? 'var(--graphite-0)' : 'none'}
                        strokeWidth="2"
                        className={s?.temperature == null ? styles.noReading : undefined}
                      />
                      {s?.temperature != null &&
                        (r.w >= r.h ? (
                          <rect
                            x={r.x + 4}
                            y={r.y + 2}
                            width={Math.max(0, r.w - 8)}
                            height="2"
                            rx="1"
                            fill="#fff"
                            opacity="0.35"
                            className={styles.surfaceFx}
                          />
                        ) : (
                          <rect
                            x={r.x + 2}
                            y={r.y + 4}
                            width="2"
                            height={Math.max(0, r.h - 8)}
                            rx="1"
                            fill="#fff"
                            opacity="0.35"
                            className={styles.surfaceFx}
                          />
                        ))}
                    </g>
                  ))}
                  {s?.analysis && s.analysis.atOrAboveThreshold && !s.analysis.belowDewPoint && (
                    <>
                      {shapes.map((r, i) => (
                        <rect
                          key={i}
                          x={r.x - 5}
                          y={r.y - 5}
                          width={r.w + 10}
                          height={r.h + 10}
                          rx="8"
                          className={styles.halo}
                          data-reduced={reduced}
                        />
                      ))}
                    </>
                  )}
                </g>
              );
            })}

            {/* Condensation: shown wherever a surface is at or below the dew point. Number and speed are illustrative. */}
            {surfaces.map((s) =>
              // Only the surface that is drawn and labelled for its kind: others are in the list below the room.
              first(s.kind) === s && s.analysis?.belowDewPoint
                ? (DROPS[s.kind] ?? []).map(([x, y], i) => (
                    <g key={`${s.id}-${i}`} transform={`translate(${x} ${y}) scale(0.9)`} aria-hidden="true">
                      <g
                        className={styles.sceneBead}
                        data-rest=""
                        data-reduced={reduced}
                        style={{ animationDelay: `${(i * 0.6) % 3}s` }}
                      >
                        <use href={`#${uid}-bead-shape`} />
                      </g>
                    </g>
                  ))
                : null,
            )}

            {/* Labels for measured surfaces */}
            {surfaces
              .filter((s, i, all) => s.temperature !== null && all.findIndex((x) => x.kind === s.kind) === i)
              .map((s) => {
                const at = LABEL_AT[s.kind];
                if (!at) return null;
                return (
                  <Chip
                    key={s.id}
                    x={at.x}
                    y={at.y}
                    anchor={at.anchor}
                    title={`${fixed(s.temperature!, 1)} °C`}
                    sub={
                      s.analysis
                        ? s.analysis.surfaceRelativeHumidity > 100
                          ? 'above 100 %'
                          : `${fixed(s.analysis.surfaceRelativeHumidity, 0)} % RH`
                        : undefined
                    }
                  />
                );
              })}
          </svg>
          {!air && (
            <p className={styles.sceneEmpty}>
              Enter the inside air temperature and humidity to bring the room to life.
            </p>
          )}
        </div>
      </div>
      <p className={styles.scrollHint}>Drag sideways to see all of it.</p>
      <figcaption id={`${uid}cap`} className={styles.sceneCaption}>
        <span>
          <Badge kind="calculated" /> Surface colours, values and which surfaces are at or below the dew point.
        </span>
        <span>
          <Badge kind="illustrative" /> Moving water molecules (more when the air holds more water), droplets and
          arrows. Their speed and number are not a rate or a model of heat or moisture movement. The wall shading is a
          straight line between the two temperatures measured, not a measured profile.
        </span>
        <span className={styles.legendRow}>
          {mode === 'temperature' ? (
            <>
              <i className={styles.scaleTemp} aria-hidden="true" /> Colder to warmer surface
            </>
          ) : (
            <>
              <i className={styles.scaleRh} aria-hidden="true" /> Surface humidity: green well below{' '}
              {fixed(threshold, 0)} %, amber approaching it, red from {fixed(threshold, 0)} % up to saturation
            </>
          )}
        </span>
      </figcaption>
    </figure>
  );
}
