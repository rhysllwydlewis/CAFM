'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { Kit, Molecule, Plate, PlateShade, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

/**
 * Step 1: air carries water. A shaft of window light shows what is always there and never seen: water vapour, drawn as
 * molecules drifting in the beam, and fainter ones in the dark around it.
 */
function AirSceneDrawing({ label = true, cover = false }: { label?: boolean; cover?: boolean }) {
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
    }> = [{ x: 470, y: 300, size: 1.55, opacity: 1, dx: 18, dy: -14, rot: 24, dur: 7, delay: -2 }];
    for (let i = 0; out.length < 14 && i < 400; i++) {
      // The sunlight in the photograph comes in at the window on the left and lands on the floor in the middle of the room.
      const x = 120 + seeded(i, 1) * 400;
      const top = 130 + (x - 120) * 0.1;
      const bottom = 385;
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
      Array.from({ length: 22 }, (_, i) => {
        const x = 120 + seeded(i + 90, 1) * 400;
        const top = 130 + (x - 120) * 0.1;
        const bottom = 385;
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
    <Stage
      cover={cover}
      label="A shaft of window light across a room, lit up with drifting water molecules: the invisible water vapour that is always in the air."
    >
      <defs>
        <Kit id={id} />
        <PlateShade id={id} />
        <radialGradient id={`${id}-vignette`} cx="0.5" cy="0.45" r="0.75">
          {stop(0.55, 'graphite-950', 0)}
          {stop(1, 'graphite-950', 0.75)}
        </radialGradient>
      </defs>

      <Plate id={id} src="/moisture/air.webp" dim={0.38} />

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
          <g transform="translate(470 300)">
            <circle
              r="40"
              fill="none"
              className={styles.scRing}
              data-loop=""
              style={{ stroke: 'var(--amber-500)' }}
              strokeWidth="2"
              strokeDasharray="5 7"
            />
            <line x1="0" y1="-42" x2="0" y2="-150" style={{ stroke: 'var(--amber-500)' }} strokeWidth="1.6" />
          </g>
          <g transform="translate(470 142)">
            <rect
              x="-92"
              y="-24"
              width="184"
              height="48"
              rx="24"
              style={{ fill: 'var(--graphite-900)', stroke: 'var(--amber-500)' }}
              strokeWidth="1.8"
            />
            <text x="0" y="8" textAnchor="middle" className={styles.scChip}>
              Water vapour
            </text>
          </g>
        </>
      )}
      <rect width="800" height="440" fill={`url(#${id}-vignette)`} pointerEvents="none" />
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const AirScene = memo(AirSceneDrawing);
