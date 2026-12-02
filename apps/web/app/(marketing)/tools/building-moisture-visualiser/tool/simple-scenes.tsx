'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { coolingStory, fixed, simpleRoom, warmCool } from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { RoomScene } from './room-scene';
import styles from '../tool.module.css';

/**
 * The pictures in the simple view. Each is drawn from the engine's own numbers (see basic.ts in the moisture package),
 * with made-up readings, and each is an illustration: none is a measurement or a real building. With reduced motion
 * every one shows its finished state and stands still.
 */

/** A number between 0 and 1 that is always the same for the same dot, so the picture is the same every time. */
const seeded = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Water vapour: dots drifting about in a room, a few more at a time as the picture is held. */
export function VapourScene() {
  const reduced = useReducedMotion();
  const dots = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        x: 90 + seeded(i, 1) * 620,
        y: 70 + seeded(i, 2) * 260,
        dx: (seeded(i, 3) - 0.5) * 120,
        dy: (seeded(i, 4) - 0.5) * 90,
        dur: 5 + seeded(i, 5) * 5,
        delay: -seeded(i, 6) * 8,
      })),
    [],
  );
  return (
    <svg
      viewBox="0 0 800 400"
      className={styles.simpleSvg}
      role="img"
      aria-label="Dots drifting through a room, standing for the water vapour that is always in the air"
    >
      <rect x="60" y="40" width="680" height="320" rx="18" className={styles.simpleRoom} />
      {dots.map((d, i) => (
        <circle
          key={i}
          cx={d.x}
          cy={d.y}
          r="5"
          className={styles.simpleDot}
          data-reduced={reduced}
          style={
            {
              '--dx': `${d.dx}px`,
              '--dy': `${d.dy}px`,
              animationDuration: `${d.dur}s`,
              animationDelay: `${d.delay}s`,
            } as CSSProperties
          }
        />
      ))}
    </svg>
  );
}

const JAR_TOP = 40;
const JAR_H = 300;
const JAR_MAX = 20; // g/kg at the top of the jar

function Jar({ temperature, x }: { temperature: number; x: number }) {
  const p = warmCool(temperature);
  const y = (g: number) => JAR_TOP + JAR_H - (Math.min(g, JAR_MAX) / JAR_MAX) * JAR_H;
  const dots = 16;
  return (
    <g>
      <rect x={x} y={JAR_TOP} width="170" height={JAR_H} rx="8" className={styles.jarGlass} />
      <rect x={x} y={y(p.water)} width="170" height={JAR_TOP + JAR_H - y(p.water)} className={styles.jarFill} />
      {Array.from({ length: dots }, (_, i) => (
        <circle
          key={i}
          cx={x + 28 + (i % 4) * 38 + (Math.floor(i / 4) % 2) * 10}
          cy={JAR_TOP + JAR_H - 16 - Math.floor(i / 4) * 17}
          r="5"
          className={styles.jarDot}
        />
      ))}
      <line x1={x - 8} x2={x + 178} y1={y(p.capacity)} y2={y(p.capacity)} className={styles.capacityLine} />
      <text x={x + 85} y={JAR_TOP + JAR_H + 34} textAnchor="middle" className={styles.simpleBig}>
        {fixed(p.relativeHumidity, 0)} %
      </text>
      <text x={x + 85} y={JAR_TOP + JAR_H + 58} textAnchor="middle" className={styles.simpleSmall}>
        {fixed(temperature, 0)} °C
      </text>
    </g>
  );
}

/** The same water in air that warms and cools: the jar gets bigger and smaller, the water does not change. */
export function WarmCoolScene({ paused }: { paused: boolean }) {
  const reduced = useReducedMotion();
  const [t, setT] = useState(10);
  // How far through its cycle the jar is, so Play carries on from where Pause stopped it.
  const elapsed = useRef(0);
  useEffect(() => {
    if (reduced || paused) return;
    const start = performance.now() - elapsed.current;
    let frame = 0;
    const tick = (now: number) => {
      elapsed.current = now - start;
      const p = (elapsed.current / 1000 / 9) % 1;
      setT(10 + 14 * (0.5 - 0.5 * Math.cos(p * 2 * Math.PI)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced, paused]);
  return (
    <svg
      viewBox="0 0 800 440"
      className={styles.simpleSvg}
      role="img"
      aria-label="A jar with the same amount of water in it. As the air warms the jar gets bigger and the percentage full falls; as it cools the jar shrinks and the percentage rises."
    >
      {reduced ? (
        <>
          <Jar temperature={10} x={170} />
          <Jar temperature={24} x={460} />
        </>
      ) : (
        <Jar temperature={t} x={315} />
      )}
      {!reduced && (
        <text x="530" y="108" className={styles.simpleSmall}>
          Dashed line: the most it could hold
        </text>
      )}
    </svg>
  );
}

/** Room air cooling towards a cold surface: its humidity climbs to 100 % at the dew point, and water forms beyond it. */
export function CoolingScene() {
  const reduced = useReducedMotion();
  const story = useMemo(() => coolingStory(6), []);
  const cell = 100;
  const x0 = 50;
  return (
    <svg
      viewBox="0 0 800 400"
      className={styles.simpleSvg}
      role="img"
      aria-label={`Room air at ${fixed(story.start.dryBulb, 0)} degrees and ${fixed(story.start.relativeHumidity, 0)} percent humidity cooling towards a surface at ${fixed(story.surfaceTemperature, 1)} degrees. Its humidity rises to 100 percent at the dew point, ${fixed(story.dewPoint, 1)} degrees, and water forms on the surface.`}
    >
      {story.stages.map((s, i) => {
        const warmth = (s.temperature - story.surfaceTemperature) / (story.start.dryBulb - story.surfaceTemperature);
        return (
          <g key={i} className={styles.simpleStage} data-reduced={reduced} style={{ animationDelay: `${i * 0.6}s` }}>
            <rect
              x={x0 + i * cell}
              y="90"
              width={cell}
              height="200"
              fill={s.saturated ? 'var(--petrol-400)' : 'var(--amber-600)'}
              opacity={0.18 + 0.5 * (s.saturated ? 0.5 : warmth * 0.5)}
            />
            <text x={x0 + i * cell + cell / 2} y="330" textAnchor="middle" className={styles.simpleBig}>
              {fixed(s.relativeHumidity, 0)} %
            </text>
            <text x={x0 + i * cell + cell / 2} y="354" textAnchor="middle" className={styles.simpleSmall}>
              {fixed(s.temperature, 1)} °
            </text>
          </g>
        );
      })}
      <rect x={x0 + 6 * cell} y="90" width="60" height="200" className={styles.simpleColdSurface} />
      {Array.from({ length: 6 }, (_, i) => (
        <ellipse
          key={i}
          cx={x0 + 6 * cell + 14 + (i % 2) * 28}
          cy={120 + i * 28}
          rx="5"
          ry="7"
          className={styles.simpleDroplet}
          data-reduced={reduced}
          style={{ animationDelay: `${6 * 0.6 + i * 0.25}s` }}
        />
      ))}
      <text x={x0} y="70" className={styles.simpleSmall}>
        Room air
      </text>
      <text x={x0 + 6 * cell + 30} y="70" textAnchor="middle" className={styles.simpleSmall}>
        Cold surface
      </text>
      <text x={x0 + 6 * cell + 30} y="314" textAnchor="middle" className={styles.simpleSmall}>
        {fixed(story.surfaceTemperature, 1)} °
      </text>
    </svg>
  );
}

/** The full tool's own room view, with made-up readings: the cold corner and window reveal are below the dew point. */
export function RoomSimple({ paused }: { paused: boolean }) {
  const room = useMemo(() => simpleRoom(80), []);
  return (
    <RoomScene
      air={room.air}
      insideTemperature={room.air.dryBulb}
      outsideTemperature={room.outsideTemperature}
      surfaces={room.surfaces}
      mode="humidity"
      selectedId={null}
      onSelect={() => undefined}
      threshold={80}
      paused={paused}
      label="A room with each surface coloured by how damp the air next to it is. The cold corner and window reveal are below the dew point."
    />
  );
}

/** Three other ways a wall gets wet. They are drawn side by side and each moves in its own way. */
export function OtherSourcesScene() {
  const reduced = useReducedMotion();
  return (
    <svg
      viewBox="0 0 800 400"
      className={styles.simpleSvg}
      role="img"
      aria-label="Three pictures: a pipe leaking, rain falling on a wall, and moisture from the ground."
    >
      {/* A leak */}
      <g transform="translate(20 0)">
        <rect x="40" y="60" width="200" height="24" rx="6" className={styles.simplePipe} />
        <rect x="70" y="84" width="140" height="230" className={styles.simpleWall} />
        {[0, 1, 2].map((i) => (
          <ellipse
            key={i}
            cx="140"
            cy="96"
            rx="6"
            ry="9"
            className={styles.simpleFall}
            data-reduced={reduced}
            style={{ animationDelay: `${i * 0.7}s` }}
          />
        ))}
        <ellipse cx="140" cy="300" rx="52" ry="12" className={styles.simplePuddle} />
        <text x="140" y="360" textAnchor="middle" className={styles.simpleLabel}>
          A leak
        </text>
      </g>
      {/* Rain */}
      <g transform="translate(280 0)">
        <ellipse cx="140" cy="62" rx="78" ry="26" className={styles.simpleCloud} />
        <ellipse cx="96" cy="76" rx="44" ry="20" className={styles.simpleCloud} />
        <ellipse cx="186" cy="76" rx="46" ry="20" className={styles.simpleCloud} />
        <rect x="70" y="140" width="140" height="174" className={styles.simpleWall} />
        {[0, 1, 2, 3, 4].map((i) => (
          <line
            key={i}
            x1={78 + i * 30}
            x2={72 + i * 30}
            y1="104"
            y2="124"
            className={styles.simpleRain}
            data-reduced={reduced}
            style={{ animationDelay: `${i * 0.25}s` }}
          />
        ))}
        <rect x="70" y="140" width="140" height="174" className={styles.simpleWet} data-reduced={reduced} />
        <text x="140" y="360" textAnchor="middle" className={styles.simpleLabel}>
          Rain
        </text>
      </g>
      {/* The ground */}
      <g transform="translate(540 0)">
        <rect x="70" y="84" width="140" height="230" className={styles.simpleWall} />
        <rect x="40" y="260" width="200" height="54" className={styles.simpleGround} />
        <rect x="70" y="84" width="140" height="230" className={styles.simpleRise} data-reduced={reduced} />
        {[0, 1, 2].map((i) => (
          <path
            key={i}
            d={`M${100 + i * 40} 250 l0 -34 m-7 10 l7 -10 l7 10`}
            className={styles.simpleArrow}
            data-reduced={reduced}
            style={{ animationDelay: `${i * 0.5}s` }}
          />
        ))}
        <text x="140" y="360" textAnchor="middle" className={styles.simpleLabel}>
          The ground
        </text>
      </g>
    </svg>
  );
}

/** A meter whose needle swings: a reading compares places, it does not count water. */
export function MeterScene() {
  const reduced = useReducedMotion();
  return (
    <svg
      viewBox="0 0 800 400"
      className={styles.simpleSvg}
      role="img"
      aria-label="A moisture meter with a swinging needle reading 78 on a relative scale. A label says it is not a percentage of water."
    >
      <path d="M170 300 A230 230 0 0 1 630 300" className={styles.simpleArc} />
      {Array.from({ length: 11 }, (_, i) => {
        const a = Math.PI + (i / 10) * Math.PI;
        return (
          <line
            key={i}
            x1={400 + Math.cos(a) * 210}
            y1={300 + Math.sin(a) * 210}
            x2={400 + Math.cos(a) * 230}
            y2={300 + Math.sin(a) * 230}
            className={styles.simpleTick}
          />
        );
      })}
      <g className={styles.simpleNeedle} data-reduced={reduced}>
        <line x1="400" y1="300" x2="400" y2="106" className={styles.simpleNeedleLine} />
      </g>
      <circle cx="400" cy="300" r="14" className={styles.simpleHub} />
      <text x="400" y="352" textAnchor="middle" className={styles.simpleBig}>
        78
      </text>
      <text x="400" y="380" textAnchor="middle" className={styles.simpleSmall}>
        relative scale
      </text>
      <g transform="translate(560 96)">
        <rect width="170" height="44" rx="22" className={styles.simpleNotChip} />
        <text x="85" y="28" textAnchor="middle" className={styles.simpleSmall}>
          not % water
        </text>
        <line x1="14" y1="40" x2="156" y2="4" className={styles.simpleStrike} />
      </g>
    </svg>
  );
}
