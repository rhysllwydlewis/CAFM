'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { coolingStory, fixed } from '@fmstead/moisture';
import { Kit, Molecule, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

// The tumbler: straight sides that taper a little, drawn between these heights.
const TOP = 78;
const BOTTOM = 292;
const edge = (y: number) => {
  const t = (y - TOP) / (BOTTOM - TOP);
  return { left: 470 + t * 16, right: 650 - t * 16 };
};

/**
 * Step 3: cool it and it lets go. Room air drifts towards a cold glass. The ladder shows its humidity climbing as it cools,
 * to 100 % at the dew point, and past that water forms on the glass as beads that grow and run.
 */
function DewSceneDrawing() {
  const id = useSceneId();
  const story = useMemo(() => coolingStory(6), []);
  const beads = useMemo(
    () =>
      Array.from({ length: 44 }, (_, i) => {
        // Most beads sit on the empty upper part of the glass, where they read as water on the outside and not as bubbles.
        const upper = seeded(i, 9) < 0.62;
        const y = upper ? TOP + 22 + seeded(i, 1) * 74 : 170 + seeded(i, 1) * (BOTTOM - 190);
        const e = edge(y);
        const x = e.left + 12 + seeded(i, 2) * (e.right - e.left - 24);
        return { x, y, s: 0.55 + seeded(i, 3) * 0.95, delay: 3.4 + seeded(i, 4) * 3.6 };
      }),
    [],
  );
  const runs = useMemo(
    () => [
      { x: 520, y: 120, delay: 6.0, len: 120 },
      { x: 575, y: 150, delay: 7.5, len: 110 },
      { x: 612, y: 130, delay: 9.0, len: 130 },
    ],
    [],
  );
  const air = useMemo(
    () =>
      Array.from({ length: 15 }, (_, i) => ({
        y: 90 + seeded(i + 20, 1) * 190,
        size: 0.8 + seeded(i + 20, 2) * 0.6,
        delay: -seeded(i + 20, 3) * 9,
        dur: 8 + seeded(i + 20, 4) * 4,
        bob: (seeded(i + 20, 5) - 0.5) * 36,
        // Where it rests when nothing moves: spread across the room instead of stacked at the start.
        sx: 20 + seeded(i + 20, 6) * 330,
      })),
    [],
  );
  const body = `M${edge(TOP).left},${TOP} L${edge(TOP).right},${TOP} L${edge(BOTTOM).right},${BOTTOM - 12} Q${edge(BOTTOM).right - 4},${BOTTOM} ${edge(BOTTOM).right - 22},${BOTTOM} L${edge(BOTTOM).left + 22},${BOTTOM} Q${edge(BOTTOM).left + 4},${BOTTOM} ${edge(BOTTOM).left},${BOTTOM - 12} Z`;
  const water = `M${edge(160).left},160 L${edge(160).right},160 L${edge(BOTTOM).right},${BOTTOM - 12} Q${edge(BOTTOM).right - 4},${BOTTOM} ${edge(BOTTOM).right - 22},${BOTTOM} L${edge(BOTTOM).left + 22},${BOTTOM} Q${edge(BOTTOM).left + 4},${BOTTOM} ${edge(BOTTOM).left},${BOTTOM - 12} Z`;
  const nodeX = (i: number) => 96 + i * 118;

  return (
    <Stage
      label={`Room air at ${fixed(story.start.dryBulb, 0)} degrees and ${fixed(story.start.relativeHumidity, 0)} percent humidity drifting towards a cold glass at ${fixed(story.surfaceTemperature, 1)} degrees. As it cools its humidity climbs to 100 percent at the dew point, ${fixed(story.dewPoint, 1)} degrees, and beads of water form on the glass.`}
    >
      <defs>
        <Kit id={id} />
        <linearGradient id={`${id}-bg`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800')}
          {stop(1, 'graphite-950')}
        </linearGradient>
        <linearGradient id={`${id}-table`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-700')}
          {stop(1, 'graphite-950')}
        </linearGradient>
        <linearGradient id={`${id}-track`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'amber-500', 0.85)}
          {stop(0.55, 'amber-600', 0.5)}
          {stop(1, 'petrol-400', 0.9)}
        </linearGradient>
        <radialGradient id={`${id}-bead`} cx="0.38" cy="0.3" r="0.8">
          {stop(0, 'graphite-0', 0.08)}
          {stop(0.6, 'petrol-200', 0.22)}
          {stop(1, 'graphite-0', 0.55)}
        </radialGradient>
        <g id={`${id}-bead-shape`}>
          <ellipse cx="0" cy="1.5" rx="5" ry="6" fill="#000" opacity="0.28" />
          <ellipse
            cx="0"
            cy="0"
            rx="5"
            ry="6"
            fill={`url(#${id}-bead)`}
            style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.5 }}
            strokeWidth="0.7"
          />
          <ellipse cx="-1.7" cy="-2.2" rx="1.5" ry="1.1" fill="#fff" opacity="0.85" />
        </g>
        <linearGradient id={`${id}-mist`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-0', 0.2)}
          {stop(1, 'graphite-0', 0.04)}
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={body} />
        </clipPath>
      </defs>

      <rect width="800" height="440" fill={`url(#${id}-bg)`} />
      <rect y="298" width="800" height="142" fill={`url(#${id}-table)`} />
      <line x1="0" x2="800" y1="298" y2="298" style={{ stroke: 'var(--graphite-0)', opacity: 0.1 }} />

      {/* The cold the glass gives off, reaching into the room. */}
      <ellipse cx="560" cy="200" rx="300" ry="210" fill={`url(#${id}-cold)`} opacity="0.85" />
      <ellipse cx="560" cy="306" rx="120" ry="11" fill="#000" opacity="0.5" filter={`url(#${id}-soft)`} />

      {/* Room air, drifting towards the glass and gone when it reaches it. */}
      {air.map((m, i) => (
        <g key={i} transform={`translate(0 ${m.y})`}>
          <g
            className={styles.scFlow}
            data-loop=""
            style={
              {
                animationDuration: `${m.dur}s`,
                animationDelay: `${m.delay}s`,
                '--bob': `${m.bob}px`,
                '--sx': `${m.sx}px`,
              } as CSSProperties
            }
          >
            <Molecule id={id} x={70} y={0} size={m.size} loop={false} />
          </g>
        </g>
      ))}

      {/* The glass */}
      <path d={water} fill={`url(#${id}-water)`} />
      <ellipse
        cx="560"
        cy="160"
        rx={(edge(160).right - edge(160).left) / 2}
        ry="7"
        style={{ fill: 'var(--petrol-200)' }}
        opacity="0.55"
      />
      <path
        d={body}
        fill={`url(#${id}-glass)`}
        style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.4 }}
        strokeWidth="1.8"
      />
      <ellipse
        cx="560"
        cy={TOP}
        rx={(edge(TOP).right - edge(TOP).left) / 2}
        ry="9"
        fill="none"
        style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.45 }}
        strokeWidth="1.6"
      />
      <rect
        x={edge(TOP).left + 14}
        y={TOP + 18}
        width="9"
        height="150"
        rx="4.5"
        style={{ fill: 'var(--graphite-0)', opacity: 0.2 }}
      />
      <rect
        x={edge(TOP).right - 22}
        y={TOP + 26}
        width="4"
        height="90"
        rx="2"
        style={{ fill: 'var(--graphite-0)', opacity: 0.12 }}
      />

      {/* A faint mist over the glass as it chills. */}
      <path
        d={body}
        fill={`url(#${id}-mist)`}
        className={styles.scReveal}
        data-once=""
        style={{ animationDelay: '3s', animationDuration: '3s' }}
      />

      {/* Water forming on the glass: beads that come up one by one, and a few that grow and run. */}
      <g clipPath={`url(#${id}-clip)`}>
        {beads.map((b, i) => (
          <g key={i} transform={`translate(${b.x} ${b.y}) scale(${b.s})`}>
            <g className={styles.scBead} data-once="" style={{ animationDelay: `${b.delay}s` }}>
              <use href={`#${id}-bead-shape`} />
            </g>
          </g>
        ))}
        {runs.map((r, i) => (
          <g key={`r${i}`} transform={`translate(${r.x} ${r.y})`}>
            <g
              className={styles.scRun}
              data-loop=""
              style={{ animationDelay: `${r.delay}s`, '--len': `${r.len}px` } as CSSProperties}
            >
              <rect
                x="-1.6"
                y="-60"
                width="3.2"
                height="60"
                rx="1.6"
                style={{ fill: 'var(--graphite-0)', opacity: 0.22 }}
              />
              <g transform="scale(1.5)">
                <use href={`#${id}-bead-shape`} />
              </g>
            </g>
          </g>
        ))}
      </g>

      <text x="560" y="52" textAnchor="middle" className={styles.scSmall}>
        Cold glass, {fixed(story.surfaceTemperature, 1)} °C
      </text>

      {/* The air cooling, step by step: its humidity climbs to 100 % at the dew point. */}
      <g>
        <rect x="64" y="352" width="580" height="8" rx="4" fill={`url(#${id}-track)`} opacity="0.9" />
        {story.stages.map((s, i) => (
          <g key={i} className={styles.scReveal} data-once="" style={{ animationDelay: `${0.4 + i * 0.5}s` }}>
            {s.saturated && <circle cx={nodeX(i)} cy="356" r="26" fill={`url(#${id}-cold)`} />}
            <circle
              cx={nodeX(i)}
              cy="356"
              r="11"
              style={{
                fill: s.saturated ? 'var(--petrol-200)' : 'var(--graphite-900)',
                stroke: s.saturated ? 'var(--graphite-0)' : 'var(--amber-500)',
              }}
              strokeWidth="3"
            />
            <text x={nodeX(i)} y="334" textAnchor="middle" className={s.saturated ? styles.scBigAccent : styles.scBig}>
              {fixed(s.relativeHumidity, 0)} %
            </text>
            <text x={nodeX(i)} y="394" textAnchor="middle" className={styles.scSmall}>
              {fixed(s.temperature, 1)} °
            </text>
          </g>
        ))}
        <g className={styles.scReveal} data-once="" style={{ animationDelay: `${0.4 + 5 * 0.5 + 0.3}s` }}>
          <text x={nodeX(5)} y="424" textAnchor="middle" className={styles.scAccentSmall}>
            Dew point
          </text>
        </g>
      </g>
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const DewScene = memo(DewSceneDrawing);
