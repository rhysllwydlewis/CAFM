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

/**
 * The painted picture on a card. The plate is drawn a card's height tall and shifted sideways to show the part that matters;
 * the card's own clip trims the rest. It is a picture only: the live drops, rain and rising damp are drawn over it.
 */
function Painted({ src, offset }: { src: string; offset: number }) {
  return <image href={src} x={offset} y="0" width="603" height="392" preserveAspectRatio="none" aria-hidden="true" />;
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
        <linearGradient id={`${id}-fade`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-900', 0)}
          {stop(1, 'graphite-900', 0.95)}
        </linearGradient>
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
        <Painted src="/moisture/leak.webp" offset={-260} />
        {[0, 1, 2].map((i) => (
          <g key={i} transform="translate(40 216)">
            <g
              className={styles.scFall}
              data-loop=""
              style={{ animationDelay: `${-i * 0.8}s`, '--rest': `${20 + i * 38}px` } as CSSProperties}
            >
              <ellipse rx="4.6" ry="6.4" fill={`url(#${id}-drop)`} />
            </g>
          </g>
        ))}
      </Card>

      {/* Rain */}
      <Card id={id} x={PANELS[1]!} label="Rain">
        <Painted src="/moisture/rain.webp" offset={-250} />
        {rain.map((r, i) => (
          <g key={i} transform={`translate(${r.x + 6} 14)`}>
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
        <Painted src="/moisture/ground.webp" offset={-180} />
        {rise.map((r, i) => (
          <circle
            key={i}
            cx={r.x}
            cy="330"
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
