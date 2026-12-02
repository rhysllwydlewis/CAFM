'use client';

import { useMemo, useState } from 'react';
import { atTemperature, fixed, type AirProperties, type Derived } from '@fmstead/moisture';
import { useReducedMotion, useTween } from './anim';
import { Badge, SliderField } from './fields';
import styles from '../tool.module.css';

const TOP = 24;
const HEIGHT = 190;

/** A jar of air: the outline is the most water it could hold at this temperature, the fill is the water it holds. */
function Jar({ title, air, scaleMax, note }: { title: string; air: AirProperties; scaleMax: number; note?: string }) {
  const reduced = useReducedMotion();
  const fill = useTween(air.absoluteHumidity);
  const capacity = useTween(air.saturationAbsoluteHumidity);
  const y = (g: number) => TOP + HEIGHT - (Math.min(g, scaleMax) / scaleMax) * HEIGHT;
  // One dot is about a quarter of a gram per cubic metre. Dots are laid out in a fixed grid, so the same air always looks the same.
  const dots = Math.round(fill * 4);
  const cols = 9;
  return (
    <div className={styles.jar}>
      <h3>{title}</h3>
      <svg
        data-image={title}
        viewBox="0 0 150 250"
        role="img"
        aria-label={`${title}: ${fixed(air.absoluteHumidity, 1)} grams of water per cubic metre, out of ${fixed(air.saturationAbsoluteHumidity, 1)} possible at ${fixed(air.dryBulb, 1)} degrees, which is ${fixed(air.relativeHumidity, 0)} percent relative humidity`}
      >
        <rect x="20" y={TOP} width="110" height={HEIGHT} rx="6" className={styles.jarGlass} />
        <rect x="20" y={y(fill)} width="110" height={TOP + HEIGHT - y(fill)} className={styles.jarFill} />
        {Array.from({ length: dots }, (_, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const cy = TOP + HEIGHT - 8 - row * 8;
          if (cy < y(fill) + 3) return null;
          return (
            <circle
              key={i}
              cx={30 + col * 11 + (row % 2) * 5}
              cy={cy}
              r="2.4"
              className={styles.jarDot}
              data-reduced={reduced}
              style={{ animationDelay: `${(i % 9) * 0.25}s` }}
            />
          );
        })}
        <line x1="14" x2="136" y1={y(capacity)} y2={y(capacity)} className={styles.capacityLine} />
        <text x="136" y={y(capacity) - 5} textAnchor="end" className={styles.jarText}>
          Most it could hold
        </text>
        <text x="75" y="238" textAnchor="middle" className={styles.jarValue}>
          {fixed(air.relativeHumidity, 0)} % RH
        </text>
      </svg>
      {note && <p className={styles.fieldHint}>{note}</p>}
    </div>
  );
}

export function HumidityExplainer({ derived }: { derived: Derived }) {
  const inside = derived.inside.status === 'ok' ? derived.inside.value : null;
  const outside = derived.outside.status === 'ok' ? derived.outside.value : null;
  const source = outside ?? inside;
  const defaultTarget = inside ? Math.round(inside.dryBulb * 2) / 2 : 20;
  const [target, setTarget] = useState<number | null>(null);
  const warmTo = target ?? defaultTarget;

  const warmed = useMemo(() => {
    if (!source) return null;
    const r = atTemperature(source, warmTo);
    return r.ok ? r.value : null;
  }, [source, warmTo]);

  if (!inside && !outside) {
    return (
      <section className={styles.lab} aria-labelledby="hum-title">
        <h2 id="hum-title">Relative humidity, the water in the air and saturation</h2>
        <p>Enter the temperature and humidity of the inside air, the outside air, or both, to compare them here.</p>
      </section>
    );
  }
  const jars: Array<{ id: string; title: string; air: AirProperties; note?: string }> = [];
  if (outside) jars.push({ id: 'outside', title: 'Outside air, as measured', air: outside });
  if (inside) jars.push({ id: 'inside', title: 'Inside air, as measured', air: inside });
  if (warmed && source) {
    jars.push({
      id: 'warmed',
      title: outside ? `Outside air warmed to ${fixed(warmTo, 1)} °C` : `Inside air at ${fixed(warmTo, 1)} °C`,
      air: warmed,
      note: 'Heated or cooled with no water added or taken away.',
    });
  }
  const scaleMax = Math.max(24, Math.ceil(Math.max(...jars.map((j) => j.air.saturationAbsoluteHumidity)) / 4) * 4);
  const rows: Array<[string, (a: AirProperties) => string]> = [
    ['Air temperature', (a) => `${fixed(a.dryBulb, 1)} °C`],
    ['Relative humidity', (a) => `${fixed(a.relativeHumidity, 0)} %`],
    ['Water in the air (absolute humidity)', (a) => `${fixed(a.absoluteHumidity, 1)} g/m³`],
    ['Most it could hold at this temperature', (a) => `${fixed(a.saturationAbsoluteHumidity, 1)} g/m³`],
    ['Humidity ratio', (a) => `${fixed(a.humidityRatio * 1000, 1)} g/kg`],
    ['Vapour pressure', (a) => `${fixed(a.vapourPressure, 0)} Pa`],
    ['Dew point', (a) => `${fixed(a.dewPoint, 1)} °C`],
  ];
  const effect = derived.ventilation.status === 'ok' ? derived.ventilation.value : null;

  return (
    <section className={styles.lab} aria-labelledby="hum-title">
      <div className={styles.labHead}>
        <h2 id="hum-title">Relative humidity is not the amount of water</h2>
        <p>
          Relative humidity says how full the air is for its temperature. The water it actually holds is shown by the
          fill in each jar, on the same scale. Warm air is a bigger jar.
        </p>
      </div>

      <div className={styles.jars}>
        {jars.map((j) => (
          <Jar key={j.id} title={j.title} air={j.air} scaleMax={scaleMax} note={j.note} />
        ))}
      </div>

      {source && (
        <div className={styles.labControls}>
          <SliderField
            label={outside ? 'Warm the outside air to' : 'Change the inside air temperature to'}
            unit="°C"
            value={warmTo}
            min={-20}
            max={45}
            step={0.5}
            onChange={setTarget}
          />
          {warmed && warmed.humidityRatio < source.humidityRatio - 1e-7 ? (
            <p aria-live="polite">
              Cooled to {fixed(warmTo, 1)} °C, below its dew point of {fixed(source.dewPoint, 1)} °C, the air cannot
              keep all its water. It is saturated (<strong>100 %</strong>) and the surplus has left as condensation, so
              the humidity ratio falls from <strong>{fixed(source.humidityRatio * 1000, 1)} g/kg</strong> to{' '}
              <strong>{fixed(warmed.humidityRatio * 1000, 1)} g/kg</strong>. The amount that would condense is not shown
              here.
            </p>
          ) : (
            warmed && (
              <p aria-live="polite">
                With no water added, the humidity ratio stays at{' '}
                <strong>{fixed(source.humidityRatio * 1000, 1)} g/kg</strong>, but the relative humidity changes from{' '}
                <strong>{fixed(source.relativeHumidity, 0)} %</strong> to{' '}
                <strong>{fixed(warmed.relativeHumidity, 0)} %</strong>. The jar gets bigger or smaller; the water in it
                does not change.
              </p>
            )
          )}
        </div>
      )}

      <div
        className={styles.tableWrap}
        role="region"
        aria-label="Table, scrolls sideways on narrow screens"
        tabIndex={0}
      >
        <table className={styles.table}>
          <caption>The same air described several ways. Each is calculated from your readings.</caption>
          <thead>
            <tr>
              <th scope="col">Quantity</th>
              {jars.map((j) => (
                <th key={j.id} scope="col">
                  {j.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, fn]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {jars.map((j) => (
                  <td key={j.id}>{fn(j.air)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {inside && outside && effect && (
        <div
          className={`${styles.verdict} ${effect === 'dries' ? styles.verdictOk : effect === 'adds' ? styles.verdictWarn : styles.verdictInfo}`}
        >
          {effect === 'dries' &&
            `Ventilating with this outside air would take water out of the room. It holds ${fixed(outside.humidityRatio * 1000, 1)} g/kg against ${fixed(inside.humidityRatio * 1000, 1)} g/kg inside, even though its relative humidity (${fixed(outside.relativeHumidity, 0)} %) is ${outside.relativeHumidity > inside.relativeHumidity ? 'higher' : 'lower'} than the room’s (${fixed(inside.relativeHumidity, 0)} %). The room would also cool, which raises the relative humidity of what stays.`}
          {effect === 'adds' &&
            `This outside air holds more water than the room (${fixed(outside.humidityRatio * 1000, 1)} g/kg against ${fixed(inside.humidityRatio * 1000, 1)} g/kg), so ventilating with it would bring moisture in, not take it out. It has little drying potential at the time of the readings.`}
          {effect === 'negligible' &&
            `The outside and inside air hold about the same water (${fixed(outside.humidityRatio * 1000, 1)} g/kg and ${fixed(inside.humidityRatio * 1000, 1)} g/kg), so swapping them would change the moisture in the room very little at the time of the readings.`}
        </div>
      )}
      <p className={styles.fieldHint}>
        <Badge kind="calculated" /> Fill, outline, percentages and the table. <Badge kind="illustrative" /> The dots
        only give an impression of the amount (one dot is about a quarter of a gram per cubic metre) and drift for
        effect. A single reading is a snapshot: outside conditions change through the day.
      </p>
    </section>
  );
}
