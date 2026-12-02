'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  airState,
  analyseSurface,
  fixed,
  saturationPressureWater,
  type Derived,
  type Investigation,
} from '@fmstead/moisture';
import { useInView, useReducedMotion, useTween } from './anim';
import { Badge, SliderField, scrollable } from './fields';
import { temperatureColour } from './scales';
import { Kit, Molecule, seeded, stop, useSceneId } from './scene-kit';
import styles from '../tool.module.css';

const BANDS = 8;

// The vapour-pressure graph covers every value the sliders allow: air and surface from -10 to 40 °C, and a dew point that
// can fall well below that in dry air. 40 °C air at saturation holds about 7.4 kPa.
const T_MIN = -40;
const T_MAX = 40;
const P_MAX = 8;

/** Where each molecule in the lab's air rests, fixed so the picture is the same every time. */
const LAB_MOLECULES = Array.from({ length: 20 }, (_, i) => ({
  x: 44 + seeded(i + 40, 1) * 420,
  y: 56 + seeded(i + 40, 2) * 150,
  size: 0.6 + seeded(i + 40, 3) * 0.35,
  dx: 14 + seeded(i + 40, 4) * 40,
  dy: (seeded(i + 40, 5) - 0.5) * 36,
  dur: 6 + seeded(i + 40, 6) * 5,
  delay: -seeded(i + 40, 7) * 8,
}));

/** Starting values for the lab: the inside air and the coldest surface measured (a reading in range), if there are readings. */
function seed(inv: Investigation, d: Derived) {
  const air = d.inside.status === 'ok' ? d.inside.value : null;
  const surfaceTemps = inv.surfaces
    .map((s) => s.temperature)
    .filter((t): t is number => t !== null && Number.isFinite(t) && t >= -10 && t <= 40);
  return {
    t: air ? air.dryBulb : 20,
    rh: air ? air.relativeHumidity : 65,
    ts: surfaceTemps.length ? Math.min(...surfaceTemps) : 14,
    fromReadings: Boolean(air),
  };
}

export function CondensationLab({ investigation, derived }: { investigation: Investigation; derived: Derived }) {
  const reduced = useReducedMotion();
  const uid = useSceneId();
  const airRef = useRef<SVGSVGElement>(null);
  const airInView = useInView(airRef);
  const start = useMemo(() => seed(investigation, derived), [investigation, derived]);
  const [t, setT] = useState(start.t);
  const [rh, setRh] = useState(Math.round(start.rh * 10) / 10);
  const [ts, setTs] = useState(start.ts);
  // Follow the readings when they change, so the lab starts from the investigation. Moving a slider then departs from it.
  useEffect(() => {
    setT(Math.round(start.t * 10) / 10);
    setRh(Math.round(start.rh * 10) / 10);
    setTs(Math.round(start.ts * 10) / 10);
  }, [start.t, start.rh, start.ts]);

  const airResult = airState(t, { kind: 'relativeHumidity', value: rh }, derived.pressure.pascals);
  const air = airResult.ok ? airResult.value : null;
  const surface = air ? analyseSurface(air, ts, investigation.threshold) : null;
  const a = surface?.ok ? surface.value : null;
  const saturated = a ? a.belowDewPoint : false;
  const dew = useTween(air?.dewPoint ?? 0);

  // Boundary layer: temperature falls in a straight line from the air to the surface; the vapour pressure is unchanged.
  const bands = useMemo(() => {
    if (!air) return [];
    return Array.from({ length: BANDS }, (_, i) => {
      const f = (i + 0.5) / BANDS;
      const temp = air.dryBulb + (ts - air.dryBulb) * f;
      const rhBand = (air.vapourPressure / saturationPressureWater(temp)) * 100;
      return { temp, rh: rhBand };
    });
  }, [air, ts]);

  const crossing =
    air && ts < air.dewPoint && air.dryBulb > air.dewPoint ? (air.dryBulb - air.dewPoint) / (air.dryBulb - ts) : null;

  // Saturation vapour pressure curve (kPa) for the graph.
  const curve = useMemo(() => {
    const pts: Array<[number, number]> = [];
    for (let x = T_MIN; x <= T_MAX; x += 1) pts.push([x, saturationPressureWater(x) / 1000]);
    return pts;
  }, []);
  // Positions are held inside the graph, so a value outside it sits on its edge and is never lost off the side.
  const gx = (temp: number) => 50 + ((Math.min(T_MAX, Math.max(T_MIN, temp)) - T_MIN) / (T_MAX - T_MIN)) * 330;
  const gy = (kpa: number) => 250 - (Math.min(P_MAX, Math.max(0, kpa)) / P_MAX) * 220;
  const path = curve.map(([x, y], i) => `${i ? 'L' : 'M'}${gx(x).toFixed(1)} ${gy(y).toFixed(1)}`).join(' ');

  return (
    <section className={styles.lab} aria-labelledby="lab-title">
      <div className={styles.labHead}>
        <h2 id="lab-title">Condensation lab</h2>
        <p>
          Watch what happens to warm, humid air as it meets a colder surface. Move the sliders.{' '}
          {start.fromReadings
            ? 'They start from your readings.'
            : 'They start from a typical case: enter readings to use your own.'}{' '}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setT(Math.round(start.t * 10) / 10);
              setRh(Math.round(start.rh * 10) / 10);
              setTs(Math.round(start.ts * 10) / 10);
            }}
          >
            Reset to my readings
          </button>
        </p>
        <p className={styles.fieldHint}>
          Each coloured band is air at a distance from the surface, cooled on the way there, with its relative humidity
          underneath. The lab changes only the lab: your readings and the other views stay as you entered them.
        </p>
      </div>

      <div className={styles.labGrid}>
        <div className={styles.labControls}>
          <SliderField label="Room air temperature" unit="°C" value={t} min={-10} max={40} step={0.1} onChange={setT} />
          <SliderField
            label="Room relative humidity"
            unit="%"
            value={rh}
            min={5}
            max={100}
            step={0.1}
            onChange={setRh}
          />
          <SliderField
            label="Surface temperature"
            unit="°C"
            value={ts}
            min={-10}
            max={40}
            step={0.1}
            onChange={setTs}
          />
        </div>

        <div className={styles.labStage}>
          {!air ? (
            <p role="alert" className={styles.fieldError}>
              {airResult.ok ? '' : airResult.error}
            </p>
          ) : (
            <>
              <div
                className={styles.labFrame}
                {...scrollable('Air meeting a surface, scrolls sideways on a narrow screen')}
              >
                <svg
                  ref={airRef}
                  data-image="Air meeting a surface"
                  data-moving={!reduced && airInView ? '' : undefined}
                  viewBox="0 0 600 300"
                  className={styles.labSvg}
                  role="img"
                  aria-label={`Air at ${fixed(t, 1)} degrees and ${rh} percent humidity meeting a surface at ${fixed(ts, 1)} degrees. ${saturated ? 'The surface is below the dew point.' : 'The surface is above the dew point.'}`}
                >
                  <defs>
                    <Kit id={uid} />
                    <linearGradient id={`${uid}bg`} x1="0" x2="0" y1="0" y2="1">
                      {stop(0, 'graphite-800')}
                      {stop(1, 'graphite-950')}
                    </linearGradient>
                    <linearGradient id={`${uid}sheen`} x1="0" x2="0" y1="0" y2="1">
                      {stop(0, 'graphite-0', 0.14)}
                      {stop(0.35, 'graphite-0', 0)}
                    </linearGradient>
                    <pattern
                      id={`${uid}hatch`}
                      width="9"
                      height="9"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <line x1="0" y1="0" x2="0" y2="9" stroke="var(--graphite-950)" strokeWidth="1.6" opacity="0.35" />
                    </pattern>
                    <clipPath id={`${uid}slab`}>
                      <rect x="20" y="30" width="482" height="200" rx="14" />
                    </clipPath>
                  </defs>
                  <rect width="600" height="300" fill={`url(#${uid}bg)`} />
                  {/* The cold (or warmth) the surface gives off into the room */}
                  <ellipse
                    cx="500"
                    cy="130"
                    rx="250"
                    ry="160"
                    fill={`url(#${uid}-${ts < t ? 'cold' : 'warm'})`}
                    opacity="0.7"
                  />
                  <g clipPath={`url(#${uid}slab)`}>
                    {bands.map((b, i) => {
                      const w = 480 / BANDS;
                      const wet = Math.min(1, b.rh / 100);
                      return (
                        <g key={i}>
                          <rect
                            x={20 + i * w}
                            y="30"
                            width={w + 0.5}
                            height="200"
                            fill={temperatureColour(b.temp, 5, 30)}
                            opacity="0.5"
                          />
                          <rect
                            x={20 + i * w}
                            y="30"
                            width={w + 0.5}
                            height="200"
                            fill="var(--petrol-100)"
                            opacity={wet * wet * 0.55}
                            className={styles.band}
                          />
                          {i > 0 && (
                            <line x1={20 + i * w} x2={20 + i * w} y1="30" y2="230" className={styles.sceneEdge} />
                          )}
                        </g>
                      );
                    })}
                    <rect x="20" y="30" width="482" height="200" fill={`url(#${uid}sheen)`} />
                    {/* Water vapour in the air, drifting towards the surface (illustrative) */}
                    <g aria-hidden="true">
                      {LAB_MOLECULES.map((m, i) => (
                        <g key={i} transform={`translate(${m.x} ${m.y})`}>
                          <g
                            className={styles.sceneMolecule}
                            data-reduced={reduced}
                            style={
                              {
                                '--dx': `${m.dx}px`,
                                '--dy': `${m.dy}px`,
                                animationDuration: `0.6s, ${m.dur}s`,
                                animationDelay: `0s, ${m.delay}s`,
                              } as CSSProperties
                            }
                          >
                            <Molecule id={uid} x={0} y={0} size={m.size} opacity={0.9} loop={false} />
                          </g>
                        </g>
                      ))}
                    </g>
                  </g>
                  {bands.map((b, i) => {
                    const w = 480 / BANDS;
                    const cx = 20 + i * w + w / 2;
                    return (
                      <g key={i}>
                        <text x={cx} y="254" className={styles.bandText} textAnchor="middle">
                          {b.rh >= 100 ? '100 %' : `${fixed(b.rh, 0)} %`}
                        </text>
                        <text x={cx} y="270" className={styles.bandSub} textAnchor="middle">
                          {fixed(b.temp, 1)}°
                        </text>
                      </g>
                    );
                  })}
                  {crossing !== null && (
                    <g>
                      <line
                        x1={20 + crossing * 480}
                        x2={20 + crossing * 480}
                        y1="30"
                        y2="230"
                        className={`${styles.dewLine} ${styles.dewGlow}`}
                      />
                      <line
                        x1={20 + crossing * 480}
                        x2={20 + crossing * 480}
                        y1="30"
                        y2="230"
                        className={styles.dewLine}
                      />
                      <rect
                        x={crossing > 0.5 ? 20 + crossing * 480 - 292 : 20 + crossing * 480 + 4}
                        y="2"
                        width="288"
                        height="22"
                        rx="9"
                        className={styles.sceneChip}
                      />
                      <text
                        x={crossing > 0.5 ? 20 + crossing * 480 - 12 : 20 + crossing * 480 + 14}
                        y="17"
                        textAnchor={crossing > 0.5 ? 'end' : 'start'}
                        className={styles.dewLabel}
                      >
                        Dew point reached: the air here is saturated
                      </text>
                    </g>
                  )}
                  {/* The surface: a block of the construction, coloured by its temperature, with a bright face. */}
                  <rect x="500" y="30" width="72" height="200" rx="6" fill={temperatureColour(ts, 5, 30)} />
                  <rect x="500" y="30" width="72" height="200" rx="6" fill={`url(#${uid}hatch)`} />
                  <rect x="500" y="30" width="5" height="200" rx="2" fill="#fff" opacity="0.28" />
                  <g transform="translate(540 130) rotate(-90)">
                    <rect
                      x={-(`Surface ${fixed(ts, 1)} °C`.length * 4.4 + 12)}
                      y="-14"
                      width={`Surface ${fixed(ts, 1)} °C`.length * 8.8 + 24}
                      height="28"
                      rx="9"
                      className={styles.sceneChip}
                    />
                    <text y="5" className={styles.sceneValue} textAnchor="middle">
                      Surface {fixed(ts, 1)} °C
                    </text>
                  </g>
                  {saturated &&
                    Array.from({ length: 8 }, (_, i) => (
                      <g key={i} transform={`translate(493 ${52 + i * 23}) scale(1.05)`} aria-hidden="true">
                        <g
                          className={styles.sceneBead}
                          data-rest=""
                          data-reduced={reduced}
                          style={{ animationDelay: `${i * 0.35}s` }}
                        >
                          <use href={`#${uid}-bead-shape`} />
                        </g>
                      </g>
                    ))}
                  <text x="22" y="22" className={styles.sceneSub}>
                    Room air
                  </text>
                  <text x="572" y="22" textAnchor="end" className={styles.sceneSub}>
                    Surface
                  </text>
                </svg>
              </div>

              <div
                className={styles.labFrame}
                {...scrollable('Saturation vapour pressure, scrolls sideways on a narrow screen')}
              >
                <svg
                  data-image="Saturation vapour pressure"
                  viewBox="0 0 420 300"
                  className={styles.labSvg}
                  role="img"
                  aria-label="Saturation vapour pressure against temperature, with this air's water vapour pressure marked"
                >
                  <defs>
                    <linearGradient id={`${uid}gbg`} x1="0" x2="0" y1="0" y2="1">
                      {stop(0, 'graphite-800')}
                      {stop(1, 'graphite-950')}
                    </linearGradient>
                    <linearGradient id={`${uid}garea`} x1="0" x2="0" y1="0" y2="1">
                      {stop(0, 'petrol-300', 0.28)}
                      {stop(1, 'petrol-300', 0)}
                    </linearGradient>
                    <filter id={`${uid}gglow`} x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="4" />
                    </filter>
                  </defs>
                  <rect width="420" height="300" fill={`url(#${uid}gbg)`} />
                  {[0, 2, 4, 6, 8].map((y) => (
                    <line key={`h${y}`} x1="50" x2="390" y1={gy(y)} y2={gy(y)} className={styles.gridLine} />
                  ))}
                  {[-40, -20, 0, 20, 40].map((x) => (
                    <line key={`v${x}`} x1={gx(x)} x2={gx(x)} y1="30" y2="250" className={styles.gridLine} />
                  ))}
                  {/* Below the curve the air can hold its water; the area is only there to show which side is which. */}
                  <path d={`${path} L${gx(T_MAX).toFixed(1)} 250 L50 250 Z`} fill={`url(#${uid}garea)`} />
                  <path d={path} className={styles.curve} style={{ opacity: 0.45 }} filter={`url(#${uid}gglow)`} />
                  <path d={path} className={styles.curve} />
                  {/* Axes */}
                  <line x1="50" y1="250" x2="390" y2="250" className={styles.axis} />
                  <line x1="50" y1="30" x2="50" y2="250" className={styles.axis} />
                  {[-40, -20, 0, 20, 40].map((x) => (
                    <text key={x} x={gx(x)} y="268" textAnchor="middle" className={styles.tick}>
                      {x}
                    </text>
                  ))}
                  {[0, 2, 4, 6, 8].map((y) => (
                    <text key={y} x="44" y={gy(y) + 4} textAnchor="end" className={styles.tick}>
                      {y}
                    </text>
                  ))}
                  <text x="220" y="290" textAnchor="middle" className={styles.tick}>
                    Temperature, °C
                  </text>
                  <text x="14" y="140" textAnchor="middle" className={styles.tick} transform="rotate(-90 14 140)">
                    Vapour pressure, kPa
                  </text>
                  {/* The air's actual vapour pressure */}
                  <line
                    x1="50"
                    x2="390"
                    y1={gy(air.vapourPressure / 1000)}
                    y2={gy(air.vapourPressure / 1000)}
                    className={styles.vpLine}
                  />
                  {/* What the two lines are, in the empty corner at the top left where nothing is plotted */}
                  <g>
                    <line x1="58" x2="82" y1="40" y2="40" className={styles.vpLine} />
                    <text x="90" y="44" className={styles.curveLabel}>
                      Water in the air: {fixed(air.vapourPressure / 1000, 2)} kPa
                    </text>
                    <line x1="58" x2="82" y1="58" y2="58" className={styles.curve} />
                    <text x="90" y="62" className={styles.curveLabel}>
                      Most vapour the air can hold
                    </text>
                  </g>
                  <line
                    x1={gx(dew)}
                    x2={gx(dew)}
                    y1={gy(air.vapourPressure / 1000)}
                    y2="250"
                    className={styles.guideLine}
                  />
                  <g
                    className={styles.move}
                    data-reduced={reduced}
                    style={{ transform: `translate(${gx(air.dryBulb)}px, ${gy(air.vapourPressure / 1000)}px)` }}
                  >
                    <circle r="6" className={styles.pointAir} />
                    {/* To the right of its marker, or below it when the marker is so far right that the label would run off the graph. */}
                    <text
                      x={gx(air.dryBulb) > 340 ? 0 : 8}
                      y={gx(air.dryBulb) > 340 ? 20 : -12}
                      textAnchor={gx(air.dryBulb) > 340 ? 'middle' : 'start'}
                      className={styles.tick}
                    >
                      Room air
                    </text>
                  </g>
                  <g
                    className={styles.move}
                    data-reduced={reduced}
                    style={{ transform: `translate(${gx(dew)}px, ${gy(air.vapourPressure / 1000)}px)` }}
                  >
                    <circle r="6" className={styles.pointDew} />
                    {/* The two labels flank their markers, above them: the dew point's to the left and the room air's to the
                        right, so they never meet and the space below is left for the surface. A dew point so far to the left
                        that its label would run off the graph has its label on the right instead. */}
                    <text
                      x={gx(dew) >= 100 ? -8 : 8}
                      y="-12"
                      textAnchor={gx(dew) >= 100 ? 'end' : 'start'}
                      className={styles.tick}
                    >
                      Dew point {fixed(dew, 1)}°
                    </text>
                  </g>
                  <g
                    className={styles.move}
                    data-reduced={reduced}
                    style={{ transform: `translate(${gx(ts)}px, 250px)` }}
                  >
                    <path d="M0 0 L-7 12 H7 Z" className={styles.pointSurface} />
                    <text y="-8" textAnchor="middle" className={styles.tick}>
                      Surface
                    </text>
                  </g>
                </svg>
              </div>
              <p className={styles.scrollHint}>Drag sideways to see all of each picture.</p>
            </>
          )}
        </div>
      </div>

      {a && air && (
        <div className={styles.labReadout} aria-live="polite">
          <dl className={styles.metrics}>
            <div>
              <dt>Dew point</dt>
              <dd>{fixed(air.dewPoint, 1)} °C</dd>
            </div>
            <div>
              <dt>Surface relative humidity</dt>
              <dd>
                {a.surfaceRelativeHumidity > 100
                  ? `above 100 % (${fixed(a.surfaceRelativeHumidity, 0)} %)`
                  : `${fixed(a.surfaceRelativeHumidity, 0)} %`}
              </dd>
            </div>
            <div>
              <dt>Surface minus dew point</dt>
              <dd>
                {a.marginToDewPoint >= 0 ? '+' : '−'}
                {fixed(Math.abs(a.marginToDewPoint), 1)} K
              </dd>
            </div>
            <div>
              <dt>Water in the air</dt>
              <dd>{fixed(air.absoluteHumidity, 1)} g/m³</dd>
            </div>
          </dl>
          <p
            className={`${styles.verdict} ${saturated ? styles.verdictBad : a.atOrAboveThreshold ? styles.verdictWarn : styles.verdictOk}`}
          >
            {saturated
              ? `The surface (${fixed(ts, 1)} °C) is ${fixed(Math.abs(a.marginToDewPoint), 1)} K below the dew point (${fixed(air.dewPoint, 1)} °C). Air touching it is cooled past the point where it can hold its water, so condensation is possible on this surface.`
              : a.atOrAboveThreshold
                ? `The surface is ${fixed(a.marginToDewPoint, 1)} K above the dew point, so no condensation, but the air next to it would be at about ${fixed(a.surfaceRelativeHumidity, 0)} % relative humidity, at or above the ${fixed(investigation.threshold, 0)} % screening level.`
                : `The surface is ${fixed(a.marginToDewPoint, 1)} K above the dew point and the air next to it would be at about ${fixed(a.surfaceRelativeHumidity, 0)} % relative humidity: no condensation conditions in this air.`}
          </p>
          <p className={styles.fieldHint}>
            <Badge kind="calculated" /> The numbers and whether the surface is below the dew point.{' '}
            <Badge kind="illustrative" /> The bands assume the temperature falls in a straight line from the air to the
            surface with the water content unchanged, and the droplets show that condensation is possible, not how much.
            No condensation rate is calculated.
          </p>
        </div>
      )}
    </section>
  );
}
