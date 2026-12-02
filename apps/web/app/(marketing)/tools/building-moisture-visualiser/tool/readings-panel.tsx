'use client';

import { useState } from 'react';
import {
  HUMIDITY_KINDS,
  MAX_SURFACES,
  SURFACE_KINDS,
  type AirReading,
  type Derived,
  type HumidityKind,
  type Investigation,
  type SurfaceKind,
} from '@fmstead/moisture';
import { NumField } from './fields';
import styles from '../tool.module.css';

function AirFields({
  title,
  air,
  onChange,
  slot,
}: {
  title: string;
  air: AirReading;
  onChange: (air: AirReading) => void;
  slot: Derived['inside'];
}) {
  const kind = HUMIDITY_KINDS.find((k) => k.kind === air.humidityKind)!;
  const kindId = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-humidity-kind`;
  return (
    <fieldset className={styles.group}>
      <legend>{title}</legend>
      <NumField
        label="Air temperature"
        unit="°C"
        value={air.temperature}
        min={-40}
        max={60}
        step={0.1}
        slider
        sliderMin={-10}
        sliderMax={40}
        onChange={(temperature) => onChange({ ...air, temperature })}
      />
      <div className={styles.field}>
        <label htmlFor={`${kindId}`}>Humidity reading</label>
        <select
          id={kindId}
          value={air.humidityKind}
          onChange={(e) => {
            // A reading in one unit means nothing in another, so changing the kind clears the value.
            onChange({ ...air, humidityKind: e.target.value as HumidityKind, humidity: null });
          }}
        >
          {HUMIDITY_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label} ({k.unit})
            </option>
          ))}
        </select>
      </div>
      <NumField
        label={kind.label}
        unit={kind.unit}
        value={air.humidity}
        min={kind.min}
        max={kind.max}
        step={kind.step}
        slider={air.humidityKind === 'relativeHumidity'}
        onChange={(humidity) => onChange({ ...air, humidity })}
      />
      {slot.status === 'invalid' && <p className={styles.fieldError}>{slot.error}</p>}
    </fieldset>
  );
}

export function ReadingsPanel({
  investigation,
  update,
  derived,
  selectedSurface,
  onSelectSurface,
}: {
  investigation: Investigation;
  update: (change: (inv: Investigation) => Investigation) => void;
  derived: Derived;
  selectedSurface: string | null;
  onSelectSurface: (id: string | null) => void;
}) {
  const [adding, setAdding] = useState<SurfaceKind>('floor');
  return (
    <div className={styles.readings}>
      <AirFields
        title="Inside air"
        air={investigation.inside}
        slot={derived.inside}
        onChange={(inside) => update((i) => ({ ...i, inside }))}
      />
      <AirFields
        title="Outside air"
        air={investigation.outside}
        slot={derived.outside}
        onChange={(outside) => update((i) => ({ ...i, outside }))}
      />

      <fieldset className={styles.group}>
        <legend>Surface temperatures</legend>
        <p className={styles.fieldHint}>
          Enter any you have measured. Select a surface here or in the room to see it explained.
        </p>
        {investigation.surfaces.map((s) => (
          <div key={s.id} className={`${styles.surfaceRow} ${selectedSurface === s.id ? styles.surfaceRowActive : ''}`}>
            <NumField
              label={s.label}
              unit="°C"
              value={s.temperature}
              min={-40}
              max={60}
              step={0.1}
              slider
              sliderMin={-10}
              sliderMax={40}
              onChange={(temperature) =>
                update((i) => ({ ...i, surfaces: i.surfaces.map((x) => (x.id === s.id ? { ...x, temperature } : x)) }))
              }
            />
            <button
              type="button"
              className={`btn ${styles.small}`}
              onClick={() => onSelectSurface(s.id)}
              aria-pressed={selectedSurface === s.id}
              aria-label={`Explain ${s.label}`}
            >
              Explain
            </button>
            {!['externalWall', 'externalCorner', 'windowReveal', 'internalWall', 'ceiling'].includes(s.id) && (
              <button
                type="button"
                className={`btn ${styles.small}`}
                onClick={() => update((i) => ({ ...i, surfaces: i.surfaces.filter((x) => x.id !== s.id) }))}
                aria-label={`Remove ${s.label}`}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <div className={styles.addRow}>
          <label htmlFor="add-surface" className={styles.srOnly}>
            Kind of surface to add
          </label>
          <select id="add-surface" value={adding} onChange={(e) => setAdding(e.target.value as SurfaceKind)}>
            {SURFACE_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={investigation.surfaces.length >= MAX_SURFACES}
            onClick={() =>
              update((i) => {
                if (i.surfaces.length >= MAX_SURFACES) return i;
                const label = SURFACE_KINDS.find((k) => k.kind === adding)!.label;
                const count = i.surfaces.filter((x) => x.kind === adding).length;
                return {
                  ...i,
                  surfaces: [
                    ...i.surfaces,
                    {
                      id: `${adding}-${Date.now().toString(36)}`,
                      label: count ? `${label} ${count + 1}` : label,
                      kind: adding,
                      temperature: null,
                      note: '',
                    },
                  ],
                };
              })
            }
          >
            Add surface
          </button>
        </div>
        {investigation.surfaces.length >= MAX_SURFACES && (
          <p className={styles.fieldHint}>That is the most surfaces one investigation holds ({MAX_SURFACES}).</p>
        )}
      </fieldset>

      <details className={styles.group} open={false}>
        <summary>Conditions and details</summary>
        <NumField
          label="Atmospheric pressure"
          unit="hPa"
          value={investigation.pressureHpa}
          min={500}
          max={1100}
          step={1}
          hint={derived.pressure.assumed ? 'Blank: standard pressure, 1,013.25 hPa, is assumed.' : undefined}
          onChange={(pressureHpa) => update((i) => ({ ...i, pressureHpa }))}
        />
        <NumField
          label="Surface humidity screening level"
          unit="%"
          value={investigation.threshold}
          min={1}
          max={100}
          step={1}
          hint="80 % is a common screening level for mould risk. It is not a universal threshold."
          onChange={(threshold) => threshold !== null && update((i) => ({ ...i, threshold }))}
        />
        {(
          [
            ['title', 'Investigation title'],
            ['location', 'Property or location'],
            ['room', 'Room'],
            ['instrument', 'Instrument make and model'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className={styles.field}>
            <label htmlFor={`f-${key}`}>{label}</label>
            <input
              id={`f-${key}`}
              type="text"
              maxLength={200}
              value={investigation[key]}
              onChange={(e) => update((i) => ({ ...i, [key]: e.target.value }))}
            />
          </div>
        ))}
        <div className={styles.field}>
          <label htmlFor="f-date">Date of readings</label>
          <input
            id="f-date"
            type="date"
            value={investigation.date}
            onChange={(e) => update((i) => ({ ...i, date: e.target.value }))}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="f-observations">Observations</label>
          <textarea
            id="f-observations"
            rows={4}
            maxLength={4000}
            value={investigation.observations}
            onChange={(e) => update((i) => ({ ...i, observations: e.target.value }))}
          />
        </div>
      </details>
    </div>
  );
}
