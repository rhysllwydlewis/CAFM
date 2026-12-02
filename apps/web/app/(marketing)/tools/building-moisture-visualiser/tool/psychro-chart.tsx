'use client';

import { useMemo, useState } from 'react';
import {
  dewPointFromVapourPressure,
  enthalpyLine,
  fixed,
  humidityRatioFromVapourPressure,
  relativeHumidityCurve,
  saturationPressureWater,
  wetBulbLine,
  type AirProperties,
  type ChartPoint,
  type Derived,
  type ScenarioResult,
} from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Badge, scrollable } from './fields';
import styles from '../tool.module.css';

const T_MIN = -10;
const T_MAX = 40;
const W_MAX = 30;
const X0 = 70;
const X1 = 900;
const Y0 = 30; // top
const Y1 = 560; // bottom
const px = (t: number) => X0 + ((t - T_MIN) / (T_MAX - T_MIN)) * (X1 - X0);
const py = (w: number) => Y1 - (Math.min(w, W_MAX * 1.2) / W_MAX) * (Y1 - Y0);
/** Where a reading is drawn. A reading beyond the edges of the chart is held at the edge and marked as off the chart. */
const markX = (t: number) => px(Math.min(T_MAX, Math.max(T_MIN, t)));
const markY = (w: number) => py(Math.min(W_MAX, Math.max(0, w)));
const offChart = (a: { dryBulb: number; humidityRatio: number }) =>
  a.dryBulb < T_MIN || a.dryBulb > T_MAX || a.humidityRatio * 1000 > W_MAX;
const line = (pts: ChartPoint[]) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.t).toFixed(1)} ${py(p.w).toFixed(1)}`).join(' ');

type Plotted = { id: string; label: string; air: AirProperties; tone: 'inside' | 'outside' | 'scenario' };

/** What kind of change takes the baseline air to the scenario air, in words. */
function processName(from: AirProperties, to: AirProperties): string {
  const dT = to.dryBulb - from.dryBulb;
  const dW = to.humidityRatio - from.humidityRatio;
  const tChanged = Math.abs(dT) > 0.05;
  const wChanged = Math.abs(dW) > 1e-6;
  if (tChanged && !wChanged) return dT > 0 ? 'Sensible heating' : 'Sensible cooling';
  if (!tChanged && wChanged) return dW > 0 ? 'Moisture addition' : 'Moisture removal (dehumidification)';
  if (tChanged && wChanged) return 'Combined change (mixing, heating or drying)';
  return 'No change';
}

export function PsychroChart({
  derived,
  scenario,
  threshold,
}: {
  derived: Derived;
  scenario: ScenarioResult | null;
  threshold: number;
}) {
  const reduced = useReducedMotion();
  const [simple, setSimple] = useState(true);
  const [showCooling, setShowCooling] = useState(false);
  const [selected, setSelected] = useState<string>('inside');

  const base = useMemo(() => {
    const p = derived.pressure.pascals;
    const rh = [10, 20, 30, 40, 50, 60, 70, 80, 90].map((h) => ({ h, pts: relativeHumidityCurve(h, T_MIN, T_MAX, p) }));
    const sat = relativeHumidityCurve(100, T_MIN, T_MAX, p);
    const screen = relativeHumidityCurve(Math.min(99.5, threshold), T_MIN, T_MAX, p);
    const wet = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35].map((tw) => ({ tw, pts: wetBulbLine(tw, T_MAX, p) }));
    const enth = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((h) => ({
      h,
      pts: enthalpyLine(h, T_MIN, T_MAX, p),
    }));
    return { rh, sat, screen, wet, enth };
  }, [derived.pressure.pascals, threshold]);

  const points: Plotted[] = [];
  if (derived.outside.status === 'ok')
    points.push({ id: 'outside', label: 'Outside air', air: derived.outside.value, tone: 'outside' });
  if (derived.inside.status === 'ok')
    points.push({ id: 'inside', label: 'Inside air', air: derived.inside.value, tone: 'inside' });
  const scenarioAir = scenario && scenario.air.status === 'ok' ? scenario.air.value : null;
  const baseAir = derived.inside.status === 'ok' ? derived.inside.value : null;
  const scenarioDiffers = scenarioAir && baseAir && processName(baseAir, scenarioAir) !== 'No change';
  if (scenarioAir && scenarioDiffers)
    points.push({ id: 'scenario', label: 'Inside air, scenario', air: scenarioAir, tone: 'scenario' });

  const current = points.find((p) => p.id === selected) ?? points[0];

  // The cooling path: along constant water content until saturated, then along the saturation curve.
  const coolingPath = useMemo(() => {
    if (!baseAir) return null;
    const lowest = derived.surfaces
      .map((s) => s.surface.temperature)
      .filter((t): t is number => t !== null)
      .reduce<number | null>((m, t) => (m === null || t < m ? t : m), null);
    const w0 = baseAir.humidityRatio * 1000;
    const pts: ChartPoint[] = [
      { t: baseAir.dryBulb, w: w0 },
      { t: baseAir.dewPoint, w: w0 },
    ];
    if (lowest !== null && lowest < baseAir.dewPoint) {
      for (let t = baseAir.dewPoint - 0.5; t >= Math.max(lowest, T_MIN); t -= 0.5) {
        pts.push({ t, w: humidityRatioFromVapourPressure(saturationPressureWater(t), baseAir.pressure) * 1000 });
      }
      pts.push({
        t: lowest,
        w: humidityRatioFromVapourPressure(saturationPressureWater(lowest), baseAir.pressure) * 1000,
      });
    }
    return pts;
  }, [baseAir, derived.surfaces]);

  const label = points.length
    ? `Psychrometric chart with ${points.map((p) => `${p.label} at ${fixed(p.air.dryBulb, 1)} degrees and ${fixed(p.air.relativeHumidity, 0)} percent`).join(', ')}`
    : 'Psychrometric chart, no air readings yet';

  const labelPoint = (pts: ChartPoint[]) => {
    const inside = pts.filter((p) => p.w <= W_MAX && p.t <= T_MAX);
    return inside[inside.length - 1];
  };

  return (
    <section className={styles.lab} aria-labelledby="chart-title">
      <div className={styles.labHead}>
        <h2 id="chart-title">Psychrometric chart</h2>
        <p>
          Across is the air temperature; up is the water in the air. The curved lines are relative humidity: the top
          one, 100 %, is saturation. An air point is a pair of readings; moving up means more water, moving right means
          warmer. The shaded band is air at {fixed(threshold, 0)} % relative humidity or more (your screening level), up
          to saturation.
        </p>
        <div className={styles.buttonRow}>
          <div className={styles.segment} role="group" aria-label="Chart view">
            <button type="button" aria-pressed={simple} onClick={() => setSimple(true)}>
              Simple
            </button>
            <button type="button" aria-pressed={!simple} onClick={() => setSimple(false)}>
              Engineering
            </button>
          </div>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={showCooling}
              onChange={(e) => setShowCooling(e.target.checked)}
              disabled={!baseAir}
            />{' '}
            Show cooling towards saturation
          </label>
        </div>
      </div>

      <div
        className={styles.chartFrame}
        {...scrollable('The psychrometric chart, scrolls sideways on a narrow screen')}
      >
        <svg
          data-image="Psychrometric chart"
          viewBox="0 0 960 620"
          className={styles.chartSvg}
          role="group"
          aria-label={label}
        >
          <defs>
            <clipPath id="chart-clip">
              <rect x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} />
            </clipPath>
          </defs>
          <rect x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} className={styles.chartBg} />
          <g clipPath="url(#chart-clip)">
            {/* Air at or above the screening level, up to saturation */}
            <path
              d={`${line(base.sat)} ${[...base.screen]
                .reverse()
                .map((p) => `L${px(p.t).toFixed(1)} ${py(p.w).toFixed(1)}`)
                .join(' ')} Z`}
              className={styles.nearSat}
            />
            {!simple &&
              base.enth.map(({ h, pts }) =>
                pts.length > 1 ? <path key={`h${h}`} d={line(pts)} className={styles.enthalpy} /> : null,
              )}
            {!simple &&
              base.wet.map(({ tw, pts }) =>
                pts.length > 1 ? <path key={`w${tw}`} d={line(pts)} className={styles.wetBulb} /> : null,
              )}
            {base.rh.map(({ h, pts }) => (
              <path key={h} d={line(pts)} className={styles.rhLine} />
            ))}
            <path d={line(base.sat)} className={styles.satLine} />
            {showCooling && coolingPath && (
              <path d={line(coolingPath)} className={styles.coolPath} data-reduced={reduced} />
            )}
          </g>

          {/* Axes */}
          <line x1={X0} y1={Y1} x2={X1} y2={Y1} className={styles.axis} />
          <line x1={X0} y1={Y0} x2={X0} y2={Y1} className={styles.axis} />
          {[-10, 0, 10, 20, 30, 40].map((t) => (
            <text key={t} x={px(t)} y={Y1 + 20} textAnchor="middle" className={styles.tick}>
              {t}
            </text>
          ))}
          {[0, 5, 10, 15, 20, 25, 30].map((w) => (
            <text key={w} x={X0 - 8} y={py(w) + 4} textAnchor="end" className={styles.tick}>
              {w}
            </text>
          ))}
          <text x={(X0 + X1) / 2} y={Y1 + 46} textAnchor="middle" className={styles.axisTitle}>
            {simple ? 'How warm the air is (dry-bulb temperature, °C)' : 'Dry-bulb temperature, °C'}
          </text>
          <text
            x="20"
            y={(Y0 + Y1) / 2}
            textAnchor="middle"
            transform={`rotate(-90 20 ${(Y0 + Y1) / 2})`}
            className={styles.axisTitle}
          >
            {simple ? 'How much water is in the air (g per kg of dry air)' : 'Humidity ratio, g/kg'}
          </text>

          {/* Labels for the lines */}
          {base.rh.map(({ h, pts }) => {
            const p = labelPoint(pts);
            return p ? (
              <text key={h} x={px(p.t) - 4} y={py(p.w) - 4} textAnchor="end" className={styles.lineLabel}>
                {h} %
              </text>
            ) : null;
          })}
          {(() => {
            const p = labelPoint(base.sat);
            return p ? (
              <text x={px(p.t) - 6} y={py(p.w) - 8} textAnchor="end" className={styles.satLabel}>
                100 % (saturated)
              </text>
            ) : null;
          })()}
          {!simple &&
            base.wet.map(({ tw, pts }) => {
              const p = pts[0];
              return p && pts.length > 1 ? (
                <text key={tw} x={px(p.t) - 4} y={py(p.w) - 6} textAnchor="end" className={styles.lineLabelWet}>
                  {tw}°
                </text>
              ) : null;
            })}
          {!simple &&
            base.enth.map(({ h, pts }) => {
              const p = pts[pts.length - 1];
              return p && pts.length > 1 ? (
                <text key={h} x={px(p.t) + 4} y={py(p.w) - 4} className={styles.lineLabelEnth}>
                  {h} kJ
                </text>
              ) : null;
            })}
          <text x={px(34)} y={py(4)} className={styles.zoneLabel}>
            Drier air
          </text>
          <text x={px(-7)} y={py(26)} className={styles.zoneLabel}>
            Air cannot hold this much water as vapour
          </text>

          {/* Dew point of the selected point */}
          {current &&
            (() => {
              const w = current.air.humidityRatio * 1000;
              const td = dewPointFromVapourPressure(current.air.vapourPressure);
              return (
                <g className={styles.dewGuide}>
                  <line x1={markX(current.air.dryBulb)} y1={markY(w)} x2={markX(td)} y2={markY(w)} />
                  <line x1={markX(td)} y1={markY(w)} x2={markX(td)} y2={Y1} />
                  <text
                    x={Math.min(X1 - 50, Math.max(X0 + 50, markX(td)))}
                    y={Y1 - 8}
                    textAnchor="middle"
                    className={styles.dewLabel}
                  >
                    Dew point {fixed(td, 1)}°
                  </text>
                </g>
              );
            })()}

          {/* The change from the measured air to the scenario */}
          {baseAir && scenarioAir && scenarioDiffers && (
            <g aria-hidden="true">
              <line
                x1={markX(baseAir.dryBulb)}
                y1={markY(baseAir.humidityRatio * 1000)}
                x2={markX(scenarioAir.dryBulb)}
                y2={markY(scenarioAir.humidityRatio * 1000)}
                className={styles.processLine}
                markerEnd="url(#chart-arrow)"
              />
              <text
                x={(markX(baseAir.dryBulb) + markX(scenarioAir.dryBulb)) / 2}
                y={(markY(baseAir.humidityRatio * 1000) + markY(scenarioAir.humidityRatio * 1000)) / 2 - 12}
                textAnchor="middle"
                className={styles.processLabel}
              >
                {processName(baseAir, scenarioAir)}
              </text>
            </g>
          )}
          <defs>
            <marker
              id="chart-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto"
            >
              <path d="M0 0 L10 5 L0 10 z" fill="var(--amber-500)" />
            </marker>
          </defs>

          {/* Points */}
          {points.map((p) => (
            <g
              key={p.id}
              className={styles.move}
              data-reduced={reduced}
              style={{ transform: `translate(${markX(p.air.dryBulb)}px, ${markY(p.air.humidityRatio * 1000)}px)` }}
            >
              <g
                role="button"
                tabIndex={0}
                aria-pressed={current?.id === p.id}
                aria-label={`${p.label}: ${fixed(p.air.dryBulb, 1)} degrees, ${fixed(p.air.relativeHumidity, 0)} percent. Select to explain.`}
                onClick={() => setSelected(p.id)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSelected(p.id))}
                className={styles.pointGroup}
              >
                <circle r="20" fill="transparent" />
                {p.tone === 'scenario' ? (
                  <path d="M0 -9 L9 0 L0 9 L-9 0 Z" className={styles.pointScenario} />
                ) : (
                  <circle r="8" className={p.tone === 'inside' ? styles.pointAir : styles.pointOutside} />
                )}
                <text y="-14" textAnchor="middle" className={styles.pointLabel}>
                  {p.label}
                  {offChart(p.air) ? ' (off the chart)' : ''}
                </text>
              </g>
            </g>
          ))}
        </svg>
        {points.length === 0 && (
          <p className={styles.sceneEmpty}>Enter the inside or outside air to place it on the chart.</p>
        )}
      </div>
      <p className={styles.scrollHint}>Drag sideways to see all of it.</p>

      {current && (
        <div className={styles.pointCard} aria-live="polite">
          <h3>
            {current.label}: {fixed(current.air.dryBulb, 1)} °C, {fixed(current.air.relativeHumidity, 0)} % RH
          </h3>
          <p>
            {current.tone === 'scenario'
              ? 'This is the scenario air, not a measurement.'
              : 'This point is your reading.'}{' '}
            Cool it with its water content unchanged and it moves left until it meets the saturation curve at{' '}
            {fixed(current.air.dewPoint, 1)} °C, the dew point. Add water and it moves up; heat it and it moves right.
          </p>
          <dl className={styles.metrics}>
            <div>
              <dt>Dew point</dt>
              <dd>{fixed(current.air.dewPoint, 1)} °C</dd>
            </div>
            <div>
              <dt>Wet-bulb</dt>
              <dd>{fixed(current.air.wetBulb, 1)} °C</dd>
            </div>
            <div>
              <dt>Humidity ratio</dt>
              <dd>{fixed(current.air.humidityRatio * 1000, 1)} g/kg</dd>
            </div>
            <div>
              <dt>Vapour pressure</dt>
              <dd>{fixed(current.air.vapourPressure, 0)} Pa</dd>
            </div>
            <div>
              <dt>Enthalpy</dt>
              <dd>{fixed(current.air.enthalpy, 1)} kJ/kg</dd>
            </div>
            <div>
              <dt>Specific volume</dt>
              <dd>{fixed(current.air.specificVolume, 3)} m³/kg</dd>
            </div>
            <div>
              <dt>Density</dt>
              <dd>{fixed(current.air.density, 3)} kg/m³</dd>
            </div>
            <div>
              <dt>Vapour pressure deficit</dt>
              <dd>{fixed(current.air.vapourPressureDeficit, 0)} Pa</dd>
            </div>
          </dl>
        </div>
      )}
      <p className={styles.fieldHint}>
        <Badge kind="calculated" /> Every line and point is computed from the same equations as the numbers (ASHRAE
        Handbook, Fundamentals, chapter 1), at{' '}
        {derived.pressure.assumed
          ? 'standard atmospheric pressure, assumed'
          : `${fixed(derived.pressure.pascals / 100, 0)} hPa`}
        . The cooling path shows where the air would meet saturation; it does not say how much water would condense.
      </p>
    </section>
  );
}
