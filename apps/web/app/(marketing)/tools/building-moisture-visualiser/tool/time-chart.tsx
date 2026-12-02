'use client';

import { useId, useMemo } from 'react';
import { clock, fixed, splitAtGaps, type TimeBasis } from '@fmstead/moisture';
import { scrollable } from './fields';
import styles from '../tool.module.css';

export interface ChartLine {
  label: string;
  points: Array<[number, number]>;
  /** One of five line styles. Each also has its own dash, so colour is never the only way to tell them apart. */
  style: 0 | 1 | 2 | 3 | 4;
}

export interface ChartBand {
  start: number;
  end: number;
  kind: 'gap' | 'finding';
}

const W = 900;
const H = 280;
const L = 54;
const R = 14;
const T = 14;
const B = 34;

/** Keeps the highest and lowest reading in each slice, so a spike survives when thousands of readings are drawn in a few hundred pixels. */
export function downsample(points: Array<[number, number]>, buckets: number): Array<[number, number]> {
  if (points.length <= buckets * 2) return points;
  const out: Array<[number, number]> = [];
  const size = points.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const slice = points.slice(Math.floor(b * size), Math.floor((b + 1) * size));
    if (slice.length === 0) continue;
    let lo = slice[0]!;
    let hi = slice[0]!;
    for (const p of slice) {
      if (p[1] < lo[1]) lo = p;
      if (p[1] > hi[1]) hi = p;
    }
    out.push(...(lo[0] <= hi[0] ? [lo, hi] : [hi, lo]));
  }
  return out;
}

const DASH = ['', '8 5', '2 4', '10 4 2 4', '1 3'];

export function TimeChart({
  title,
  unit,
  lines,
  bands,
  start,
  end,
  cursor,
  onCursor,
  levels = [],
  yFloor,
  basis = 'asWritten',
}: {
  title: string;
  unit: string;
  lines: ChartLine[];
  bands: ChartBand[];
  start: number;
  end: number;
  cursor: number;
  onCursor: (t: number) => void;
  /** Horizontal reference lines, such as a screening level the user chose. */
  levels?: Array<{ value: number; label: string }>;
  yFloor?: number;
  /** What the times mean, so the axis shows them the way the file kept them. */
  basis?: TimeBasis;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  // Each line is drawn in runs that stop at a gap, so it never crosses missing readings.
  const drawn = useMemo(
    () => lines.map((l) => ({ ...l, runs: splitAtGaps(l.points).map((run) => downsample(run, 450)) })),
    [lines],
  );
  const values = lines.flatMap((l) => l.points.map((p) => p[1])).concat(levels.map((l) => l.value));
  if (values.length === 0) return null;
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (yFloor !== undefined) lo = Math.min(lo, yFloor);
  const pad = (hi - lo || 1) * 0.08;
  lo -= pad;
  hi += pad;
  const x = (t: number) => L + ((t - start) / Math.max(1, end - start)) * (W - L - R);
  const y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - B - T);
  // A record of a day or two needs the time on its axis; a longer one needs only the date.
  const tickLabel = (t: number) => {
    const c = clock(t, basis);
    return end - start <= 2 * 86400000 ? `${c.slice(0, 5)} ${c.slice(11)}` : c.slice(0, 10);
  };
  const ticks = Array.from({ length: 5 }, (_, i) => start + ((end - start) * i) / 4);
  const yTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const label = `${title}: ${lines.map((l) => `${l.label} from ${fixed(Math.min(...l.points.map((p) => p[1])), 1)} to ${fixed(Math.max(...l.points.map((p) => p[1])), 1)} ${unit}`).join('; ')}`;

  return (
    <figure className={styles.timeChart}>
      <figcaption>{title}</figcaption>
      <div className={styles.timeChartFrame} {...scrollable(`${title}, scrolls sideways on a narrow screen`)}>
        <svg
          data-image={title}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={label}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const t = start + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (end - start);
            onCursor(Math.min(end, Math.max(start, t)));
          }}
        >
          <defs>
            <pattern id={`${uid}gap`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="var(--graphite-0)" strokeWidth="1" opacity="0.35" />
            </pattern>
          </defs>
          <rect width={W} height={H} className={styles.chartBg} />
          {bands.map((b, i) => (
            <rect
              key={i}
              x={x(b.start)}
              y={T}
              width={Math.max(1.5, x(b.end) - x(b.start))}
              height={H - B - T}
              fill={b.kind === 'gap' ? `url(#${uid}gap)` : 'var(--amber-500)'}
              opacity={b.kind === 'gap' ? 1 : 0.22}
            />
          ))}
          {yTicks.map((v, i) => (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={styles.gridLine} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" className={styles.tick}>
                {fixed(v, Math.abs(hi - lo) < 5 ? 1 : 0)}
              </text>
            </g>
          ))}
          {ticks.map((t, i) => (
            <text
              key={i}
              x={x(t)}
              y={H - 12}
              textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}
              className={styles.tick}
            >
              {tickLabel(t)}
            </text>
          ))}
          <text x="12" y={H / 2} textAnchor="middle" transform={`rotate(-90 12 ${H / 2})`} className={styles.tick}>
            {unit}
          </text>
          {levels.map((l) => (
            <g key={l.label}>
              <line x1={L} x2={W - R} y1={y(l.value)} y2={y(l.value)} className={styles.levelLine} />
              <text x={W - R - 4} y={y(l.value) - 5} textAnchor="end" className={styles.tick}>
                {l.label}
              </text>
            </g>
          ))}
          {drawn.map((l, i) =>
            l.runs.map((run, k) =>
              // A single reading between two gaps has no line to draw, so it is a dot.
              run.length === 1 ? (
                <circle key={`${i}-${k}`} cx={x(run[0]![0])} cy={y(run[0]![1])} r="2" className={styles.seriesDot} />
              ) : (
                <polyline
                  key={`${i}-${k}`}
                  points={run.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')}
                  className={`${styles.seriesLine} ${styles[`line${l.style}`]}`}
                  strokeDasharray={DASH[l.style]}
                />
              ),
            ),
          )}
          <line x1={x(cursor)} x2={x(cursor)} y1={T} y2={H - B} className={styles.cursorLine} />
        </svg>
      </div>
      <p className={styles.scrollHint}>Drag sideways to see all of it.</p>
      <ul className={styles.legend}>
        {lines.map((l) => (
          <li key={l.label}>
            <svg width="30" height="10" aria-hidden="true">
              <line
                x1="0"
                x2="30"
                y1="5"
                y2="5"
                className={`${styles.seriesLine} ${styles[`line${l.style}`]}`}
                strokeDasharray={DASH[l.style]}
              />
            </svg>{' '}
            {l.label}
          </li>
        ))}
        {bands.some((b) => b.kind === 'gap') && (
          <li>
            <span className={styles.gapSwatch} aria-hidden="true" /> Gap in the record
          </li>
        )}
        {bands.some((b) => b.kind === 'finding') && (
          <li>
            <span className={styles.findingSwatch} aria-hidden="true" /> Condensation conditions or above the level
          </li>
        )}
      </ul>
    </figure>
  );
}
