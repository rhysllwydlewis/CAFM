'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  airState,
  analyseSurface,
  fixed,
  saturationPressureWater,
  type Derived,
  type Investigation,
} from '@fmstead/moisture';
import { useReducedMotion, useTween } from './anim';
import { Badge, SliderField, scrollable } from './fields';
import { temperatureColour } from './scales';
import styles from '../tool.module.css';

const BANDS = 8;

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
    for (let x = 0; x <= 35; x += 1) pts.push([x, saturationPressureWater(x) / 1000]);
    return pts;
  }, []);
  const gx = (temp: number) => 50 + (temp / 35) * 330;
  const gy = (kpa: number) => 250 - (kpa / 6) * 220;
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
                  data-image="Air meeting a surface"
                  viewBox="0 0 700 300"
                  className={styles.labSvg}
                  role="img"
                  aria-label={`Air at ${fixed(t, 1)} degrees and ${rh} percent humidity meeting a surface at ${fixed(ts, 1)} degrees. ${saturated ? 'The surface is below the dew point.' : 'The surface is above the dew point.'}`}
                >
                  <rect width="590" height="300" fill="var(--graphite-900)" />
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
                        <text x={20 + i * w + w / 2} y="252" className={styles.bandText} textAnchor="middle">
                          {b.rh >= 100 ? '100 %' : `${fixed(b.rh, 0)} %`}
                        </text>
                        <text x={20 + i * w + w / 2} y="268" className={styles.bandSub} textAnchor="middle">
                          {fixed(b.temp, 1)}°
                        </text>
                      </g>
                    );
                  })}
                  {/* Vapour drifting toward the surface (illustrative) */}
                  {Array.from({ length: 26 }, (_, i) => (
                    <circle
                      key={i}
                      cx={30 + ((i * 37) % 460)}
                      cy={45 + ((i * 53) % 170)}
                      r="2.5"
                      className={styles.mote}
                      data-reduced={reduced}
                      style={{ animationDelay: `${(i % 7) * 0.5}s` }}
                    />
                  ))}
                  {crossing !== null && (
                    <g>
                      <line
                        x1={20 + crossing * 480}
                        x2={20 + crossing * 480}
                        y1="22"
                        y2="232"
                        className={styles.dewLine}
                      />
                      <text
                        x={20 + crossing * 480 + (crossing > 0.5 ? -6 : 6)}
                        y="16"
                        textAnchor={crossing > 0.5 ? 'end' : 'start'}
                        className={styles.dewLabel}
                      >
                        Dew point reached: the air here is saturated
                      </text>
                    </g>
                  )}
                  {/* The surface */}
                  <rect x="500" y="30" width="70" height="200" fill={temperatureColour(ts, 5, 30)} />
                  <text
                    x="535"
                    y="130"
                    className={styles.sceneValue}
                    textAnchor="middle"
                    transform="rotate(-90 535 130)"
                  >
                    Surface {fixed(ts, 1)} °C
                  </text>
                  {saturated &&
                    Array.from({ length: 8 }, (_, i) => (
                      <path
                        key={i}
                        d={`M495 ${48 + i * 24} c3 -4 6 -2 6 2 c0 4 -3 6 -6 4 c-3 -2 -3 -4 0 -6z`}
                        className={styles.drop}
                        data-reduced={reduced}
                        style={{ animationDelay: `${i * 0.35}s` }}
                      />
                    ))}
                  <text x="20" y="22" className={styles.sceneSub}>
                    Room air
                  </text>
                  <text x="570" y="22" textAnchor="end" className={styles.sceneSub}>
                    Cold surface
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
                  <rect width="420" height="300" fill="var(--graphite-900)" />
                  <path d={path} className={styles.curve} />
                  <text x="270" y="60" className={styles.curveLabel}>
                    Most vapour the air can hold
                  </text>
                  {/* Axes */}
                  <line x1="50" y1="250" x2="390" y2="250" className={styles.axis} />
                  <line x1="50" y1="30" x2="50" y2="250" className={styles.axis} />
                  {[0, 10, 20, 30].map((x) => (
                    <text key={x} x={gx(x)} y="268" textAnchor="middle" className={styles.tick}>
                      {x}
                    </text>
                  ))}
                  {[0, 2, 4, 6].map((y) => (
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
                  <text x="56" y={gy(air.vapourPressure / 1000) - 6} className={styles.curveLabel}>
                    Water in the air: {fixed(air.vapourPressure / 1000, 2)} kPa
                  </text>
                  <g
                    className={styles.move}
                    data-reduced={reduced}
                    style={{ transform: `translate(${gx(air.dryBulb)}px, ${gy(air.vapourPressure / 1000)}px)` }}
                  >
                    <circle r="6" className={styles.pointAir} />
                    <text y="-12" textAnchor="middle" className={styles.tick}>
                      Room air
                    </text>
                  </g>
                  <g
                    className={styles.move}
                    data-reduced={reduced}
                    style={{ transform: `translate(${gx(dew)}px, ${gy(air.vapourPressure / 1000)}px)` }}
                  >
                    <circle r="6" className={styles.pointDew} />
                    <text y="20" textAnchor="middle" className={styles.tick}>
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
