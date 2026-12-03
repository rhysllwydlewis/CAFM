'use client';

import { useId, useState } from 'react';
import { fixed, type Derived, type Investigation } from '@fmstead/moisture';
import { NumField } from './fields';
import styles from '../tool.module.css';

type Update = (change: (i: Investigation) => Investigation) => void;

/**
 * A small tool to check one room: the air's temperature and humidity and the temperature of one surface, with what
 * they mean in plain words. It reads and writes the same record as the advanced tool, so what is entered here is
 * there when the advanced tool is opened, and the other way round.
 */
export function QuickCheck({
  investigation,
  derived,
  update,
  onAdvanced,
  onExample,
}: {
  investigation: Investigation;
  derived: Derived;
  update: Update;
  onAdvanced: () => void;
  onExample: () => void;
}) {
  const titleId = useId();
  const selectId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const surfaces = investigation.surfaces;
  // Until a surface is picked or edited, the one shown is the coldest that has a reading (the one to worry about), or
  // the first. Once one is picked or edited it stays, so a number being typed never moves the choice under it.
  const coldest = surfaces.reduce<(typeof surfaces)[number] | null>(
    (best, s) => (s.temperature !== null && (best === null || s.temperature < best.temperature!) ? s : best),
    null,
  );
  const surface = surfaces.find((s) => s.id === chosen) ?? coldest ?? surfaces[0] ?? null;
  const entered = investigation.inside.humidityKind === 'relativeHumidity';
  const air = derived.inside.status === 'ok' ? derived.inside.value : null;
  const derivedSurface = surface ? derived.surfaces.find((s) => s.surface.id === surface.id) : undefined;
  const analysis = derivedSurface?.analysis.status === 'ok' ? derivedSurface.analysis.value : null;

  const missing: string[] = [];
  if (investigation.inside.temperature === null) missing.push('the room temperature');
  if (investigation.inside.humidity === null) missing.push('the room humidity');
  if (surface && surface.temperature === null) missing.push('the surface temperature');
  const nothingToCheck = surface === null;

  const usable = (...values: number[]) => values.every((v) => Number.isFinite(v));
  const verdict =
    air && analysis && surface
      ? analysis.belowDewPoint
        ? {
            state: 'bad' as const,
            title: 'Condensation',
            text: `At ${fixed(air.dryBulb, 1)} °C and ${fixed(air.relativeHumidity, 0)} % humidity, water can form on anything at or below ${fixed(air.dewPoint, 1)} °C (its dew point). The ${surface.label.toLowerCase()} is ${fixed(analysis.surfaceTemperature, 1)} °C, ${analysis.marginToDewPoint === 0 ? 'right at that point' : `${fixed(Math.abs(analysis.marginToDewPoint), 1)} °C below it`}.`,
            ways: usable(analysis.minimumTemperatureToAvoidCondensation, analysis.maximumRoomRHToAvoidCondensation)
              ? `Keep it above ${fixed(analysis.minimumTemperatureToAvoidCondensation, 1)} °C, or keep the room under ${fixed(analysis.maximumRoomRHToAvoidCondensation, 0)} % humidity at this temperature.`
              : null,
          }
        : analysis.atOrAboveThreshold
          ? {
              state: 'warn' as const,
              title: 'Condensation risk',
              text: `The ${surface.label.toLowerCase()} is ${fixed(analysis.surfaceTemperature, 1)} °C, only ${fixed(analysis.marginToDewPoint, 1)} °C above the dew point (${fixed(air.dewPoint, 1)} °C). The air against it is ${fixed(analysis.surfaceRelativeHumidity, 0)} % humid, at or above the ${fixed(analysis.threshold, 0)} % level used to screen for mould. That is a warning, not proof that mould is growing.`,
              ways: usable(analysis.minimumTemperatureForThreshold, analysis.maximumRoomRHForThreshold)
                ? `Keep it above ${fixed(analysis.minimumTemperatureForThreshold, 1)} °C, or keep the room under ${fixed(analysis.maximumRoomRHForThreshold, 0)} % humidity at this temperature.`
                : null,
            }
          : {
              state: 'ok' as const,
              title: 'OK',
              text: `The ${surface.label.toLowerCase()} is ${fixed(analysis.surfaceTemperature, 1)} °C, ${fixed(analysis.marginToDewPoint, 1)} °C above the dew point (${fixed(air.dewPoint, 1)} °C). The air against it is ${fixed(analysis.surfaceRelativeHumidity, 0)} % humid, under the ${fixed(analysis.threshold, 0)} % screening level. This is one moment: it can change with the weather, the heating and how the room is used.`,
              ways: null,
            }
      : null;

  // The gauge runs from a little under the lowest of the temperatures to a little over the highest. Red is colder than the
  // dew point (condensation), amber is above it but still at the screening humidity (a risk), green is clear of both.
  const marks =
    air && analysis
      ? [
          { id: 'surface', label: 'Surface', value: analysis.surfaceTemperature },
          { id: 'dew', label: 'Dew point', value: air.dewPoint },
          { id: 'room', label: 'Room air', value: air.dryBulb },
        ]
      : [];
  // Each label has a row of its own, in the order of the temperatures, so they can never sit on one another.
  const ordered = [...marks].sort((a, b) => a.value - b.value);
  const edge =
    analysis && Number.isFinite(analysis.minimumTemperatureForThreshold)
      ? Math.max(analysis.minimumTemperatureForThreshold, analysis.minimumTemperatureToAvoidCondensation)
      : (air?.dewPoint ?? 0);
  const lo = marks.length ? Math.min(...marks.map((m) => m.value)) - 2 : 0;
  const hi = marks.length ? Math.max(...marks.map((m) => m.value), edge) + 2 : 1;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  // A label near either end is lined up with the end of the bar instead of hanging past it.
  const align = (v: number) => {
    const f = (v - lo) / (hi - lo);
    return f < 0.25 ? 'start' : f > 0.75 ? 'end' : 'middle';
  };
  const zones =
    air && analysis
      ? `linear-gradient(90deg, var(--red-500) 0 ${at(air.dewPoint)}, var(--amber-500) ${at(air.dewPoint)} ${at(edge)}, var(--green-500) ${at(edge)} 100%)`
      : undefined;

  return (
    <section className={styles.quick} id="quick-check" aria-labelledby={titleId}>
      <div className={styles.quickHead}>
        <h2 id={titleId}>Check a room</h2>
        <p>
          Three readings show whether condensation is likely on a cold surface. Use a thermometer and hygrometer in the
          room, and a surface thermometer on the coldest place you can find.
        </p>
        <div className={styles.buttonRow}>
          <button type="button" className="btn" onClick={onExample}>
            Start from an example
          </button>
        </div>
      </div>

      <div className={styles.quickGrid}>
        <div className={styles.quickInputs}>
          <NumField
            label="Room air temperature"
            unit="°C"
            value={investigation.inside.temperature}
            min={-40}
            max={60}
            step={0.1}
            slider
            sliderMin={0}
            sliderMax={30}
            onChange={(temperature) => update((i) => ({ ...i, inside: { ...i.inside, temperature } }))}
          />
          {entered ? (
            <NumField
              label="Room relative humidity"
              unit="%"
              value={investigation.inside.humidity}
              min={0}
              max={100}
              step={1}
              slider
              sliderMin={20}
              sliderMax={100}
              onChange={(humidity) => update((i) => ({ ...i, inside: { ...i.inside, humidity } }))}
            />
          ) : (
            <p className={styles.fieldHint}>
              The room humidity was entered in another unit in the advanced tool.{' '}
              <button type="button" className={styles.linkButton} onClick={onAdvanced}>
                Open the advanced tool to change it
              </button>
            </p>
          )}
          {surface && (
            <>
              <div className={styles.field}>
                <label htmlFor={selectId}>Which surface is it?</label>
                <select id={selectId} value={surface.id} onChange={(e) => setChosen(e.target.value)}>
                  {surfaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <NumField
                label="Surface temperature"
                unit="°C"
                value={surface.temperature}
                min={-40}
                max={60}
                step={0.1}
                slider
                sliderMin={0}
                sliderMax={30}
                onChange={(temperature) => {
                  setChosen(surface.id);
                  update((i) => ({
                    ...i,
                    surfaces: i.surfaces.map((s) => (s.id === surface.id ? { ...s, temperature } : s)),
                  }));
                }}
              />
            </>
          )}
        </div>

        <div className={styles.quickResult}>
          {/* Said aloud only when the result changes between OK, risk and condensation, not on every number typed. */}
          <p className={styles.srOnly} role="status">
            {verdict ? verdict.title : ''}
          </p>
          {derived.problems.length > 0 && (
            <ul className={styles.problems} role="alert">
              {derived.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {verdict ? (
            <>
              <div className={styles.quickVerdict} data-state={verdict.state}>
                <p
                  className={styles.quickTag}
                  data-state={verdict.state}
                  data-verdict={verdict.state}
                  aria-hidden="true"
                >
                  {verdict.title}
                </p>
                <p>{verdict.text}</p>
                {verdict.ways && (
                  <p>
                    <strong>What would change it:</strong> {verdict.ways}
                  </p>
                )}
              </div>
              <div className={styles.gauge} aria-hidden="true">
                <div className={styles.gaugeTrack} style={{ background: zones }} />
                {ordered.map((m, n) => (
                  <div key={m.id} className={styles.gaugeMark} data-mark={m.id} style={{ left: at(m.value) }}>
                    <span data-row={n} data-align={align(m.value)}>
                      {m.label} {fixed(m.value, 1)} °C
                    </span>
                  </div>
                ))}
              </div>
              <div className={styles.gaugeKey} aria-hidden="true">
                <p>
                  <span data-mark="surface">Surface</span>
                  <span data-mark="dew">Dew point</span>
                  <span data-mark="room">Room air</span>
                </p>
                <p>
                  <span data-zone="bad">Condensation</span>
                  <span data-zone="warn">Risk</span>
                  <span data-zone="ok">OK</span>
                </p>
              </div>
            </>
          ) : (
            <p className={styles.quickEmpty}>
              {nothingToCheck
                ? 'There is no surface to check. Add one in the advanced tool.'
                : missing.length
                  ? `Enter ${missing.join(' and ')} to see the result.`
                  : 'The readings entered cannot be used. See the message above.'}
            </p>
          )}
          <p className={styles.fieldHint}>
            Condensation is only one cause of damp. A leak, rain, the ground or a wall that is wet inside need other
            checks.{' '}
            <button type="button" className={styles.linkButton} onClick={onAdvanced}>
              The advanced tool has meter readings, wall maps, logger data and reports.
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}
