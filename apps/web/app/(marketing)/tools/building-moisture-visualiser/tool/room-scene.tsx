'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { fixed, type AirProperties, type SurfaceAnalysis, type SurfaceKind } from '@fmstead/moisture';
import { useInView, useReducedMotion, useTween } from './anim';
import { Badge, scrollable } from './fields';
import { humidityColour, temperatureColour } from './scales';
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
  windowReveal: { x: 118, y: 232, anchor: 'start' },
  ceiling: { x: 500, y: 140, anchor: 'middle' },
  internalWall: { x: 816, y: 304, anchor: 'end' },
  floor: { x: 500, y: 418, anchor: 'middle' },
};

function drawingId(raw: string) {
  return raw.replace(/[^a-zA-Z0-9]/g, '');
}

/** The water-vapour particles. Their number follows the absolute humidity of the air. Their motion is illustrative. */
function Vapour({ count, animate }: { count: number; animate: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const particles = useRef<Array<{ x: number; y: number; vx: number; vy: number; r: number }>>([]);
  const inView = useInView(canvas);
  const colour = useRef('rgb(120 190 200)');
  const [, force] = useState(0);

  useEffect(() => {
    if (!canvas.current) return;
    const value = getComputedStyle(canvas.current).getPropertyValue('--petrol-300').trim();
    if (value) colour.current = value;
    force((n) => n + 1);
  }, []);

  // Add or remove particles smoothly as the count changes. Positions for a static picture are a fixed sequence.
  useEffect(() => {
    const list = particles.current;
    const wanted = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
    let seed = 7 + list.length * 13;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    while (list.length < wanted)
      list.push({
        x: 180 + rand() * 640,
        y: 120 + rand() * 300,
        vx: (rand() - 0.5) * 0.9,
        vy: (rand() - 0.5) * 0.9,
        r: 2 + rand() * 1.6,
      });
    if (list.length > wanted) list.length = wanted;
  }, [count]);

  const draw = useRef<(move: boolean) => void>(() => undefined);

  // Set the canvas up once, and describe how to draw a frame.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    el.width = 920 * ratio;
    el.height = 540 * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw.current = (move: boolean) => {
      ctx.clearRect(0, 0, 920, 540);
      ctx.fillStyle = colour.current;
      for (const p of particles.current) {
        if (move) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < 176 || p.x > 824) p.vx *= -1;
          if (p.y < 116 || p.y > 424) p.vy *= -1;
          p.vx = Math.max(-1, Math.min(1, p.vx + (Math.random() - 0.5) * 0.06));
          p.vy = Math.max(-1, Math.min(1, p.vy + (Math.random() - 0.5) * 0.06));
        }
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    draw.current(false);
  }, []);

  // Move the particles only while the room is on screen and motion is allowed.
  useEffect(() => {
    if (!animate || !inView) return;
    let frame = 0;
    const loop = () => {
      draw.current(true);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [animate, inView]);

  // A still picture whenever the count changes and nothing is moving.
  useEffect(() => {
    if (!animate || !inView) draw.current(false);
  }, [animate, inView, count]);

  return <canvas ref={canvas} className={styles.vapour} aria-hidden="true" />;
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
  const first = (kind: SurfaceKind) => surfaces.find((s) => s.kind === kind);
  const particleCount = useTween(air ? Math.min(140, Math.round(air.absoluteHumidity * 6)) : 0, 600);
  const wall = first('externalWall');
  const delta =
    insideTemperature !== null && outsideTemperature !== null ? insideTemperature - outsideTemperature : null;
  const flowSeconds = delta === null ? 3 : Math.max(0.8, Math.min(4, 40 / Math.max(2, Math.abs(delta))));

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

  return (
    <figure className={styles.scene}>
      <div className={styles.sceneFrame} {...scrollable('The room view, scrolls sideways on a narrow screen')}>
        <div className={styles.sceneInner}>
          <svg
            data-image="Room view"
            data-image-notes={`${uid}cap`}
            viewBox="0 0 920 540"
            role="group"
            aria-label={label ?? 'Cross-section of a room showing each surface'}
            className={styles.sceneSvg}
          >
            <defs>
              <linearGradient id={`${uid}wall`} x1="0" x2="1" y1="0" y2="0">
                <stop
                  offset="0"
                  stopColor={
                    outsideTemperature !== null ? temperatureColour(outsideTemperature) : 'var(--graphite-700)'
                  }
                />
                <stop
                  offset="1"
                  stopColor={
                    wall?.temperature != null && outsideTemperature !== null
                      ? temperatureColour(wall.temperature)
                      : 'var(--graphite-700)'
                  }
                />
              </linearGradient>
              <pattern
                id={`${uid}hatch`}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="8" height="8" fill="var(--graphite-800)" />
                <line x1="0" y1="0" x2="0" y2="8" stroke="var(--graphite-600)" strokeWidth="1.5" />
              </pattern>
              <radialGradient id={`${uid}corner`} cx="0" cy="0" r="1">
                <stop offset="0" stopColor={fillFor(first('externalCorner'))} stopOpacity="0.9" />
                <stop offset="1" stopColor={fillFor(first('externalCorner'))} stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* The building fabric */}
            <rect x="0" y="0" width="920" height="540" fill="var(--graphite-900)" />
            <rect x="0" y="100" width="70" height="340" fill="var(--graphite-800)" />
            <text x="35" y="272" className={styles.sceneLabel} textAnchor="middle" transform="rotate(-90 35 272)">
              Outside{outsideTemperature !== null ? ` ${fixed(outsideTemperature, 1)} °C` : ''}
            </text>
            <rect
              x="70"
              y="100"
              width="90"
              height="340"
              fill={wall?.temperature != null && outsideTemperature !== null ? `url(#${uid}wall)` : `url(#${uid}hatch)`}
            />
            <rect x="70" y="192" width="90" height="156" fill="var(--graphite-900)" opacity="0.35" />
            <rect x="108" y="192" width="6" height="156" fill="var(--petrol-200)" opacity="0.7" />
            <rect x="160" y="70" width="720" height="30" fill={`url(#${uid}hatch)`} />
            <rect x="160" y="440" width="720" height="30" fill={`url(#${uid}hatch)`} />
            <rect x="840" y="100" width="40" height="340" fill={`url(#${uid}hatch)`} />
            <rect x="172" y="112" width="656" height="316" fill="var(--graphite-900)" />
            <rect x="172" y="112" width="656" height="316" fill="var(--petrol-900)" opacity={air ? 0.35 : 0.08} />

            {/* Heat flow through the wall. Illustrative: direction follows the measured temperatures, speed is scaled to them. */}
            {delta !== null && Math.abs(delta) >= 1 && (
              <g
                className={styles.flow}
                style={{ ['--flow-seconds' as string]: `${flowSeconds}s` }}
                data-reduced={reduced}
                aria-hidden="true"
              >
                {[130, 270, 400].map((y) => (
                  <path key={y} d={delta > 0 ? `M156 ${y} H76` : `M76 ${y} H156`} markerEnd={`url(#${uid}arrow)`} />
                ))}
              </g>
            )}
            <defs>
              <marker
                id={`${uid}arrow`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 z" fill="var(--amber-500)" />
              </marker>
            </defs>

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
                      r="7"
                      fill={fillFor(s)}
                      stroke={selectedId === s?.id ? 'var(--graphite-0)' : 'var(--graphite-900)'}
                      strokeWidth="2"
                    />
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
                      <rect
                        x={r.x}
                        y={r.y}
                        width={r.w}
                        height={r.h}
                        rx="3"
                        fill={fillFor(s)}
                        stroke={selectedId === s?.id ? 'var(--graphite-0)' : 'none'}
                        strokeWidth="2"
                        className={s?.temperature == null ? styles.noReading : undefined}
                      />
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
                          rx="6"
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
                    <path
                      key={`${s.id}-${i}`}
                      d={`M${x} ${y - 6} C${x + 4} ${y} ${x + 4} ${y + 4} ${x} ${y + 5} C${x - 4} ${y + 4} ${x - 4} ${y} ${x} ${y - 6} Z`}
                      className={styles.drop}
                      data-reduced={reduced}
                      style={{ animationDelay: `${(i * 0.6) % 3}s` }}
                      aria-hidden="true"
                    />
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
                  <text key={s.id} x={at.x} y={at.y} textAnchor={at.anchor} className={styles.sceneValue}>
                    <tspan x={at.x} dy="0">
                      {fixed(s.temperature!, 1)} °C
                    </tspan>
                    {s.analysis && (
                      <tspan x={at.x} dy="16" className={styles.sceneSub}>
                        {s.analysis.surfaceRelativeHumidity > 100
                          ? 'above 100 %'
                          : `${fixed(s.analysis.surfaceRelativeHumidity, 0)} % RH`}
                      </tspan>
                    )}
                  </text>
                );
              })}
          </svg>
          <Vapour count={Math.round(particleCount)} animate={!reduced} />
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
          <Badge kind="illustrative" /> Moving particles (more when the air holds more water), droplets and arrows.
          Their speed and number are not a rate or a model of heat or moisture movement. The wall shading is a straight
          line between the two temperatures measured, not a measured profile.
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
