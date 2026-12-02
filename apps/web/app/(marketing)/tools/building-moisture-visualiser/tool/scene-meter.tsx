'use client';

import { useEffect, useState, memo } from 'react';
import { useTween } from './anim';
import { readingColour } from './scales';
import { Kit, Stage, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

// The readings on the wall, bottom to top, from the lowest to the highest. They are made up, and on a relative scale.
const SPOTS = [
  { v: 78, y: 322 },
  { v: 62, y: 250 },
  { v: 41, y: 178 },
  { v: 26, y: 106 },
];
// Colour compares the readings with each other, lowest to highest, as the wall map does. It is not a dry, damp or wet band.
const colourOf = (v: number) => readingColour(v, 26, 78);

/**
 * Step 6: a meter compares, it does not count. A hand-held meter counts up to a reading on a relative scale, and four
 * places on a wall are compared with each other. A label says plainly that the number is not a percentage of water.
 */
function MeterStepDrawing() {
  const id = useSceneId();
  const [target, setTarget] = useState(0);
  useEffect(() => setTarget(78), []);
  const shown = Math.round(useTween(target, 2200));
  const lit = Math.round((shown / 100) * 10);

  return (
    <Stage label="A hand-held moisture meter counting up to 78 on a relative scale, beside four places on a brick wall with readings of 26, 41, 62 and 78. A label says it is not a percentage of water: the readings compare one place with another.">
      <defs>
        <Kit id={id} />
        <pattern id={`${id}-brick`} width="56" height="28" patternUnits="userSpaceOnUse">
          <rect width="56" height="28" style={{ fill: 'var(--graphite-950)' }} />
          <rect x="1.5" y="1.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-800)' }} />
          <rect x="29.5" y="1.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-700)' }} />
          <rect x="-12.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-700)' }} />
          <rect x="15.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-800)' }} />
          <rect x="43.5" y="15.5" width="25" height="11" rx="2" style={{ fill: 'var(--graphite-700)' }} />
        </pattern>
        <linearGradient id={`${id}-body`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-600')}
          {stop(0.5, 'graphite-700')}
          {stop(1, 'graphite-800')}
        </linearGradient>
        <linearGradient id={`${id}-lcd`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'petrol-950')}
          {stop(1, 'petrol-900')}
        </linearGradient>
        <radialGradient id={`${id}-spot`} cx="0.5" cy="0.5" r="0.5">
          {stop(0, 'graphite-0', 0.5)}
          {stop(1, 'graphite-0', 0)}
        </radialGradient>
        <linearGradient id={`${id}-fade`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-950', 0.95)}
          {stop(0.45, 'graphite-950', 0.2)}
          {stop(1, 'graphite-950', 0.55)}
        </linearGradient>
      </defs>

      <rect width="800" height="440" fill={`url(#${id}-brick)`} />
      <rect width="800" height="440" fill={`url(#${id}-fade)`} />

      {/* Four places on the wall, each compared with the others. */}
      <line
        x1="590"
        x2="590"
        y1="106"
        y2="322"
        style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.25 }}
        strokeWidth="2"
        strokeDasharray="3 8"
        strokeLinecap="round"
      />
      {SPOTS.map((s, i) => (
        <g
          key={s.v}
          transform={`translate(590 ${s.y})`}
          className={styles.scReveal}
          data-once=""
          style={{ animationDelay: `${0.6 + i * 0.35}s` }}
        >
          <circle r="46" fill={`url(#${id}-spot)`} style={{ opacity: 0.4 }} />
          <circle r="30" style={{ fill: colourOf(s.v), fillOpacity: 0.28, stroke: colourOf(s.v) }} strokeWidth="3" />
          <text y="8" textAnchor="middle" className={styles.scBig}>
            {s.v}
          </text>
        </g>
      ))}
      <g transform="translate(650 150)">
        <rect
          width="132"
          height="42"
          rx="21"
          style={{ fill: 'var(--graphite-900)', stroke: 'var(--amber-500)' }}
          strokeWidth="2"
        />
        <text x="75" y="35" textAnchor="middle" className={styles.scChip}>
          % water
        </text>
        <line
          x1="14"
          y1="36"
          x2="118"
          y2="6"
          style={{ stroke: 'var(--amber-500)' }}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>

      {/* The meter */}
      <g transform="translate(70 40) rotate(-5 110 190)" filter={`url(#${id}-shadow)`}>
        <rect
          width="230"
          height="350"
          rx="34"
          fill={`url(#${id}-body)`}
          style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.2 }}
          strokeWidth="1.6"
        />
        <rect
          x="8"
          y="8"
          width="214"
          height="334"
          rx="28"
          fill="none"
          style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.08 }}
        />
        <rect
          x="26"
          y="28"
          width="178"
          height="122"
          rx="16"
          fill={`url(#${id}-lcd)`}
          style={{ stroke: 'var(--graphite-950)' }}
          strokeWidth="3"
        />
        <ellipse cx="115" cy="86" rx="70" ry="38" fill={`url(#${id}-cold)`} opacity="0.55" />
        <text x="115" y="104" textAnchor="middle" className={styles.scLcd}>
          {shown}
        </text>
        <text x="115" y="136" textAnchor="middle" className={styles.scLcdSmall}>
          relative scale
        </text>
        <rect x="34" y="34" width="162" height="9" rx="4" style={{ fill: 'var(--graphite-0)', opacity: 0.06 }} />
        {/* A row of lights that fill as the reading climbs. */}
        {Array.from({ length: 10 }, (_, i) => (
          <rect
            key={i}
            x={30 + i * 17.6}
            y="176"
            width="13"
            height="26"
            rx="4"
            style={{
              fill: i < lit ? 'var(--petrol-300)' : 'var(--graphite-900)',
              stroke: 'var(--graphite-950)',
            }}
            strokeWidth="1.5"
          />
        ))}
        <circle
          cx="70"
          cy="262"
          r="22"
          style={{ fill: 'var(--graphite-800)', stroke: 'var(--graphite-0)', strokeOpacity: 0.16 }}
          strokeWidth="1.6"
        />
        <circle
          cx="160"
          cy="262"
          r="22"
          style={{ fill: 'var(--graphite-800)', stroke: 'var(--graphite-0)', strokeOpacity: 0.16 }}
          strokeWidth="1.6"
        />
        <rect x="60" y="256" width="20" height="12" rx="3" style={{ fill: 'var(--graphite-0)', opacity: 0.4 }} />
        <circle cx="160" cy="262" r="8" style={{ fill: 'var(--petrol-300)' }} />
        <rect x="84" y="346" width="10" height="44" rx="3" style={{ fill: 'var(--graphite-300)' }} />
        <rect x="136" y="346" width="10" height="44" rx="3" style={{ fill: 'var(--graphite-300)' }} />
      </g>
    </Stage>
  );
}

/** Held as it is while the view around it changes, so Pause and Play do not restart its animations. */
export const MeterStep = memo(MeterStepDrawing);
