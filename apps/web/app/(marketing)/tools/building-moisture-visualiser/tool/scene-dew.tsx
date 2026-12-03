'use client';

import { useMemo, type CSSProperties, memo } from 'react';
import { coolingStory, fixed } from '@fmstead/moisture';
import { Kit, Molecule, Stage, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

// The tumbler as painted in the plate (the plate sits in the upper band, so these are in the scene's own space).
const TOP = 47;
const BOTTOM = 290;
const edge = (y: number) => {
  const t = (y - TOP) / (BOTTOM - TOP);
  return { left: 335 + t * 4, right: 465 - t * 4 };
};

/**
 * Step 3: cool it and it lets go. Room air drifts towards a cold glass. The ladder shows its humidity climbing as it cools,
 * to 100 % at the dew point, and past that the glass mists over, a photograph of the same glass fading in over the dry one.
 */
function DewSceneDrawing() {
  const id = useSceneId();
  const story = useMemo(() => coolingStory(6), []);
  const runs = useMemo(
    () => [
      { x: 366, y: 128, delay: 6.5, len: 110 },
      { x: 436, y: 118, delay: 8.5, len: 120 },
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
        sx: 20 + seeded(i + 20, 6) * 300,
      })),
    [],
  );
  const body = `M${edge(TOP).left},${TOP} L${edge(TOP).right},${TOP} L${edge(BOTTOM).right},${BOTTOM - 12} Q${edge(BOTTOM).right - 4},${BOTTOM} ${edge(BOTTOM).right - 22},${BOTTOM} L${edge(BOTTOM).left + 22},${BOTTOM} Q${edge(BOTTOM).left + 4},${BOTTOM} ${edge(BOTTOM).left},${BOTTOM - 12} Z`;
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
        <linearGradient id={`${id}-fadeX`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#000" />
          <stop offset="0.16" stopColor="#fff" />
          <stop offset="0.84" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <mask id={`${id}-fade`}>
          <rect x="100" y="-6" width="600" height="343" fill={`url(#${id}-fadeX)`} />
        </mask>
        <linearGradient id={`${id}-floorFade`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-900', 0)}
          {stop(1, 'graphite-900', 1)}
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <path d={body} />
        </clipPath>
      </defs>

      <rect width="800" height="440" fill={`url(#${id}-bg)`} />

      {/* The glass, as photographed dry and then misted, faded into the card at the sides and the foot. The misted one comes in
          over the dry one as the glass chills, and with reduced motion only the misted one is seen. */}
      <g aria-hidden="true">
        <image
          href="/moisture/glass.webp"
          x="100"
          y="-6"
          width="600"
          height="343"
          preserveAspectRatio="xMidYMid slice"
          mask={`url(#${id}-fade)`}
        />
        <image
          href="/moisture/glass-misted.webp"
          x="100"
          y="-6"
          width="600"
          height="343"
          preserveAspectRatio="xMidYMid slice"
          mask={`url(#${id}-fade)`}
          className={styles.scReveal}
          data-once=""
          style={{ animationDelay: '3s', animationDuration: '4s' }}
        />
        <rect
          x="0"
          y="-6"
          width="800"
          height="343"
          style={{ fill: 'var(--graphite-950)', opacity: 0.32 }}
          mask={`url(#${id}-fade)`}
        />
        <rect x="0" y="240" width="800" height="92" fill={`url(#${id}-floorFade)`} />
      </g>

      {/* The cold the glass gives off, reaching into the room. */}
      <ellipse cx="400" cy="180" rx="300" ry="170" fill={`url(#${id}-cold)`} opacity="0.55" />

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
            <Molecule id={id} x={-20} y={0} size={m.size} loop={false} />
          </g>
        </g>
      ))}

      {/* Two drops that run down the misted glass. The rest of the water on it is in the photograph. */}
      <g clipPath={`url(#${id}-clip)`}>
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

      <text x="400" y="30" textAnchor="middle" className={styles.scSmall}>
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
