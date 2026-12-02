'use client';

import { useMemo, useState } from 'react';
import {
  MATERIALS,
  MAX_READINGS,
  MAX_VISITS,
  MAX_WALLS,
  METHODS,
  OBSERVATIONS,
  SCALES,
  checkReading,
  fixed,
  interpretReading,
  methodProfile,
  scaleProfile,
  timberEquilibriumMoisture,
  usableReadings,
  type Derived,
  type Investigation,
  type MaterialId,
  type MeterMethod,
  type MeterReading,
  type ObservationKey,
  type ScaleId,
} from '@fmstead/moisture';
import { Badge, NumField } from './fields';
import { newId } from './photo-store';
import styles from '../tool.module.css';

export interface MeterUi {
  wallId: string | null;
  visitId: string | null;
}

export function MeterPanel({
  investigation,
  update,
  derived,
  ui,
  setUi,
}: {
  investigation: Investigation;
  update: (change: (inv: Investigation) => Investigation) => void;
  derived: Derived;
  ui: MeterUi;
  setUi: (ui: MeterUi) => void;
}) {
  const m = investigation.meter;
  const wall = m.walls.find((w) => w.id === ui.wallId) ?? m.walls[0] ?? null;
  const visit = m.visits.find((v) => v.id === ui.visitId) ?? m.visits[m.visits.length - 1] ?? null;
  const [wallName, setWallName] = useState('');
  const [wallW, setWallW] = useState<number | null>(4000);
  const [wallH, setWallH] = useState<number | null>(2400);
  const [visitLabel, setVisitLabel] = useState('');
  const [visitDate, setVisitDate] = useState('');
  const [method, setMethod] = useState<MeterMethod>('capacitance');
  const [scale, setScale] = useState<ScaleId>('relative');
  const [material, setMaterial] = useState<MaterialId>('brick');
  const [x, setX] = useState<number | null>(null);
  const [y, setY] = useState<number | null>(null);
  const [depth, setDepth] = useState<number | null>(null);
  const [value, setValue] = useState<number | null>(null);
  const [instrument, setInstrument] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const scales = methodProfile(method).scales;
  const shown = useMemo(
    () => m.readings.filter((r) => r.wallId === wall?.id && r.visitId === visit?.id),
    [m.readings, wall?.id, visit?.id],
  );
  const usedScales = [...new Set(usableReadings(m).map((r) => r.scale))];
  const air = derived.inside.status === 'ok' ? derived.inside.value : null;

  const addWall = () => {
    if (!wallName.trim() || wallW === null || wallH === null)
      return setError('Give the wall a name, a length and a height.');
    if (wallW < 100 || wallW > 30000 || wallH < 100 || wallH > 30000)
      return setError('A wall is between 100 mm and 30,000 mm each way.');
    if (m.walls.length >= MAX_WALLS) return setError(`An investigation holds up to ${MAX_WALLS} walls.`);
    const id = newId('wall');
    update((i) => ({
      ...i,
      meter: {
        ...i.meter,
        walls: [
          ...i.meter.walls,
          { id, name: wallName.trim().slice(0, 80), widthMm: wallW, heightMm: wallH, hasPhoto: false },
        ],
      },
    }));
    setUi({ ...ui, wallId: id });
    setWallName('');
    setError(null);
  };
  const addVisit = () => {
    if (!visitLabel.trim()) return setError('Give the visit a name, for example "First visit" or "Three weeks later".');
    if (m.visits.length >= MAX_VISITS) return setError(`An investigation holds up to ${MAX_VISITS} visits.`);
    const id = newId('visit');
    update((i) => ({
      ...i,
      meter: {
        ...i.meter,
        visits: [...i.meter.visits, { id, label: visitLabel.trim().slice(0, 80), date: visitDate }],
      },
    }));
    setUi({ ...ui, visitId: id });
    setVisitLabel('');
    setVisitDate('');
    setError(null);
  };
  const addReading = () => {
    if (!wall || !visit) return setError('Add a wall and a visit first.');
    if (m.readings.length >= MAX_READINGS) return setError(`An investigation holds up to ${MAX_READINGS} readings.`);
    const reading: MeterReading = {
      id: newId('r'),
      wallId: wall.id,
      visitId: visit.id,
      xMm: x ?? Number.NaN,
      yMm: y ?? Number.NaN,
      depthMm: depth,
      method,
      scale,
      value: value ?? Number.NaN,
      material,
      instrument: instrument.trim(),
      note: note.trim(),
    };
    if (value === null || x === null || y === null)
      return setError('Enter the reading and its position along and up the wall.');
    if (x > wall.widthMm || y > wall.heightMm)
      return setError(`That position is off the wall (${wall.widthMm} mm by ${wall.heightMm} mm).`);
    const problem = checkReading(reading);
    if (problem) return setError(problem);
    update((i) => ({ ...i, meter: { ...i.meter, readings: [...i.meter.readings, reading] } }));
    setValue(null);
    setNote('');
    setError(null);
  };

  const meaningOf = (r: MeterReading) => interpretReading(r);

  const answered = OBSERVATIONS.filter(
    (o) => m.observations[o.key] !== null && m.observations[o.key] !== undefined,
  ).length;
  return (
    <section className={styles.lab} aria-labelledby="meter-title">
      <div className={styles.labHead}>
        <h2 id="meter-title">Moisture meter readings</h2>
        <p>
          Enter what your instrument shows, on the scale it shows it. Each reading stays on its own scale: a number from
          a meter is only a moisture content where the meter is measuring one, and scales from different instruments are
          not interchangeable. A reading of 25 % WME on masonry is not 25 % water. <Badge kind="measured" /> Your
          readings. <Badge kind="calculated" /> What each one can and cannot mean.
        </p>
      </div>

      <div className={styles.meterGrid}>
        <fieldset className={styles.group}>
          <legend>Walls</legend>
          {m.walls.length === 0 && <p className={styles.fieldHint}>Add the wall the readings were taken on.</p>}
          <ul className={styles.plainList}>
            {m.walls.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  className={styles.linkButton}
                  aria-pressed={wall?.id === w.id}
                  onClick={() => setUi({ ...ui, wallId: w.id })}
                >
                  {w.name}
                </button>{' '}
                <span className={styles.fieldHint}>
                  {w.widthMm} × {w.heightMm} mm
                </span>{' '}
                <button
                  type="button"
                  className={`btn ${styles.small}`}
                  aria-label={`Remove ${w.name}`}
                  onClick={() =>
                    update((i) => ({
                      ...i,
                      meter: {
                        ...i.meter,
                        walls: i.meter.walls.filter((x) => x.id !== w.id),
                        readings: i.meter.readings.filter((r) => r.wallId !== w.id),
                      },
                    }))
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.field}>
            <label htmlFor="wall-name">New wall name</label>
            <input
              id="wall-name"
              type="text"
              maxLength={80}
              value={wallName}
              onChange={(e) => setWallName(e.target.value)}
              placeholder="South wall, hall"
            />
          </div>
          <div className={styles.twoUp}>
            <NumField label="Length" unit="mm" value={wallW} min={100} max={30000} step={50} onChange={setWallW} />
            <NumField label="Height" unit="mm" value={wallH} min={100} max={30000} step={50} onChange={setWallH} />
          </div>
          <button type="button" className="btn" onClick={addWall}>
            Add wall
          </button>
        </fieldset>

        <fieldset className={styles.group}>
          <legend>Visits</legend>
          {m.visits.length === 0 && (
            <p className={styles.fieldHint}>A visit is one day of readings. Add another later to see what changed.</p>
          )}
          <ul className={styles.plainList}>
            {m.visits.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className={styles.linkButton}
                  aria-pressed={visit?.id === v.id}
                  onClick={() => setUi({ ...ui, visitId: v.id })}
                >
                  {v.label}
                </button>{' '}
                <span className={styles.fieldHint}>{v.date}</span>{' '}
                <button
                  type="button"
                  className={`btn ${styles.small}`}
                  aria-label={`Remove ${v.label}`}
                  onClick={() =>
                    update((i) => ({
                      ...i,
                      meter: {
                        ...i.meter,
                        visits: i.meter.visits.filter((x) => x.id !== v.id),
                        readings: i.meter.readings.filter((r) => r.visitId !== v.id),
                      },
                    }))
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.field}>
            <label htmlFor="visit-label">New visit name</label>
            <input
              id="visit-label"
              type="text"
              maxLength={80}
              value={visitLabel}
              onChange={(e) => setVisitLabel(e.target.value)}
              placeholder="First visit"
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="visit-date">Date</label>
            <input id="visit-date" type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
          </div>
          <button type="button" className="btn" onClick={addVisit}>
            Add visit
          </button>
        </fieldset>

        <fieldset className={`${styles.group} ${styles.spanAll}`}>
          <legend>Add a reading</legend>
          <p className={styles.fieldHint}>
            {wall && visit ? `On ${wall.name}, ${visit.label}.` : 'Add a wall and a visit first.'} Positions are
            measured from the left edge and from the floor.
          </p>
          <div className={styles.readingForm}>
            <div className={styles.twoUp}>
              <NumField label="Along the wall" unit="mm" value={x} min={0} max={30000} step={50} onChange={setX} />
              <NumField label="Up from the floor" unit="mm" value={y} min={0} max={30000} step={50} onChange={setY} />
            </div>
            <NumField
              label="Depth (blank is the surface)"
              unit="mm"
              value={depth}
              min={0}
              max={1000}
              step={5}
              onChange={setDepth}
            />
            <div className={styles.field}>
              <label htmlFor="meter-method">How it was measured</label>
              <select
                id="meter-method"
                value={method}
                onChange={(e) => {
                  const next = e.target.value as MeterMethod;
                  setMethod(next);
                  // The scale has to be one the method gives.
                  if (!methodProfile(next).scales.includes(scale)) setScale(methodProfile(next).scales[0]!);
                }}
              >
                {METHODS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="meter-scale">Scale on the instrument</label>
              <select id="meter-scale" value={scale} onChange={(e) => setScale(e.target.value as ScaleId)}>
                {scales.map((s) => (
                  <option key={s} value={s}>
                    {scaleProfile(s).label} ({scaleProfile(s).unit})
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="meter-material">Material measured</label>
              <select
                id="meter-material"
                value={material}
                onChange={(e) => {
                  const next = e.target.value as MaterialId;
                  setMaterial(next);
                  if (next === 'timber' && method === 'pin') setScale('timberMC');
                }}
              >
                {MATERIALS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <NumField
              label="Reading"
              unit={scaleProfile(scale).unit}
              value={value}
              min={scaleProfile(scale).min}
              max={scaleProfile(scale).max}
              step={0.1}
              onChange={setValue}
            />
            <div className={styles.field}>
              <label htmlFor="meter-instrument">Instrument make, model and mode</label>
              <input
                id="meter-instrument"
                type="text"
                maxLength={120}
                value={instrument}
                onChange={(e) => setInstrument(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="meter-note">Note</label>
              <input
                id="meter-note"
                type="text"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          {error && (
            <p className={styles.fieldError} role="alert">
              {error}
            </p>
          )}
          <button type="button" className="btn primary" onClick={addReading} disabled={!wall || !visit}>
            Add reading
          </button>
        </fieldset>
      </div>

      <h3>
        Readings{wall && visit ? `: ${wall.name}, ${visit.label}` : ''} ({shown.length})
      </h3>
      {shown.length === 0 ? (
        <p className={styles.fieldHint}>No readings yet for this wall and visit.</p>
      ) : (
        <div
          className={styles.tableWrap}
          role="region"
          aria-label="Readings, scrolls sideways on narrow screens"
          tabIndex={0}
        >
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Place</th>
                <th scope="col">Depth</th>
                <th scope="col">Method and scale</th>
                <th scope="col">Reading</th>
                <th scope="col">What it can mean</th>
                <th scope="col">
                  <span className={styles.srOnly}>Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const meaning = meaningOf(r);
                return (
                  <tr key={r.id}>
                    <td>
                      {r.xMm} mm along, {r.yMm} mm up
                    </td>
                    <td>{r.depthMm === null ? 'Surface' : `${r.depthMm} mm`}</td>
                    <td>
                      {methodProfile(r.method).label.split(' (')[0]}, {scaleProfile(r.scale).unit}
                    </td>
                    <td>
                      <strong>
                        {r.value} {scaleProfile(r.scale).unit}
                      </strong>
                    </td>
                    <td className={styles.wrapCell}>
                      <details>
                        <summary>
                          {meaning.kind === 'comparativeOnly'
                            ? 'Comparative only'
                            : meaning.kind === 'aboveScreening'
                              ? 'At or above the screening level'
                              : 'Below the screening level'}
                        </summary>
                        <p>{meaning.summary}</p>
                        <p>{meaning.notThis}</p>
                        <ul>
                          {meaning.cautions.map((c) => (
                            <li key={c}>{c}</li>
                          ))}
                        </ul>
                        {meaning.screening && <p className={styles.fieldHint}>Source: {meaning.screening.source}.</p>}
                      </details>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn ${styles.small}`}
                        aria-label={`Remove the reading at ${r.xMm} mm along and ${r.yMm} mm up`}
                        onClick={() =>
                          update((i) => ({
                            ...i,
                            meter: { ...i.meter, readings: i.meter.readings.filter((x) => x.id !== r.id) },
                          }))
                        }
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {air && shown.some((r) => r.material === 'timber') && (
        <p className={styles.verdictInfo + ' ' + styles.verdict}>
          Timber in this room air ({fixed(air.dryBulb, 1)} °C, {fixed(air.relativeHumidity, 0)} % RH) would settle at
          about{' '}
          <strong>{fixed(timberEquilibriumMoisture(air.relativeHumidity, air.dryBulb), 1)} % moisture content</strong>,
          in the long run. That is the balance with the air, not what any piece of timber holds now: timber wetter than
          that has had water from somewhere other than the air, or is still drying.
        </p>
      )}

      {usedScales.length > 0 && (
        <details className={styles.group}>
          <summary>What the scales you have used mean</summary>
          {usedScales.map((s) => (
            <div key={s} className={styles.field}>
              <strong>{scaleProfile(s).label}</strong>
              <p className={styles.fieldHint}>{scaleProfile(s).means}</p>
              <p className={styles.fieldHint}>{scaleProfile(s).notThis}</p>
            </div>
          ))}
          <p className={styles.fieldHint}>
            Readings are only compared with others on the same scale and method. This tool applies a screening level to
            only two quantities: timber moisture content (about 20 %) and in-situ relative humidity under a floor finish
            (75 %). It does not apply a manufacturer's dry, damp or wet bands: check the instrument manual.
          </p>
        </details>
      )}

      <fieldset className={styles.group}>
        <legend>What was observed</legend>
        <p className={styles.fieldHint}>
          Each is yes, no or not known. Not known is not treated as no. The evidence view uses them, and says when one
          is missing.{' '}
          <strong>
            {answered} of {OBSERVATIONS.length}
          </strong>{' '}
          answered.
        </p>
        <div className={styles.observations}>
          {OBSERVATIONS.map((o) => {
            const current = m.observations[o.key] === true ? 'yes' : m.observations[o.key] === false ? 'no' : 'unknown';
            const set = (v: boolean | null) =>
              update((i) => ({
                ...i,
                meter: { ...i.meter, observations: { ...i.meter.observations, [o.key as ObservationKey]: v } },
              }));
            return (
              <div key={o.key} className={styles.observation} data-answer={current}>
                <span id={`obs-${o.key}`} className={styles.observationLabel}>
                  {o.label}
                </span>
                <div className={styles.segment} role="group" aria-labelledby={`obs-${o.key}`}>
                  <button type="button" aria-pressed={current === 'yes'} onClick={() => set(true)}>
                    Yes
                  </button>
                  <button type="button" aria-pressed={current === 'no'} onClick={() => set(false)}>
                    No
                  </button>
                  <button type="button" aria-pressed={current === 'unknown'} onClick={() => set(null)}>
                    Not known
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>
      <p className={styles.fieldHint}>Scale options: {SCALES.map((s) => s.label).join('; ')}.</p>
    </section>
  );
}
