'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import styles from '../tool.module.css';

/**
 * A number field where blank means "no reading". Blank is reported as null and never as zero. Out-of-range values are
 * passed on as typed so the calculation can explain why it refuses them.
 */
export function NumField({
  label,
  unit,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  hint,
  slider = false,
  sliderMin,
  sliderMax,
}: {
  label: ReactNode;
  unit: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  slider?: boolean;
  sliderMin?: number;
  sliderMax?: number;
}) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    const parsed = text.trim() === '' ? null : Number(text);
    if (parsed !== value) setText(value === null ? '' : String(value));
    // Only follow outside changes; typing is handled by onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const outOfRange = value !== null && ((min !== undefined && value < min) || (max !== undefined && value > max));
  const lo = sliderMin ?? min ?? 0;
  const hi = sliderMax ?? max ?? 100;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.fieldRow}>
        <input
          id={id}
          type="number"
          step={step}
          value={text}
          placeholder="No reading"
          aria-invalid={outOfRange || undefined}
          aria-describedby={hint || outOfRange ? `${id}-note` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            const n = e.target.value.trim() === '' ? null : Number(e.target.value);
            onChange(n !== null && Number.isFinite(n) ? n : null);
          }}
        />
        <span className={styles.unit}>{unit}</span>
      </div>
      {slider && value !== null && !outOfRange && (
        <input
          className={styles.range}
          type="range"
          min={lo}
          max={hi}
          step={step}
          value={Math.min(hi, Math.max(lo, value))}
          aria-label={`${typeof label === 'string' ? label : 'Value'}, slider`}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
      {(hint || outOfRange) && (
        <p id={`${id}-note`} className={outOfRange ? styles.fieldError : styles.fieldHint}>
          {outOfRange ? `Outside the range this tool accepts (${min} to ${max} ${unit}).` : hint}
        </p>
      )}
    </div>
  );
}

/** A slider with a visible value, for scenarios and the labs where there is always a value. */
export function SliderField({
  label,
  unit,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  format,
}: {
  label: string;
  unit: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <div className={styles.sliderHead}>
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>
          {format ? format(value) : value.toFixed(step < 1 ? 1 : 0)} {unit}
        </output>
      </div>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${format ? format(value) : value.toFixed(step < 1 ? 1 : 0)} ${unit}`}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** A label that says whether something is a calculation or an illustration. They are never mixed up. */
export function Badge({ kind }: { kind: 'calculated' | 'illustrative' | 'measured' | 'scenario' }) {
  const text = {
    calculated: 'Calculated',
    illustrative: 'Illustrative',
    measured: 'Measured',
    scenario: 'Scenario, not a prediction',
  }[kind];
  return <span className={`${styles.badge} ${styles[`badge_${kind}`]}`}>{text}</span>;
}

/** Props for a diagram that scrolls sideways on a narrow screen: it can be reached and moved by keyboard, and is named. */
export function scrollable(label: string) {
  return { role: 'region' as const, 'aria-label': label, tabIndex: 0 };
}
