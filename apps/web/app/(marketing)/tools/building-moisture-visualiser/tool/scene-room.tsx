'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { fixed, simpleRoom } from '@fmstead/moisture';
import { Kit, Molecule, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

type Pt = readonly [number, number];
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// The room, seen into a corner. The far corner is the line down the middle; the near edges are taller.
type Wall = { tl: Pt; tr: Pt; br: Pt; bl: Pt };
const L: Wall = { tl: [-30, 14], tr: [400, 116], br: [400, 332], bl: [-30, 428] };
const R: Wall = { tl: [400, 116], tr: [830, 14], br: [830, 428], bl: [400, 332] };
const onWall = (w: Wall, u: number, v: number): Pt => lerp(lerp(w.tl, w.tr, u), lerp(w.bl, w.br, u), v);
const poly = (pts: Pt[]) => pts.map((p) => p.join(',')).join(' ');
const quad = (w: Wall, u0: number, v0: number, u1: number, v1: number) =>
  [onWall(w, u0, v0), onWall(w, u1, v0), onWall(w, u1, v1), onWall(w, u0, v1)] as Pt[];

function Card({
  id,
  x,
  y,
  temp,
  line,
  ok,
}: {
  id: string;
  x: number;
  y: number;
  temp: number;
  line: string;
  ok: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`} filter={`url(#${id}-shadow)`}>
      <rect
        width="256"
        height="86"
        rx="16"
        style={{ fill: 'var(--graphite-900)', fillOpacity: 0.94, stroke: ok ? 'var(--green-500)' : 'var(--red-500)' }}
        strokeWidth="1.8"
      />
      <circle cx="22" cy="40" r="7" style={{ fill: ok ? 'var(--green-500)' : 'var(--red-500)' }} />
      <text x="40" y="38" className={styles.scBig}>
        {fixed(temp, 1)} °C
      </text>
      <text x="40" y="68" className={styles.scSmall}>
        {line}
      </text>
    </g>
  );
}

function Pin({ at }: { at: Pt }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <circle
        r="9"
        fill="none"
        className={styles.scPulse}
        data-loop=""
        style={{ stroke: 'var(--graphite-0)' }}
        strokeWidth="2"
      />
      <circle r="4.5" style={{ fill: 'var(--graphite-0)' }} />
    </g>
  );
}

/**
 * Step 4: cold spots go first. A room seen into a corner, with the cold shown as a cool glow around the corner and the
 * window, and each marked surface labelled from the engine's numbers for the same made-up room.
 */
function RoomStepDrawing() {
  const id = useSceneId();
  const room = useMemo(() => simpleRoom(80), []);
  const by = (k: string) => room.surfaces.find((s) => s.id === k)!;
  const corner = by('externalCorner');
  const reveal = by('windowReveal');
  const inner = by('internalWall');
  const win = quad(L, 0.24, 0.2, 0.74, 0.7);
  const cornerTop = onWall(L, 1, 0.02);
  const winBottom = onWall(L, 0.49, 0.7);
  const innerSpot = onWall(R, 0.62, 0.55);
  const air = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        x: 250 + seeded(i + 60, 1) * 330,
        y: 150 + seeded(i + 60, 2) * 190,
        size: 0.7 + seeded(i + 60, 3) * 0.4,
        dx: (seeded(i + 60, 4) - 0.5) * 70,
        dy: (seeded(i + 60, 5) - 0.5) * 40,
        rot: (seeded(i + 60, 6) - 0.5) * 80,
        dur: 6 + seeded(i + 60, 7) * 5,
        delay: -seeded(i + 60, 8) * 8,
      })),
    [],
  );
  const beads = [
    ...Array.from({ length: 9 }, (_, i) => ({
      p: onWall(i % 2 ? R : L, i % 2 ? 0.015 + seeded(i, 1) * 0.04 : 0.97 + seeded(i, 1) * 0.03, 0.07 + i * 0.028),
      s: 0.5 + seeded(i, 2) * 0.5,
      d: 1 + seeded(i, 3) * 2,
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
      p: onWall(L, 0.28 + i * 0.065, 0.69 + seeded(i + 9, 1) * 0.015),
      s: 0.45 + seeded(i + 9, 2) * 0.4,
      d: 1.6 + seeded(i + 9, 3) * 2,
    })),
  ];

  return (
    <Stage label="A room seen into a corner, with the cold shown as a glow around the external corner and the window. The corner and window reveal are below the dew point, so water can form there; the internal wall is warmer and stays dry.">
      <defs>
        <Kit id={id} />
        <linearGradient id={`${id}-lw`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-900')}
          {stop(1, 'graphite-800')}
        </linearGradient>
        <linearGradient id={`${id}-rw`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-700')}
          {stop(1, 'graphite-600')}
        </linearGradient>
        <linearGradient id={`${id}-fl`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-700')}
          {stop(1, 'graphite-900')}
        </linearGradient>
        <linearGradient id={`${id}-ce`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-900')}
          {stop(1, 'graphite-700')}
        </linearGradient>
        <radialGradient id={`${id}-bead`} cx="0.38" cy="0.3" r="0.8">
          {stop(0, 'graphite-0', 0.1)}
          {stop(0.6, 'petrol-200', 0.3)}
          {stop(1, 'graphite-0', 0.7)}
        </radialGradient>
        <g id={`${id}-bead-shape`}>
          <ellipse cx="0" cy="1.4" rx="4.6" ry="5.6" fill="#000" opacity="0.3" />
          <ellipse
            cx="0"
            cy="0"
            rx="4.6"
            ry="5.6"
            fill={`url(#${id}-bead)`}
            style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.55 }}
            strokeWidth="0.7"
          />
          <ellipse cx="-1.6" cy="-2" rx="1.4" ry="1" fill="#fff" opacity="0.9" />
        </g>
        <linearGradient id={`${id}-pane`} x1="0" x2="1" y1="0" y2="1">
          {stop(0, 'petrol-100', 0.34)}
          {stop(0.5, 'petrol-300', 0.12)}
          {stop(1, 'petrol-300', 0.2)}
        </linearGradient>
        <clipPath id={`${id}-walls`}>
          <polygon points={poly([L.tl, L.tr, L.br, L.bl])} />
          <polygon points={poly([R.tl, R.tr, R.br, R.bl])} />
        </clipPath>
      </defs>

      <rect width="800" height="440" style={{ fill: 'var(--graphite-950)' }} />
      {/* Ceiling and floor */}
      <polygon points="-30,14 400,116 830,14 830,-30 -30,-30" fill={`url(#${id}-ce)`} />
      <polygon points="-30,428 400,332 830,428 830,470 -30,470" fill={`url(#${id}-fl)`} />
      <g style={{ stroke: 'var(--graphite-0)' }} strokeOpacity="0.05" strokeWidth="1.5">
        {Array.from({ length: 9 }, (_, i) => (
          <line key={i} x1={400 + (i - 4) * 14} y1="332" x2={400 + (i - 4) * 150} y2="450" />
        ))}
      </g>
      <polygon points={poly([L.tl, L.tr, L.br, L.bl])} fill={`url(#${id}-lw)`} />
      <polygon points={poly([R.tl, R.tr, R.br, R.bl])} fill={`url(#${id}-rw)`} />
      {/* Skirting */}
      <polyline
        points={poly([onWall(L, 0, 0.93), onWall(L, 1, 0.93)])}
        fill="none"
        style={{ stroke: 'var(--graphite-0)', opacity: 0.12 }}
        strokeWidth="5"
      />
      <polyline
        points={poly([onWall(R, 0, 0.93), onWall(R, 1, 0.93)])}
        fill="none"
        style={{ stroke: 'var(--graphite-0)', opacity: 0.16 }}
        strokeWidth="5"
      />

      {/* Warmth and cold, laid over the walls like a thermal image. */}
      <g clipPath={`url(#${id}-walls)`}>
        <ellipse
          cx={onWall(R, 0.62, 0.62)[0]}
          cy={onWall(R, 0.62, 0.62)[1]}
          rx="190"
          ry="150"
          fill={`url(#${id}-warm)`}
          opacity="0.55"
        />
        <ellipse
          cx="400"
          cy="150"
          rx="200"
          ry="150"
          fill={`url(#${id}-cold)`}
          opacity="0.95"
          className={styles.scBreathe}
          data-loop=""
        />
        <ellipse
          cx="215"
          cy="250"
          rx="170"
          ry="130"
          fill={`url(#${id}-cold)`}
          opacity="0.7"
          className={styles.scBreathe}
          data-loop=""
          style={{ animationDelay: '-2s' }}
        />
      </g>
      <line
        x1="400"
        y1="116"
        x2="400"
        y2="332"
        style={{ stroke: 'var(--petrol-200)' }}
        strokeOpacity="0.5"
        strokeWidth="2"
      />

      {/* Window */}
      <polygon points={poly(win)} fill={`url(#${id}-pane)`} />
      <polygon
        points={poly(win)}
        style={{ fill: 'none', stroke: 'var(--graphite-400)' }}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <polyline
        points={poly([onWall(L, 0.49, 0.2), onWall(L, 0.49, 0.7)])}
        fill="none"
        style={{ stroke: 'var(--graphite-400)' }}
        strokeWidth="3"
      />
      <polyline
        points={poly([onWall(L, 0.24, 0.45), onWall(L, 0.74, 0.45)])}
        fill="none"
        style={{ stroke: 'var(--graphite-400)' }}
        strokeWidth="3"
      />
      <polyline
        points={poly([onWall(L, 0.21, 0.72), onWall(L, 0.77, 0.72)])}
        fill="none"
        style={{ stroke: 'var(--graphite-300)' }}
        strokeWidth="6"
        strokeLinecap="round"
      />

      {/* Vapour in the room */}
      {air.map((m, i) => (
        <Molecule
          key={i}
          id={id}
          x={m.x}
          y={m.y}
          size={m.size}
          opacity={0.7}
          className={styles.scDrift}
          style={
            {
              '--dx': `${m.dx}px`,
              '--dy': `${m.dy}px`,
              '--rot': `${m.rot}deg`,
              animationDuration: `${m.dur}s`,
              animationDelay: `${m.delay}s`,
            } as CSSProperties
          }
        />
      ))}

      {/* Water forming where it is coldest */}
      {beads.map((b, i) => (
        <g key={i} transform={`translate(${b.p[0]} ${b.p[1]}) scale(${b.s})`}>
          <g className={styles.scBead} data-once="" style={{ animationDelay: `${b.d}s` }}>
            <use href={`#${id}-bead-shape`} />
          </g>
        </g>
      ))}

      {/* What the numbers say */}
      <line
        x1={cornerTop[0]}
        y1={cornerTop[1] + 20}
        x2="440"
        y2="70"
        style={{ stroke: 'var(--graphite-0)' }}
        strokeOpacity="0.6"
        strokeWidth="1.4"
      />
      <line
        x1={winBottom[0]}
        y1={winBottom[1]}
        x2="140"
        y2="330"
        style={{ stroke: 'var(--graphite-0)' }}
        strokeOpacity="0.6"
        strokeWidth="1.4"
      />
      <line
        x1={innerSpot[0]}
        y1={innerSpot[1]}
        x2="620"
        y2="298"
        style={{ stroke: 'var(--graphite-0)' }}
        strokeOpacity="0.6"
        strokeWidth="1.4"
      />
      <Pin at={[cornerTop[0], cornerTop[1] + 20]} />
      <Pin at={winBottom} />
      <Pin at={innerSpot} />
      <Card id={id} x={404} y={26} temp={corner.temperature} line="Below dew point" ok={false} />
      <Card id={id} x={40} y={330} temp={reveal.temperature} line="Below dew point" ok={false} />
      <Card id={id} x={490} y={298} temp={inner.temperature} line="Above dew point" ok />
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const RoomStep = memo(RoomStepDrawing);
