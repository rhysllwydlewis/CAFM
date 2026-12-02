'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { Kit, Molecule, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

/**
 * Step 1: air carries water. A shaft of window light shows what is always there and never seen: water vapour, drawn as
 * molecules drifting in the beam, and fainter ones in the dark around it.
 */
function AirSceneDrawing({ label = true }: { label?: boolean }) {
  const id = useSceneId();
  const lit = useMemo(() => {
    // Molecules are placed one at a time, and a place too close to one already there is passed over, so they do not pile up.
    const out: Array<{
      x: number;
      y: number;
      size: number;
      opacity: number;
      dx: number;
      dy: number;
      rot: number;
      dur: number;
      delay: number;
    }> = [{ x: 610, y: 292, size: 1.55, opacity: 1, dx: 18, dy: -14, rot: 24, dur: 7, delay: -2 }];
    for (let i = 0; out.length < 24 && i < 400; i++) {
      const x = 350 + seeded(i, 1) * 410;
      const top = 52 + ((x - 320) / 480) * 188;
      const bottom = 330 + ((x - 320) / 480) * 108;
      const y = top + 16 + seeded(i, 2) * (bottom - top - 32);
      const depth = seeded(i, 3);
      const size = 0.55 + depth * 0.85;
      if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 46 + 14 * (o.size + size))) continue;
      out.push({
        x,
        y,
        size,
        opacity: 0.5 + depth * 0.5,
        dx: (seeded(i, 4) - 0.5) * 60,
        dy: (seeded(i, 5) - 0.5) * 46,
        rot: (seeded(i, 6) - 0.5) * 90,
        dur: 5 + seeded(i, 7) * 6,
        delay: -seeded(i, 8) * 9,
      });
    }
    return out;
  }, []);
  const dark = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        x: 40 + seeded(i + 40, 1) * 720,
        y: 40 + seeded(i + 40, 2) * 340,
        size: 0.4 + seeded(i + 40, 3) * 0.5,
        dx: (seeded(i + 40, 4) - 0.5) * 50,
        dy: (seeded(i + 40, 5) - 0.5) * 40,
        rot: (seeded(i + 40, 6) - 0.5) * 70,
        dur: 7 + seeded(i + 40, 7) * 6,
        delay: -seeded(i + 40, 8) * 9,
      })),
    [],
  );
  const motes = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const x = 340 + seeded(i + 90, 1) * 430;
        const top = 52 + ((x - 320) / 480) * 188;
        const bottom = 330 + ((x - 320) / 480) * 108;
        return {
          x,
          y: top + seeded(i + 90, 2) * (bottom - top),
          r: 0.8 + seeded(i + 90, 3) * 1.6,
          dx: (seeded(i + 90, 4) - 0.5) * 30,
          dy: (seeded(i + 90, 5) - 0.5) * 30,
          dur: 6 + seeded(i + 90, 6) * 7,
          delay: -seeded(i + 90, 7) * 9,
        };
      }),
    [],
  );
  const drift = (m: { dx: number; dy: number; rot?: number; dur: number; delay: number }) =>
    ({
      '--dx': `${m.dx}px`,
      '--dy': `${m.dy}px`,
      '--rot': `${m.rot ?? 0}deg`,
      animationDuration: `${m.dur}s`,
      animationDelay: `${m.delay}s`,
    }) as CSSProperties;

  return (
    <Stage label="A shaft of window light across a room, lit up with drifting water molecules: the invisible water vapour that is always in the air.">
      <defs>
        <Kit id={id} />
        <linearGradient id={`${id}-wall`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800')}
          {stop(1, 'graphite-950')}
        </linearGradient>
        <linearGradient id={`${id}-floor`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-700', 0.9)}
          {stop(1, 'graphite-950')}
        </linearGradient>
        <linearGradient id={`${id}-beam`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'petrol-200', 0.5)}
          {stop(0.45, 'petrol-300', 0.2)}
          {stop(1, 'petrol-300', 0.03)}
        </linearGradient>
        <linearGradient id={`${id}-sky`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'petrol-100', 0.85)}
          {stop(1, 'petrol-300', 0.35)}
        </linearGradient>
        <radialGradient id={`${id}-vignette`} cx="0.5" cy="0.45" r="0.75">
          {stop(0.55, 'graphite-950', 0)}
          {stop(1, 'graphite-950', 0.75)}
        </radialGradient>
        <filter id={`${id}-beamblur`} x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <clipPath id={`${id}-win`}>
          <rect x="82" y="52" width="226" height="276" rx="4" />
        </clipPath>
      </defs>

      <rect width="800" height="440" fill={`url(#${id}-wall)`} />
      <polygon points="0,372 800,372 800,440 0,440" fill={`url(#${id}-floor)`} />
      <line x1="0" x2="800" y1="372" y2="372" style={{ stroke: 'var(--graphite-0)', opacity: 0.08 }} />

      {/* The light: soft, wide, and brightest at the window. */}
      <polygon points="318,54 800,236 800,440 318,330" fill={`url(#${id}-beam)`} filter={`url(#${id}-beamblur)`} />
      <polygon points="318,330 800,440 560,440 318,372" fill={`url(#${id}-beam)`} opacity="0.55" />

      {/* Window */}
      <rect x="70" y="40" width="250" height="300" rx="8" style={{ fill: 'var(--graphite-700)' }} />
      <g clipPath={`url(#${id}-win)`}>
        <rect x="82" y="52" width="226" height="276" fill={`url(#${id}-sky)`} />
        <circle cx="230" cy="110" r="46" fill={`url(#${id}-warm)`} opacity="0.7" />
        <circle
          cx="230"
          cy="110"
          r="20"
          style={{ fill: 'var(--graphite-0)', opacity: 0.8 }}
          filter={`url(#${id}-soft)`}
        />
      </g>
      <g style={{ stroke: 'var(--graphite-700)' }} strokeWidth="9">
        <line x1="195" x2="195" y1="52" y2="328" />
        <line x1="82" x2="308" y1="190" y2="190" />
      </g>
      <rect
        x="82"
        y="52"
        width="226"
        height="276"
        rx="4"
        fill="none"
        style={{ stroke: 'var(--graphite-0)', opacity: 0.18 }}
      />
      <rect x="58" y="340" width="274" height="12" rx="5" style={{ fill: 'var(--graphite-600)' }} />
      <rect x="58" y="340" width="274" height="3" rx="1.5" style={{ fill: 'var(--graphite-0)', opacity: 0.2 }} />

      {/* Water vapour in the dark: always there, never seen. */}
      {dark.map((m, i) => (
        <Molecule
          key={`d${i}`}
          id={id}
          x={m.x}
          y={m.y}
          size={m.size}
          opacity={0.22}
          className={styles.scDrift}
          style={drift(m)}
        />
      ))}
      {motes.map((m, i) => (
        <circle
          key={`m${i}`}
          cx={m.x}
          cy={m.y}
          r={m.r}
          className={styles.scDrift}
          data-loop=""
          style={{ ...drift(m), fill: 'var(--graphite-0)', opacity: 0.5 }}
        />
      ))}
      {lit.map((m, i) => (
        <g key={`l${i}`}>
          <circle
            cx={m.x}
            cy={m.y}
            r={20 * m.size}
            fill={`url(#${id}-cold)`}
            opacity={m.opacity * 0.5}
            className={styles.scDrift}
            data-loop=""
            style={drift(m)}
          />
          <Molecule
            id={id}
            x={m.x}
            y={m.y}
            size={m.size}
            opacity={m.opacity}
            className={styles.scDrift}
            style={drift(m)}
          />
        </g>
      ))}

      {label && (
        <>
          {/* A label, so the picture says what it is showing. */}
          <g transform="translate(610 292)">
            <circle
              r="40"
              fill="none"
              className={styles.scRing}
              data-loop=""
              style={{ stroke: 'var(--amber-500)' }}
              strokeWidth="2"
              strokeDasharray="5 7"
            />
            <line x1="-26" y1="-32" x2="-66" y2="-78" style={{ stroke: 'var(--amber-500)' }} strokeWidth="1.6" />
            <g transform="translate(-66 -78)">
              <rect
                x="-128"
                y="-26"
                width="128"
                height="34"
                rx="17"
                style={{ fill: 'var(--graphite-900)', stroke: 'var(--amber-500)' }}
                strokeWidth="1.6"
              />
              <text x="-88" y="0" textAnchor="middle" className={styles.scChip}>
                Water vapour
              </text>
            </g>
          </g>
        </>
      )}
      <rect width="800" height="440" fill={`url(#${id}-vignette)`} pointerEvents="none" />
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const AirScene = memo(AirSceneDrawing);
