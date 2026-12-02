'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { fixed, simpleRoom } from '@fmstead/moisture';
import { Kit, Molecule, Plate, PlateShade, Stage, seeded, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

type Pt = readonly [number, number];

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
 * Step 4: cold spots go first. A photograph of the inside corner of a room, with a window and a radiator, the cold shown where it is coldest, and each
 * marked surface labelled from the engine's numbers for the same made-up room. The pins sit on the painted landmarks:
 * the corner where the two walls meet, the bottom of the window reveal, and the warm wall.
 */
function RoomStepDrawing() {
  const id = useSceneId();
  const room = useMemo(() => simpleRoom(80), []);
  const by = (k: string) => room.surfaces.find((s) => s.id === k)!;
  const corner = by('externalCorner');
  const reveal = by('windowReveal');
  const inner = by('internalWall');
  // Where each pin sits on the painted plate: the corner of the two walls, the foot of the window reveal, and the warm wall.
  const cornerPin: Pt = [375, 175];
  const sillPin: Pt = [300, 228];
  const wallPin: Pt = [636, 150];
  const air = useMemo(
    () =>
      Array.from({ length: 11 }, (_, i) => ({
        x: 330 + seeded(i + 60, 1) * 300,
        y: 60 + seeded(i + 60, 2) * 160,
        size: 0.7 + seeded(i + 60, 3) * 0.4,
        dx: (seeded(i + 60, 4) - 0.5) * 60,
        dy: (seeded(i + 60, 5) - 0.5) * 40,
        rot: (seeded(i + 60, 6) - 0.5) * 80,
        dur: 6 + seeded(i + 60, 7) * 5,
        delay: -seeded(i + 60, 8) * 8,
      })),
    [],
  );
  // Water forming where it really does first: along the foot of the cold window glass, and on the sill beneath it.
  const beads: Array<{ p: Pt; s: number; d: number }> = [
    { p: [62, 193], s: 0.7, d: 1.2 },
    { p: [112, 195], s: 0.6, d: 2.1 },
    { p: [160, 192], s: 0.7, d: 1.6 },
    { p: [214, 194], s: 0.6, d: 2.8 },
    { p: [262, 191], s: 0.7, d: 1.4 },
    { p: [96, 232], s: 0.6, d: 2.3 },
    { p: [170, 236], s: 0.7, d: 1.9 },
    { p: [248, 233], s: 0.6, d: 3.0 },
  ];

  return (
    <Stage label="A corner of a room with a window, with the cold shown as a glow around the external corner and the window. The corner and window reveal are below the dew point, so water can form there; the internal wall is warmer and stays dry.">
      <defs>
        <Kit id={id} />
        <PlateShade id={id} />
      </defs>

      <rect width="800" height="440" style={{ fill: 'var(--graphite-950)' }} />
      <Plate id={id} src="/moisture/room.webp" dim={0.3} />

      {/* Vapour in the room */}
      {air.map((m, i) => (
        <Molecule
          key={i}
          id={id}
          x={m.x}
          y={m.y}
          size={m.size}
          opacity={0.75}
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
      {(
        [
          [cornerPin, [420, 330]],
          [sillPin, [150, 330]],
          [wallPin, [640, 108]],
        ] as const
      ).map(([from, to], i) => (
        <line
          key={i}
          x1={from[0]}
          y1={from[1]}
          x2={to[0]}
          y2={to[1]}
          style={{ stroke: 'var(--graphite-0)' }}
          strokeOpacity="0.6"
          strokeWidth="1.4"
        />
      ))}
      <Pin at={cornerPin} />
      <Pin at={sillPin} />
      <Pin at={wallPin} />
      <Card id={id} x={296} y={336} temp={corner.temperature} line="Below dew point" ok={false} />
      <Card id={id} x={20} y={336} temp={reveal.temperature} line="Below dew point" ok={false} />
      <Card id={id} x={524} y={28} temp={inner.temperature} line="Above dew point" ok />
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const RoomStep = memo(RoomStepDrawing);
