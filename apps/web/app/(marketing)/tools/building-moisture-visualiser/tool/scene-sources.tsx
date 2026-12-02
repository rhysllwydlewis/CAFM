'use client';

import { useMemo, type CSSProperties, type ReactNode, memo } from 'react';
import { Kit, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

const PANEL_W = 236;
const PANELS = [22, 282, 542];

function Card({ id, x, label, children }: { id: string; x: number; label: string; children: ReactNode }) {
  return (
    <g transform={`translate(${x} 26)`}>
      <rect
        width={PANEL_W}
        height="392"
        rx="22"
        fill={`url(#${id}-card)`}
        style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.12 }}
        strokeWidth="1.4"
        filter={`url(#${id}-shadow)`}
      />
      <clipPath id={`${id}-clip-${x}`}>
        <rect width={PANEL_W} height="392" rx="22" />
      </clipPath>
      <g clipPath={`url(#${id}-clip-${x})`}>
        {children}
        <rect y="250" width={PANEL_W} height="142" fill={`url(#${id}-fade)`} />
      </g>
      <rect
        x="40"
        y="346"
        width={PANEL_W - 80}
        height="30"
        rx="15"
        style={{ fill: 'var(--graphite-900)', fillOpacity: 0.9, stroke: 'var(--graphite-0)', strokeOpacity: 0.16 }}
      />
      <text x={PANEL_W / 2} y="366" textAnchor="middle" className={styles.scChip}>
        {label}
      </text>
    </g>
  );
}

/** Step 5: not all damp is condensation. A leak, rain and the ground each get a wall wet in their own way. */
function SourcesSceneDrawing() {
  const id = useSceneId();
  const rain = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        x: 22 + seeded(i, 1) * 190,
        delay: -seeded(i, 2) * 1.4,
        dur: 0.9 + seeded(i, 3) * 0.6,
        len: 12 + seeded(i, 4) * 10,
        rest: 10 + seeded(i, 11) * 120,
      })),
    [],
  );
  const soil = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        x: 8 + seeded(i, 5) * 220,
        y: 4 + seeded(i, 6) * 64,
        r: 1 + seeded(i, 7) * 2.2,
      })),
    [],
  );
  const rise = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => ({
        x: 40 + seeded(i, 8) * 156,
        delay: -seeded(i, 9) * 5,
        dur: 3.6 + seeded(i, 10) * 2.6,
        rest: 10 + seeded(i, 12) * 100,
      })),
    [],
  );

  return (
    <Stage label="Three ways a wall gets wet besides condensation: a leaking pipe dripping onto a wall, rain driven against it, and moisture drawn up from the ground.">
      <defs>
        <Kit id={id} />
        <linearGradient id={`${id}-card`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800')}
          {stop(1, 'graphite-900')}
        </linearGradient>
        <pattern id={`${id}-brick`} width="56" height="28" patternUnits="userSpaceOnUse">
          <rect width="56" height="28" style={{ fill: 'var(--graphite-900)' }} />
          <rect x="1.5" y="1.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-700)' }} />
          <rect x="29.5" y="1.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-600)' }} />
          <rect x="-12.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-600)' }} />
          <rect x="15.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-700)' }} />
          <rect x="43.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-600)' }} />
        </pattern>
        <linearGradient id={`${id}-copper`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'amber-100')}
          {stop(0.3, 'amber-500')}
          {stop(1, 'amber-700')}
        </linearGradient>
        <linearGradient id={`${id}-cloud`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-300')}
          {stop(1, 'graphite-500')}
        </linearGradient>
        <linearGradient id={`${id}-fade`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-900', 0)}
          {stop(1, 'graphite-900', 0.95)}
        </linearGradient>
        <linearGradient id={`${id}-soil`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'amber-700')}
          {stop(1, 'graphite-900')}
        </linearGradient>
        <linearGradient id={`${id}-wet`} x1="0" x2="0" y1="1" y2="0">
          {stop(0, 'petrol-500', 0.75)}
          {stop(1, 'petrol-500', 0)}
        </linearGradient>
        <radialGradient id={`${id}-stain`} cx="0.5" cy="0.2" r="0.8">
          {stop(0, 'petrol-600', 0.85)}
          {stop(1, 'petrol-600', 0)}
        </radialGradient>
        <linearGradient id={`${id}-streak`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'petrol-200', 0)}
          {stop(1, 'petrol-200', 0.9)}
        </linearGradient>
        <radialGradient id={`${id}-drop`} cx="0.38" cy="0.3" r="0.8">
          {stop(0, 'graphite-0', 0.9)}
          {stop(0.5, 'petrol-200', 0.9)}
          {stop(1, 'petrol-400')}
        </radialGradient>
      </defs>
      <rect width="800" height="440" style={{ fill: 'var(--graphite-950)' }} />

      {/* A leak */}
      <Card id={id} x={PANELS[0]!} label="A leak">
        <rect x="0" y="104" width={PANEL_W} height="242" fill={`url(#${id}-brick)`} />
        <ellipse cx="118" cy="190" rx="70" ry="64" fill={`url(#${id}-stain)`} className={styles.scStain} data-loop="" />
        <rect x="0" y="64" width={PANEL_W} height="30" fill={`url(#${id}-copper)`} />
        <rect x="0" y="68" width={PANEL_W} height="4" style={{ fill: 'var(--graphite-0)', opacity: 0.45 }} />
        <rect x="100" y="60" width="16" height="38" rx="3" style={{ fill: 'var(--amber-600)' }} />
        <rect x="200" y="60" width="16" height="38" rx="3" style={{ fill: 'var(--amber-600)' }} />
        <ellipse cx="118" cy="98" rx="5" ry="3" style={{ fill: 'var(--petrol-300)' }} />
        {[0, 1, 2].map((i) => (
          <g key={i} transform="translate(118 100)">
            <g
              className={styles.scFall}
              data-loop=""
              style={{ animationDelay: `${-i * 0.8}s`, '--rest': `${30 + i * 45}px` } as CSSProperties}
            >
              <ellipse rx="4.6" ry="6.4" fill={`url(#${id}-drop)`} />
            </g>
          </g>
        ))}
      </Card>

      {/* Rain */}
      <Card id={id} x={PANELS[1]!} label="Rain">
        <rect x="0" y="150" width={PANEL_W} height="196" fill={`url(#${id}-brick)`} />
        <ellipse
          cx="118"
          cy="226"
          rx="104"
          ry="64"
          fill={`url(#${id}-stain)`}
          className={styles.scStain}
          data-loop=""
          style={{ animationDelay: '-1.5s' }}
        />
        <g filter={`url(#${id}-shadow)`}>
          <ellipse cx="118" cy="62" rx="62" ry="26" fill={`url(#${id}-cloud)`} />
          <ellipse cx="78" cy="76" rx="42" ry="22" fill={`url(#${id}-cloud)`} />
          <ellipse cx="160" cy="76" rx="44" ry="22" fill={`url(#${id}-cloud)`} />
          <ellipse cx="118" cy="78" rx="70" ry="16" fill={`url(#${id}-cloud)`} />
        </g>
        {rain.map((r, i) => (
          <g key={i} transform={`translate(${r.x + 6} 96)`}>
            <g
              className={styles.scRainDrop}
              data-loop=""
              style={
                {
                  animationDelay: `${r.delay}s`,
                  animationDuration: `${r.dur}s`,
                  '--rest': `${r.rest}px`,
                } as CSSProperties
              }
            >
              <line
                x1="0"
                y1="0"
                x2="-5"
                y2={r.len}
                stroke={`url(#${id}-streak)`}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>
          </g>
        ))}
      </Card>

      {/* The ground */}
      <Card id={id} x={PANELS[2]!} label="The ground">
        <rect x="0" y="40" width={PANEL_W} height="224" fill={`url(#${id}-brick)`} />
        <rect x="0" y="264" width={PANEL_W} height="82" fill={`url(#${id}-soil)`} />
        {soil.map((s, i) => (
          <circle key={i} cx={s.x} cy={264 + s.y} r={s.r} style={{ fill: 'var(--graphite-900)', opacity: 0.55 }} />
        ))}
        <path
          d="M0 268 Q 30 262 60 268 T 120 268 T 180 268 T 240 268"
          fill="none"
          style={{ stroke: 'var(--petrol-300)' }}
          strokeWidth="2"
          opacity="0.7"
        />
        <rect
          x="0"
          y="120"
          width={PANEL_W}
          height="144"
          fill={`url(#${id}-wet)`}
          className={styles.scRise}
          data-loop=""
        />
        {rise.map((r, i) => (
          <circle
            key={i}
            cx={r.x}
            cy="262"
            r="3"
            className={styles.scBubble}
            data-loop=""
            style={
              {
                fill: 'var(--petrol-200)',
                animationDelay: `${r.delay}s`,
                animationDuration: `${r.dur}s`,
                '--rest': `${r.rest}px`,
              } as CSSProperties
            }
          />
        ))}
      </Card>
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const SourcesScene = memo(SourcesSceneDrawing);
