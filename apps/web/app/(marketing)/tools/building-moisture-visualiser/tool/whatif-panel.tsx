'use client';

import {
  fixed,
  isUnchanged,
  moistureExcess,
  noScenario,
  type Derived,
  type Investigation,
  type Scenario,
  type ScenarioResult,
} from '@fmstead/moisture';
import { useEffect, useRef, useState } from 'react';
import { Badge, SliderField } from './fields';
import { humidityColour } from './scales';
import styles from '../tool.module.css';

const signed = (n: number, digits = 1) => `${n >= 0 ? '+' : '−'}${fixed(Math.abs(n), digits)}`;

/**
 * Each surface's relative humidity before and after the change, as bars on one scale, with the screening level and
 * saturation marked. It shows at a glance which surfaces a scenario moves towards or away from them.
 */
function SurfaceBars({
  rows,
  threshold,
}: {
  rows: Array<{ id: string; label: string; before: number; after: number }>;
  threshold: number;
}) {
  // The picture is drawn at the width it is given, so its writing is the same size on a phone as on a desk. On a narrow
  // screen each surface's name goes above its bars instead of beside them.
  const frame = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setW(Math.max(300, Math.min(720, Math.round(entry.contentRect.width))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const narrow = w < 560;
  const left = narrow ? 14 : 150;
  const right = narrow ? 44 : 24;
  const top = 30;
  const rowH = narrow ? 76 : 52;
  const h = top + rows.length * rowH + 30;
  const MAX = 120;
  const x = (v: number) => left + (Math.min(MAX, Math.max(0, v)) / MAX) * (w - left - right);
  const description = rows
    .map((r) => `${r.label}: ${fixed(r.before, 0)} % now, ${fixed(r.after, 0)} % in the scenario`)
    .join('. ');
  return (
    <figure className={styles.surfaceBars}>
      <div ref={frame}>
        <svg
          data-image="Surface humidity, measured and in the scenario"
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={`Surface relative humidity, measured and in the scenario. ${description}`}
          className={styles.surfaceBarsSvg}
        >
          <rect width={w} height={h} className={styles.chartBg} />
          {[0, 20, 40, 60, 80, 100].map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top - 6} y2={h - 26} className={styles.gridLine} />
              <text x={x(t)} y={h - 8} textAnchor="middle" className={styles.tick}>
                {t} %
              </text>
            </g>
          ))}
          <line x1={x(threshold)} x2={x(threshold)} y1={top - 10} y2={h - 26} className={styles.thresholdLine} />
          <text x={Math.min(x(threshold), w - 70)} y={top - 14} textAnchor="middle" className={styles.curveLabel}>
            Screening level {fixed(threshold, 0)} %
          </text>
          <line x1={x(100)} x2={x(100)} y1={top - 10} y2={h - 26} className={styles.saturationLine} />
          {rows.map((r, i) => {
            const y = top + i * rowH;
            const barTop = narrow ? y + 22 : y + 4;
            const bar = (v: number, dy: number, muted: boolean) => (
              <g>
                <rect
                  x={left}
                  y={barTop + dy}
                  width={w - left - right}
                  height="14"
                  rx="7"
                  className={styles.barTrack}
                />
                <rect
                  x={left}
                  y={barTop + dy}
                  width={Math.max(4, x(v) - left)}
                  height="14"
                  rx="7"
                  style={{ fill: muted ? 'var(--graphite-400)' : humidityColour(v, threshold) }}
                  opacity={muted ? 0.8 : 1}
                />
                <text x={Math.min(x(v) + 8, w - 52)} y={barTop + dy + 11} className={styles.barValue}>
                  {fixed(v, 0)} %
                </text>
              </g>
            );
            return (
              <g key={r.id}>
                <text
                  x={narrow ? left : left - 12}
                  y={narrow ? y + 14 : y + 30}
                  textAnchor={narrow ? 'start' : 'end'}
                  className={styles.barLabel}
                >
                  {r.label}
                </text>
                {bar(r.before, 0, true)}
                {bar(r.after, 20, false)}
              </g>
            );
          })}
        </svg>
      </div>
      <ul className={styles.profileKey} aria-label="Key to the bars">
        {/* The saved image copies a key from a span swatch or a small picture, so these are one or the other. */}
        <li>
          <span className={styles.keySwatch} style={{ background: 'var(--graphite-400)' }} aria-hidden="true" />{' '}
          Measured now
        </li>
        <li>
          <svg width="28" height="12" viewBox="0 0 28 12" aria-hidden="true" className={styles.keyPicture}>
            <defs>
              <linearGradient id="barKeyGradient" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--green-500)" />
                <stop offset="0.5" stopColor="var(--amber-500)" />
                <stop offset="1" stopColor="var(--red-500)" />
              </linearGradient>
            </defs>
            <rect width="28" height="12" rx="6" fill="url(#barKeyGradient)" />
          </svg>{' '}
          In the scenario, coloured by how near the screening level it is
        </li>
      </ul>
    </figure>
  );
}

/** One plain sentence per change the surveyor has made, to read out. */
export function scenarioSentences(derived: Derived, scenario: Scenario, result: ScenarioResult | null): string[] {
  if (!result || result.air.status !== 'ok' || derived.inside.status !== 'ok') return [];
  const before = derived.inside.value;
  const after = result.air.value;
  const out: string[] = [];
  // Only changes that were really worked through are described. One that could not be calculated is left out here and
  // explained in the notes beside the results.
  if (result.applied.heating || result.applied.ventilation || result.applied.moisture) {
    const parts: string[] = [];
    if (result.applied.ventilation)
      parts.push(`${Math.round(scenario.ventilationShare * 100)} % of the air were replaced with outside air`);
    if (result.applied.heating)
      parts.push(
        `the room air were ${fixed(Math.abs(scenario.heatingDelta), 1)} K ${scenario.heatingDelta > 0 ? 'warmer' : 'cooler'}`,
      );
    if (result.applied.moisture)
      parts.push(
        `${fixed(Math.abs(scenario.moistureChange), 1)} g/kg of water were ${scenario.moistureChange < 0 ? 'removed from' : 'added to'} the air`,
      );
    out.push(
      `If ${parts.join(' and ')}, the dew point would change from ${fixed(before.dewPoint, 1)} °C to ${fixed(after.dewPoint, 1)} °C and the relative humidity from ${fixed(before.relativeHumidity, 0)} % to ${fixed(after.relativeHumidity, 0)} %. Surface temperatures are kept as measured unless changed below.`,
    );
  }
  for (const s of result.surfaces) {
    if (s.deltaTemperature === 0 || !s.before || !s.after) continue;
    out.push(
      `If ${s.label.toLowerCase()} were ${fixed(Math.abs(s.deltaTemperature), 1)} K ${s.deltaTemperature > 0 ? 'warmer' : 'colder'}, its surface relative humidity would change from ${fixed(s.before.surfaceRelativeHumidity, 0)} % to ${fixed(s.after.surfaceRelativeHumidity, 0)} %${s.before.belowDewPoint && !s.after.belowDewPoint ? ' and it would no longer be below the dew point' : !s.before.belowDewPoint && s.after.belowDewPoint ? ' and it would be below the dew point' : ''}.`,
    );
  }
  return out;
}

export function WhatIfPanel({
  investigation,
  derived,
  scenario,
  setScenario,
  result,
  view,
  setView,
}: {
  investigation: Investigation;
  derived: Derived;
  scenario: Scenario;
  setScenario: (s: Scenario) => void;
  result: ScenarioResult | null;
  view: 'measured' | 'scenario';
  setView: (v: 'measured' | 'scenario') => void;
}) {
  if (derived.inside.status !== 'ok') {
    return (
      <section className={styles.lab} aria-labelledby="wi-title">
        <h2 id="wi-title">What if conditions changed?</h2>
        <p>The simulator starts from your measured inside air. Enter the inside temperature and humidity to use it.</p>
      </section>
    );
  }
  const before = derived.inside.value;
  const after = result && result.air.status === 'ok' ? result.air.value : before;
  const outside = derived.outside.status === 'ok' ? derived.outside.value : null;
  const measured = derived.surfaces.filter((s) => s.analysis.status === 'ok');
  const unchanged = isUnchanged(scenario);
  const sentences = scenarioSentences(derived, scenario, result);

  const airRows: Array<[string, string, string, string]> = [
    [
      'Air temperature',
      `${fixed(before.dryBulb, 1)} °C`,
      `${fixed(after.dryBulb, 1)} °C`,
      `${signed(after.dryBulb - before.dryBulb)} K`,
    ],
    [
      'Relative humidity',
      `${fixed(before.relativeHumidity, 0)} %`,
      `${fixed(after.relativeHumidity, 0)} %`,
      `${signed(after.relativeHumidity - before.relativeHumidity, 0)} points`,
    ],
    [
      'Dew point',
      `${fixed(before.dewPoint, 1)} °C`,
      `${fixed(after.dewPoint, 1)} °C`,
      `${signed(after.dewPoint - before.dewPoint)} K`,
    ],
    [
      'Absolute humidity',
      `${fixed(before.absoluteHumidity, 1)} g/m³`,
      `${fixed(after.absoluteHumidity, 1)} g/m³`,
      `${signed(after.absoluteHumidity - before.absoluteHumidity)} g/m³`,
    ],
    [
      'Humidity ratio',
      `${fixed(before.humidityRatio * 1000, 1)} g/kg`,
      `${fixed(after.humidityRatio * 1000, 1)} g/kg`,
      `${signed((after.humidityRatio - before.humidityRatio) * 1000)} g/kg`,
    ],
    [
      'Vapour pressure',
      `${fixed(before.vapourPressure, 0)} Pa`,
      `${fixed(after.vapourPressure, 0)} Pa`,
      `${signed(after.vapourPressure - before.vapourPressure, 0)} Pa`,
    ],
  ];
  if (outside) {
    const e0 = moistureExcess(before, outside);
    const e1 = moistureExcess(after, outside);
    airRows.push([
      'Internal moisture excess',
      `${fixed(e0, 1)} g/m³`,
      `${fixed(e1, 1)} g/m³`,
      `${signed(e1 - e0)} g/m³`,
    ]);
  }

  return (
    <section className={styles.lab} aria-labelledby="wi-title">
      <div className={styles.labHead}>
        <h2 id="wi-title">What if conditions changed?</h2>
        <p>
          Your readings stay as the baseline. Change the conditions below and see what the calculations give.{' '}
          <Badge kind="scenario" /> This shows what different conditions would mean for the readings. It is not a
          prediction of how the building will respond: warming the room does not warm a cold wall by the same amount.
        </p>
      </div>

      <div className={styles.whatifGrid}>
        <div className={styles.whatifControls}>
          <div className={styles.labControls}>
            <h3>The room air</h3>
            <SliderField
              label="Replace room air with outside air"
              unit="%"
              value={Math.round(scenario.ventilationShare * 100)}
              min={0}
              max={60}
              step={5}
              onChange={(v) => setScenario({ ...scenario, ventilationShare: v / 100 })}
            />
            {!outside && <p className={styles.fieldHint}>This needs the outside air readings.</p>}
            <SliderField
              label="Change room air temperature"
              unit="K"
              value={scenario.heatingDelta}
              min={-5}
              max={10}
              step={0.5}
              format={(v) => signed(v)}
              onChange={(v) => setScenario({ ...scenario, heatingDelta: v })}
            />
            <SliderField
              label="Add or remove water from the air"
              unit="g/kg"
              value={scenario.moistureChange}
              min={-4}
              max={4}
              step={0.1}
              format={(v) => signed(v)}
              onChange={(v) => setScenario({ ...scenario, moistureChange: v })}
            />
          </div>
          <div className={styles.labControls}>
            <h3>Surfaces, changed on their own</h3>
            {measured.length === 0 && (
              <p className={styles.fieldHint}>Enter a surface temperature to change it here.</p>
            )}
            {measured.map((s) => (
              <SliderField
                key={s.surface.id}
                label={s.surface.label}
                unit="K"
                value={scenario.surfaceDeltas[s.surface.id] ?? 0}
                min={-5}
                max={8}
                step={0.5}
                format={(v) => signed(v)}
                onChange={(v) =>
                  setScenario({ ...scenario, surfaceDeltas: { ...scenario.surfaceDeltas, [s.surface.id]: v } })
                }
              />
            ))}
          </div>
        </div>
        <div>
          <div className={styles.buttonRow}>
            <button type="button" className="btn" onClick={() => setScenario({ ...noScenario(), heatingDelta: 3 })}>
              Heat the room by 3 K
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setScenario({ ...noScenario(), moistureChange: -1.5 })}
            >
              Remove 1.5 g/kg of water
            </button>
            <button type="button" className="btn" onClick={() => setScenario(noScenario())} disabled={unchanged}>
              Back to the readings
            </button>
          </div>
        </div>

        <div>
          <div className={styles.segment} role="group" aria-label="Show in the room view">
            <button type="button" aria-pressed={view === 'measured'} onClick={() => setView('measured')}>
              Measured
            </button>
            <button type="button" aria-pressed={view === 'scenario'} onClick={() => setView('scenario')}>
              Scenario
            </button>
          </div>
          <p className={styles.fieldHint}>
            The room view, condensation views and chart show the{' '}
            {view === 'scenario' ? 'scenario' : 'measured conditions'}.
          </p>
          <div
            className={styles.tableWrap}
            role="region"
            aria-label="Table, scrolls sideways on narrow screens"
            tabIndex={0}
          >
            <table className={styles.table}>
              <caption>
                The air: measured against the scenario <Badge kind="scenario" />
              </caption>
              <thead>
                <tr>
                  <th scope="col">Quantity</th>
                  <th scope="col">Measured</th>
                  <th scope="col">Scenario</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {airRows.map(([name, a, b, c]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{a}</td>
                    <td>{b}</td>
                    <td>{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {result && result.surfaces.some((s) => s.before && s.after) && (
        <SurfaceBars
          threshold={investigation.threshold}
          rows={result.surfaces
            .filter((s) => s.before && s.after)
            .map((s) => ({
              id: s.id,
              label: s.label,
              before: s.before!.surfaceRelativeHumidity,
              after: s.after!.surfaceRelativeHumidity,
            }))}
        />
      )}

      {result && result.surfaces.some((s) => s.before) && (
        <div
          className={styles.tableWrap}
          role="region"
          aria-label="Table, scrolls sideways on narrow screens"
          tabIndex={0}
        >
          <table className={styles.table}>
            <caption>
              Each surface <Badge kind="scenario" />
            </caption>
            <thead>
              <tr>
                <th scope="col">Surface</th>
                <th scope="col">Temperature</th>
                <th scope="col">Surface relative humidity</th>
                <th scope="col">Surface minus dew point</th>
                <th scope="col">Condensation conditions</th>
                <th scope="col">At or above {fixed(investigation.threshold, 0)} % (screening)</th>
              </tr>
            </thead>
            <tbody>
              {result.surfaces
                .filter((s) => s.before && s.after)
                .map((s) => {
                  const b = s.before!;
                  const a = s.after!;
                  const rh = (n: number) => `${fixed(n, 0)} %`;
                  const yn = (v: boolean) => (v ? 'Yes' : 'No');
                  return (
                    <tr key={s.id}>
                      <th scope="row">{s.label}</th>
                      <td>
                        {fixed(b.surfaceTemperature, 1)} → {fixed(a.surfaceTemperature, 1)} °C
                      </td>
                      <td>
                        {rh(b.surfaceRelativeHumidity)} → {rh(a.surfaceRelativeHumidity)}
                      </td>
                      <td>
                        {signed(b.marginToDewPoint)} → {signed(a.marginToDewPoint)} K
                      </td>
                      <td>
                        {yn(b.belowDewPoint)} → {yn(a.belowDewPoint)}
                      </td>
                      <td>
                        {yn(b.atOrAboveThreshold)} → {yn(a.atOrAboveThreshold)}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {sentences.length > 0 && (
        <div className={styles.sentences} aria-live="polite">
          <h3>To say to a client</h3>
          {sentences.map((s) => (
            <p key={s}>{s}</p>
          ))}
        </div>
      )}
      {result && result.notes.length > 0 && (
        <ul className={styles.notes}>
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
