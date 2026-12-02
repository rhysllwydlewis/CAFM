'use client';

import { useEffect, useRef, useState, memo } from 'react';
import { fixed, warmCool } from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Kit, Molecule, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

// Fourteen molecules on a loose grid, so they spread out evenly when the space grows instead of bunching up.
const MOLECULES = Array.from({ length: 15 }, (_, i) => ({
  nx: ((i % 5) + 0.5 + (seeded(i, 1) - 0.5) * 0.7) / 5,
  ny: (Math.floor(i / 5) + 0.5 + (seeded(i, 2) - 0.5) * 0.7) / 3,
  dx: (seeded(i, 4) - 0.5) * 30,
  dy: (seeded(i, 5) - 0.5) * 26,
  rot: (seeded(i, 6) - 0.5) * 80,
  dur: 4 + seeded(i, 7) * 4,
  delay: -seeded(i, 8) * 6,
})).filter((_, i) => i !== 7);

/** The most warm-up and cool-down the picture swings through, in degrees. */
const COLD = 10;
const HOT = 24;

function Panel({ id, t }: { id: string; t: number }) {
  const p = warmCool(t);
  const f = Math.min(1, Math.max(0, (t - COLD) / (HOT - COLD)));
  const w = 150 + p.capacity * 14;
  const left = 380 - w / 2;
  const top = 84;
  const h = 252;
  const rh = Math.min(100, p.relativeHumidity);
  const mercury = 20 + f * 190;
  return (
    <g>
      {/* The air's mood: a cool or warm glow behind everything. */}
      <ellipse cx="380" cy="230" rx="330" ry="190" fill={`url(#${id}-cold)`} opacity={(1 - f) * 0.7} />
      <ellipse cx="380" cy="230" rx="330" ry="190" fill={`url(#${id}-warm)`} opacity={f * 0.75} />

      {/* The volume: the same water in a space that grows as it warms. */}
      <ellipse
        cx="380"
        cy={top + h + 22}
        rx={w / 2 + 24}
        ry="14"
        fill="#000"
        opacity="0.4"
        filter={`url(#${id}-soft)`}
      />
      <rect
        x={left}
        y={top}
        width={w}
        height={h}
        rx="40"
        fill={`url(#${id}-glass)`}
        style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.32 }}
        strokeWidth="1.6"
        filter={`url(#${id}-shadow)`}
      />
      <rect
        x={left + 14}
        y={top + 14}
        width="10"
        height={h * 0.55}
        rx="5"
        style={{ fill: 'var(--graphite-0)', opacity: 0.22 }}
      />
      {MOLECULES.map((m, i) => (
        <Molecule
          key={i}
          id={id}
          x={left + 36 + m.nx * (w - 72)}
          y={top + 36 + m.ny * (h - 72)}
          size={0.95}
          className={styles.scDrift}
          style={
            {
              '--dx': `${m.dx}px`,
              '--dy': `${m.dy}px`,
              '--rot': `${m.rot}deg`,
              animationDuration: `${m.dur}s`,
              animationDelay: `${m.delay}s`,
            } as React.CSSProperties
          }
        />
      ))}
      {/* How much it could hold, as a measure along the bottom. */}
      <g style={{ stroke: 'var(--amber-500)' }} strokeWidth="2">
        <line x1={left} x2={left + w} y1={top + h + 48} y2={top + h + 48} />
        <line x1={left} x2={left} y1={top + h + 40} y2={top + h + 56} />
        <line x1={left + w} x2={left + w} y1={top + h + 40} y2={top + h + 56} />
      </g>
      <text x="380" y={top + h + 78} textAnchor="middle" className={styles.scSmall}>
        What the air could hold
      </text>

      {/* Thermometer */}
      <g transform="translate(88 -8)">
        <rect
          x="-15"
          y="84"
          width="30"
          height="250"
          rx="15"
          style={{ fill: 'var(--graphite-900)', stroke: 'var(--graphite-600)' }}
          strokeWidth="2"
        />
        <circle
          cx="0"
          cy="338"
          r="30"
          style={{ fill: 'var(--graphite-900)', stroke: 'var(--graphite-600)' }}
          strokeWidth="2"
        />
        <rect x="-15" y="84" width="30" height="250" rx="15" fill={`url(#${id}-glass)`} />
        <circle cx="0" cy="338" r="22" style={{ fill: 'var(--petrol-400)' }} />
        <circle cx="0" cy="338" r="22" style={{ fill: 'var(--red-500)', opacity: f }} />
        <rect x="-7" y={334 - mercury} width="14" height={mercury + 4} rx="7" style={{ fill: 'var(--petrol-400)' }} />
        <rect
          x="-7"
          y={334 - mercury}
          width="14"
          height={mercury + 4}
          rx="7"
          style={{ fill: 'var(--red-500)', opacity: f }}
        />
        <rect
          x="-4"
          y={334 - mercury + 4}
          width="3"
          height={Math.max(0, mercury - 12)}
          rx="1.5"
          style={{ fill: 'var(--graphite-0)', opacity: 0.45 }}
        />
        <text x="0" y="404" textAnchor="middle" className={styles.scBig}>
          {fixed(t, 0)} °C
        </text>
      </g>

      {/* How full it is */}
      <g transform="translate(694 200)">
        <circle r="76" fill="none" style={{ stroke: 'var(--graphite-700)' }} strokeWidth="16" />
        <circle
          r="76"
          fill="none"
          pathLength="100"
          strokeDasharray={`${rh} 100`}
          strokeLinecap="round"
          strokeWidth="16"
          transform="rotate(-90)"
          style={{ stroke: rh > 85 ? 'var(--amber-500)' : 'var(--petrol-300)' }}
        />
        <circle r="56" fill={`url(#${id}-glass)`} opacity="0.5" />
        <text y="22" textAnchor="middle" className={styles.scHuge}>
          {fixed(rh, 0)}
        </text>
        <text y="-30" textAnchor="middle" className={styles.scSmall}>
          full
        </text>
        <text x="40" y="22" className={styles.scSmall}>
          %
        </text>
      </g>
    </g>
  );
}

/** Step 2: the same water in air that warms and cools. The space it could fill grows and the percentage full falls. */
function WarmSceneDrawing({ paused }: { paused: boolean }) {
  const id = useSceneId();
  const reduced = useReducedMotion();
  const [t, setT] = useState(COLD);
  const [hand, setHand] = useState(COLD);
  // How far through its cycle the picture is, so Play carries on from where Pause stopped it.
  const elapsed = useRef(0);
  useEffect(() => {
    if (reduced || paused) return;
    const start = performance.now() - elapsed.current;
    let frame = 0;
    const tick = (now: number) => {
      elapsed.current = now - start;
      const phase = (elapsed.current / 1000 / 10) % 1;
      setT(COLD + (HOT - COLD) * (0.5 - 0.5 * Math.cos(phase * 2 * Math.PI)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced, paused]);

  const stage = (
    <Stage label="The same amount of water in air at different temperatures. As the air warms, the space it could fill grows and the percentage full falls; as it cools the space shrinks and the percentage rises.">
      <defs>
        <Kit id={id} />
        <linearGradient id={`${id}-bg`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800')}
          {stop(1, 'graphite-950')}
        </linearGradient>
      </defs>
      <rect width="800" height="440" fill={`url(#${id}-bg)`} />
      <Panel id={id} t={reduced ? hand : t} />
    </Stage>
  );
  if (!reduced) return stage;
  // With reduced motion nothing swings by itself: the person sets the temperature, and the picture follows.
  return (
    <div>
      {stage}
      <label className={styles.simpleSlider}>
        <span>Temperature</span>
        <input
          type="range"
          min={COLD}
          max={HOT}
          step="0.5"
          value={hand}
          onChange={(e) => setHand(Number(e.target.value))}
          aria-valuetext={`${fixed(hand, 1)} degrees`}
        />
        <output>{fixed(hand, 1)} °C</output>
      </label>
    </div>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const WarmScene = memo(WarmSceneDrawing);
