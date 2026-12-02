'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANNEL_ROLES,
  MAX_CSV_ROWS,
  MAX_POINTS_PER_CHANNEL,
  MAX_SURFACES,
  SURFACE_KINDS,
  analyseSurface,
  analyseTimeline,
  buildChannels,
  clock,
  defaultTimelineOptions,
  describeTimeline,
  detectDateOrder,
  duration,
  findHeaderRow,
  fixed,
  guessColumn,
  guessSurfaceKind,
  parseCsv,
  parseTimestamp,
  readingsFromSample,
  sampleIndexAt,
  type ColumnMapping,
  type DateOrder,
  type Derived,
  type Investigation,
  type SurfaceKind,
  type TimeBasis,
  TIME_BASES,
  forDisplay,
} from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Badge, NumField } from './fields';
import { RoomScene, type SceneSurface } from './room-scene';
import { TimeChart, type ChartBand, type ChartLine } from './time-chart';
import styles from '../tool.module.css';

interface Pending {
  name: string;
  rows: string[][];
  headerRow: number;
  mapping: ColumnMapping[];
  order: DateOrder;
  certain: boolean;
  basis: TimeBasis;
}

const SPEEDS = [
  { label: 'Slow, 40 seconds for the whole record', seconds: 40 },
  { label: 'Steady, 20 seconds', seconds: 20 },
  { label: 'Fast, 8 seconds', seconds: 8 },
];

export function LoggerPanel({
  investigation,
  update,
  derived,
  roomRh,
  setRoomRh,
  hypo,
  setHypo,
}: {
  investigation: Investigation;
  update: (change: (inv: Investigation) => Investigation) => void;
  derived: Derived;
  /** The levels the user chose. They live in the tool so the reports use the same ones as the screen. */
  roomRh: number | null;
  setRoomRh: (v: number | null) => void;
  hypo: number | null;
  setHypo: (v: number | null) => void;
}) {
  const reduced = useReducedMotion();
  const logger = investigation.logger;
  // Times are shown the way the file kept them: as written, UTC, or UK clock time with the clock changes applied.
  const basis = logger.timeBasis ?? 'asWritten';
  const when = (ms: number) => clock(ms, basis);
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const position = useRef(0);

  const opts = useMemo(
    () => ({
      ...defaultTimelineOptions(),
      pressurePa: derived.pressure.pascals,
      surfaceThreshold: investigation.threshold,
      roomRhThreshold: roomRh ?? 70,
      hypotheticalSurfaceC: hypo,
    }),
    [derived.pressure.pascals, investigation.threshold, roomRh, hypo],
  );
  const tl = useMemo(() => analyseTimeline(logger, opts), [logger, opts]);
  const count = tl?.samples.length ?? 0;
  const at = Math.min(index, Math.max(0, count - 1));
  const sample = tl?.samples[at] ?? null;

  // Playback: the cursor moves through the record in a fixed number of seconds, whatever its length. It stops at the end.
  useEffect(() => {
    if (!playing || !tl || reduced) return;
    position.current = at;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      position.current += (dt / SPEEDS[speed]!.seconds) * (count - 1);
      if (position.current >= count - 1) {
        setIndex(count - 1);
        setPlaying(false);
        return;
      }
      setIndex(Math.floor(position.current));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, count, reduced, tl]); // eslint-disable-line react-hooks/exhaustive-deps

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    if (file.size > 20_000_000)
      return setMessage('That file is too large. Choose one under 20 MB, or cut it down to the period you want.');
    let text: string;
    try {
      text = await file.text();
    } catch {
      return setMessage('That file could not be read. Try saving it again from the logger software.');
    }
    const { rows, truncated } = parseCsv(text);
    if (truncated)
      return setMessage(
        `That file has more than ${MAX_CSV_ROWS.toLocaleString('en-GB')} rows, and only the start of it could be read. Nothing was imported. Cut it down to the period you want and choose it again.`,
      );
    if (rows.length < 2) return setMessage('That file has no rows of readings.');
    const first = rows.findIndex((r) =>
      r.some((c) => parseTimestamp(c, 'dmy') !== null || parseTimestamp(c, 'mdy') !== null),
    );
    const headerRow = first <= 0 ? (first === 0 ? -1 : 0) : first - 1;
    const headers = headerRow >= 0 ? rows[headerRow]! : rows[0]!.map((_, i) => `Column ${i + 1}`);
    const sampleRow = rows[headerRow + 1] ?? [];
    const mapping: ColumnMapping[] = headers.map((h, column) => {
      const g = guessColumn(h);
      return {
        column,
        role: g.role,
        label: h.trim() || `Column ${column + 1}`,
        fahrenheit: g.fahrenheit,
        ...(g.role === 'surfaceTemperature' ? { surfaceKind: guessSurfaceKind(h) } : {}),
      };
    });
    // If no header looked like a time, the first column of data that reads as one is taken to be it.
    if (!mapping.some((m) => m.role === 'timestamp')) {
      const col = sampleRow.findIndex((c) => parseTimestamp(c, 'dmy') !== null);
      if (col >= 0) mapping[col] = { ...mapping[col]!, role: 'timestamp' };
    }
    const timeCol = mapping.find((m) => m.role === 'timestamp')?.column;
    const { order, certain } = detectDateOrder(
      timeCol === undefined ? [] : rows.slice(headerRow + 1).map((r) => r[timeCol] ?? ''),
    );
    setPending({
      name: file.name.slice(0, 120),
      rows,
      headerRow: findHeaderRow(rows, order) === -1 ? -1 : headerRow,
      mapping,
      order,
      certain,
      basis: 'asWritten',
    });
  };

  const built = useMemo(
    () =>
      pending ? buildChannels(pending.rows, pending.headerRow, pending.mapping, pending.order, pending.basis) : null,
    [pending],
  );

  const surfaceKindOf = (label: string, kind?: SurfaceKind) => kind ?? guessSurfaceKind(label);
  const sceneSurfaces: SceneSurface[] = useMemo(() => {
    if (!sample || !tl) return [];
    return logger.channels
      .filter((c) => c.role === 'surfaceTemperature')
      .map((c, k) => {
        const s = sample.surfaces[k]!;
        const a =
          s.temperature !== null && sample.inside
            ? analyseSurface(sample.inside, s.temperature, investigation.threshold)
            : null;
        return {
          id: c.id,
          label: c.label,
          kind: surfaceKindOf(c.label, c.surfaceKind),
          temperature: s.temperature,
          analysis: a && a.ok ? a.value : null,
        };
      });
  }, [sample, tl, logger.channels, investigation.threshold]);

  const loadSample = () => {
    if (!sample) return;
    const r = readingsFromSample(sample);
    update((inv) => {
      const air = (current: Investigation['inside'], v: { temperature: number | null; humidity: number | null }) => ({
        temperature: v.temperature ?? current.temperature,
        humidityKind: v.humidity !== null ? ('relativeHumidity' as const) : current.humidityKind,
        humidity: v.humidity !== null ? Math.round(v.humidity * 10) / 10 : current.humidity,
      });
      let surfaces = inv.surfaces.map((s) => ({ ...s }));
      logger.channels
        .filter((c) => c.role === 'surfaceTemperature')
        .forEach((c, k) => {
          const temp = r.surfaces[k]?.temperature ?? null;
          if (temp === null) return;
          const kind = surfaceKindOf(c.label, c.surfaceKind);
          const target =
            kind === 'custom' ? surfaces.find((s) => s.label === c.label) : surfaces.find((s) => s.kind === kind);
          if (target) target.temperature = Math.round(temp * 10) / 10;
          else if (surfaces.length < MAX_SURFACES)
            surfaces = [
              ...surfaces,
              {
                id: `${c.id}-${Date.now().toString(36)}`,
                label: c.label,
                kind,
                temperature: Math.round(temp * 10) / 10,
                note: 'From logger data',
              },
            ];
        });
      return {
        ...inv,
        inside: air(inv.inside, r.inside),
        outside: air(inv.outside, r.outside),
        surfaces,
        date: new Date(forDisplay(sample.t, basis)).toISOString().slice(0, 10),
      };
    });
    setConfirmLoad(false);
    setMessage(
      `Loaded the readings at ${when(sample.t)} into your investigation. The Room, Condensation, Humidity, What if and Chart views now show that moment.`,
    );
  };

  // Chart data
  const lines = useMemo(() => {
    if (!tl) return null;
    const ch = (role: string) => logger.channels.find((c) => c.role === role);
    const temps: ChartLine[] = [];
    const insideT = ch('insideTemperature');
    const outsideT = ch('outsideTemperature');
    if (insideT) temps.push({ label: insideT.label, points: insideT.points, style: 0 });
    if (outsideT) temps.push({ label: outsideT.label, points: outsideT.points, style: 1 });
    logger.channels
      .filter((c) => c.role === 'surfaceTemperature')
      .forEach((c, k) => temps.push({ label: c.label, points: c.points, style: [2, 3, 4][k % 3] as 2 | 3 | 4 }));
    const dew = tl.samples.filter((s) => s.inside).map((s) => [s.t, s.inside!.dewPoint] as [number, number]);
    if (dew.length) temps.push({ label: 'Dew point of the room air (calculated)', points: dew, style: 4 });
    const rh: ChartLine[] = [];
    const insideH = ch('insideHumidity');
    const outsideH = ch('outsideHumidity');
    if (insideH) rh.push({ label: insideH.label, points: insideH.points, style: 0 });
    if (outsideH) rh.push({ label: outsideH.label, points: outsideH.points, style: 1 });
    const moisture: ChartLine[] = [];
    const ins = tl.samples.filter((s) => s.inside).map((s) => [s.t, s.inside!.absoluteHumidity] as [number, number]);
    const out = tl.samples.filter((s) => s.outside).map((s) => [s.t, s.outside!.absoluteHumidity] as [number, number]);
    const exc = tl.samples.filter((s) => s.excess !== null).map((s) => [s.t, s.excess!] as [number, number]);
    if (ins.length) moisture.push({ label: 'Inside, water in the air (calculated)', points: ins, style: 0 });
    if (out.length) moisture.push({ label: 'Outside, water in the air (calculated)', points: out, style: 1 });
    if (exc.length)
      moisture.push({ label: 'Moisture excess, inside minus outside (calculated)', points: exc, style: 2 });
    const surfaceRh: ChartLine[] = logger.channels
      .filter((c) => c.role === 'surfaceTemperature')
      .map((c, k) => ({
        label: `${c.label}: surface humidity (calculated)`,
        points: tl.samples
          .filter((s) => s.surfaces[k]?.relativeHumidity != null)
          .map((s) => [s.t, s.surfaces[k]!.relativeHumidity!] as [number, number]),
        style: [0, 1, 2, 3, 4][k % 5] as 0 | 1 | 2 | 3 | 4,
      }))
      .filter((l) => l.points.length > 0);
    return { temps, rh, moisture, surfaceRh };
  }, [tl, logger.channels]);

  const gapBands: ChartBand[] = tl ? tl.gaps.map((g) => ({ start: g.start, end: g.end, kind: 'gap' as const })) : [];
  const findBands = (periods: Array<{ start: number; end: number }>): ChartBand[] =>
    periods.map((p) => ({ start: p.start, end: p.end, kind: 'finding' as const }));
  const tempFindings = tl
    ? findBands([...tl.surfaces.flatMap((s) => s.belowDewPoint), ...(tl.hypothetical?.periods ?? [])])
    : [];

  if (!tl && !pending) {
    return (
      <section className={styles.lab} aria-labelledby="log-title">
        <div className={styles.labHead}>
          <h2 id="log-title">Logger data</h2>
          <p>
            Import a file from a temperature and humidity logger and watch the readings play through the room.
            Everything is read in your browser; the file is not uploaded.
          </p>
        </div>
        <div className={styles.importBox}>
          <p>
            A CSV file with a column of times and a column for each reading. You say what each column is, so any logger
            works. A record can be up to {MAX_POINTS_PER_CHANNEL.toLocaleString('en-GB')} readings a channel.
          </p>
          <label className={`btn primary ${styles.fileButton}`}>
            Choose a logger file
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              hidden
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {message && (
          <p className={styles.fieldError} role="alert">
            {message}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className={styles.lab} aria-labelledby="log-title">
      <div className={styles.labHead}>
        <h2 id="log-title">Logger data</h2>
        <p>
          <Badge kind="measured" /> The readings in the file. <Badge kind="calculated" /> Dew point, water in the air,
          moisture excess, surface humidity and the periods found. Times are shown the way the file kept them.
        </p>
      </div>

      {message && (
        <p className={styles.verdict + ' ' + styles.verdictInfo} role="status">
          {message}
        </p>
      )}

      {pending && built && (
        <div className={styles.importBox}>
          <h3>Say what each column in “{pending.name}” is</h3>
          <div
            className={styles.tableWrap}
            role="region"
            aria-label="Columns, scrolls sideways on narrow screens"
            tabIndex={0}
          >
            <table className={`${styles.table} ${styles.mappingTable}`}>
              <thead>
                <tr>
                  <th scope="col">Column</th>
                  <th scope="col">First readings</th>
                  <th scope="col">It is</th>
                  <th scope="col">Name</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {pending.mapping.map((m, i) => (
                  <tr key={i}>
                    <th scope="row">
                      {pending.headerRow >= 0 ? pending.rows[pending.headerRow]![m.column] : `Column ${m.column + 1}`}
                    </th>
                    <td>
                      {pending.rows
                        .slice(pending.headerRow + 1, pending.headerRow + 4)
                        .map((r) => r[m.column] ?? '')
                        .join(' · ')}
                    </td>
                    <td>
                      <select
                        aria-label={`What column ${m.column + 1} is`}
                        value={m.role}
                        onChange={(e) =>
                          setPending({
                            ...pending,
                            mapping: pending.mapping.map((x, k) =>
                              k === i
                                ? {
                                    ...x,
                                    role: e.target.value as ColumnMapping['role'],
                                    ...(e.target.value === 'surfaceTemperature'
                                      ? { surfaceKind: guessSurfaceKind(x.label) }
                                      : {}),
                                  }
                                : x,
                            ),
                          })
                        }
                      >
                        <option value="ignore">Not used</option>
                        <option value="timestamp">The time</option>
                        {CHANNEL_ROLES.map((r) => (
                          <option key={r.role} value={r.role}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {m.role !== 'timestamp' && m.role !== 'ignore' && (
                        <input
                          type="text"
                          aria-label={`Name for column ${m.column + 1}`}
                          maxLength={80}
                          value={m.label}
                          onChange={(e) =>
                            setPending({
                              ...pending,
                              mapping: pending.mapping.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)),
                            })
                          }
                        />
                      )}
                    </td>
                    <td>
                      {m.role === 'surfaceTemperature' && (
                        <select
                          aria-label={`Which surface column ${m.column + 1} is`}
                          value={m.surfaceKind ?? 'custom'}
                          onChange={(e) =>
                            setPending({
                              ...pending,
                              mapping: pending.mapping.map((x, k) =>
                                k === i ? { ...x, surfaceKind: e.target.value as SurfaceKind } : x,
                              ),
                            })
                          }
                        >
                          {SURFACE_KINDS.map((k) => (
                            <option key={k.kind} value={k.kind}>
                              {k.kind === 'custom' ? 'Other (listed, not drawn)' : k.label}
                            </option>
                          ))}
                        </select>
                      )}
                      {(m.role === 'insideTemperature' ||
                        m.role === 'outsideTemperature' ||
                        m.role === 'surfaceTemperature') && (
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={m.fahrenheit}
                            onChange={(e) =>
                              setPending({
                                ...pending,
                                mapping: pending.mapping.map((x, k) =>
                                  k === i ? { ...x, fahrenheit: e.target.checked } : x,
                                ),
                              })
                            }
                          />{' '}
                          In °F
                        </label>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.field}>
            <label htmlFor="date-order">Dates in the file</label>
            <select
              id="date-order"
              value={pending.order}
              onChange={(e) => setPending({ ...pending, order: e.target.value as DateOrder })}
            >
              <option value="dmy">Day first: 03/11/2026 is 3 November</option>
              <option value="mdy">Month first: 03/11/2026 is 11 March</option>
            </select>
            {!pending.certain && (
              <p className={styles.fieldHint}>
                Every date in this file could be read either way. Day first is assumed. Check the first and last times
                below.
              </p>
            )}
          </div>
          <div className={styles.field}>
            <label htmlFor="time-basis">The times in the file are</label>
            <select
              id="time-basis"
              value={pending.basis}
              onChange={(e) => setPending({ ...pending, basis: e.target.value as TimeBasis })}
            >
              {TIME_BASES.map((b) => (
                <option key={b.basis} value={b.basis}>
                  {b.label}
                </option>
              ))}
            </select>
            <p className={styles.fieldHint}>{TIME_BASES.find((b) => b.basis === pending.basis)!.note}</p>
          </div>
          {built.channels.length > 0 && (
            <p className={styles.verdict + ' ' + styles.verdictInfo}>
              {built.channels.length} channel{built.channels.length === 1 ? '' : 's'} from{' '}
              {built.rowsRead.toLocaleString('en-GB')} rows. First reading{' '}
              {clock(Math.min(...built.channels.map((c) => c.points[0]![0])), pending.basis)}, last{' '}
              {clock(Math.max(...built.channels.map((c) => c.points[c.points.length - 1]![0])), pending.basis)}.
            </p>
          )}
          {built.problems.length > 0 && (
            <ul className={styles.problems}>
              {built.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className={styles.buttonRow}>
            <button
              type="button"
              className="btn primary"
              disabled={built.channels.length === 0}
              onClick={() => {
                update((inv) => ({
                  ...inv,
                  logger: { source: pending.name, channels: built.channels, timeBasis: pending.basis },
                }));
                setPending(null);
                setIndex(0);
                setPlaying(false);
                setMessage(
                  `Imported ${built.channels.length} channel${built.channels.length === 1 ? '' : 's'} from ${pending.name}.`,
                );
              }}
            >
              Import these readings
            </button>
            <button type="button" className="btn" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {tl && lines && sample && (
        <>
          <p className={styles.fieldHint}>
            {logger.source ? `From ${logger.source}. ` : ''}
            {logger.channels.map((c) => `${c.label} (${c.points.length.toLocaleString('en-GB')})`).join(', ')}.
          </p>
          <div className={styles.buttonRow}>
            <label className={`btn ${styles.fileButton}`}>
              Replace with another file
              <input
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                hidden
                onChange={(e) => {
                  void onFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    update((inv) => ({ ...inv, logger: { source: '', channels: [] } }));
                    setConfirmClear(false);
                    setPlaying(false);
                  }}
                >
                  Yes, remove the logger data
                </button>
                <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setConfirmClear(true)}>
                Remove the logger data
              </button>
            )}
          </div>

          <h3>What the record shows</h3>
          <ul className={styles.findings}>
            {describeTimeline(tl, opts).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <div className={styles.twoUp}>
            <NumField
              label="Count time at or above this room humidity"
              unit="%"
              value={roomRh}
              min={1}
              max={100}
              step={1}
              hint="A level you choose. It is not a threshold from a standard."
              onChange={setRoomRh}
            />
            <NumField
              label="Try a surface temperature (hypothetical)"
              unit="°C"
              value={hypo}
              min={-40}
              max={60}
              step={0.5}
              hint="Blank is off. This asks a question of the record: it is not a recorded surface."
              onChange={setHypo}
            />
          </div>

          <h3>Play the record through the room</h3>
          <div className={styles.player}>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                if (at >= count - 1) {
                  position.current = 0;
                  setIndex(0);
                }
                setPlaying(!playing);
              }}
              disabled={reduced}
              aria-pressed={playing}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <label className={styles.srOnly} htmlFor="log-scrub">
              Time in the record
            </label>
            <input
              id="log-scrub"
              type="range"
              min={0}
              max={Math.max(0, count - 1)}
              value={at}
              onChange={(e) => {
                setPlaying(false);
                setIndex(Number(e.target.value));
              }}
              aria-valuetext={when(sample.t)}
            />
            <output className={styles.clockReadout} htmlFor="log-scrub">
              {when(sample.t)}
            </output>
            <label className={styles.srOnly} htmlFor="log-speed">
              Playback speed
            </label>
            <select id="log-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s, i) => (
                <option key={s.seconds} value={i}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {reduced && (
            <p className={styles.fieldHint}>
              Playback is off because your device asks for less motion. Move the slider to step through the record.
            </p>
          )}

          <RoomScene
            air={sample.inside}
            insideTemperature={sample.insideTemperature}
            outsideTemperature={sample.outsideTemperature}
            surfaces={sceneSurfaces}
            mode="humidity"
            selectedId={null}
            onSelect={() => undefined}
            threshold={investigation.threshold}
            label={`The room at ${when(sample.t)} from the logger readings`}
          />
          <dl className={styles.metrics}>
            <div>
              <dt>Time</dt>
              <dd>{when(sample.t)}</dd>
            </div>
            {sample.insideTemperature !== null && (
              <div>
                <dt>Inside air</dt>
                <dd>
                  {fixed(sample.insideTemperature, 1)} °C
                  {sample.insideHumidity !== null ? `, ${fixed(sample.insideHumidity, 0)} %` : ''}
                </dd>
              </div>
            )}
            {sample.inside && (
              <div>
                <dt>Dew point (calculated)</dt>
                <dd>{fixed(sample.inside.dewPoint, 1)} °C</dd>
              </div>
            )}
            {sample.outsideTemperature !== null && (
              <div>
                <dt>Outside air</dt>
                <dd>
                  {fixed(sample.outsideTemperature, 1)} °C
                  {sample.outsideHumidity !== null ? `, ${fixed(sample.outsideHumidity, 0)} %` : ''}
                </dd>
              </div>
            )}
            {sample.excess !== null && (
              <div>
                <dt>Moisture excess (calculated)</dt>
                <dd>{fixed(sample.excess, 1)} g/m³</dd>
              </div>
            )}
            {sample.surfaces.map((s) => (
              <div key={s.id}>
                <dt>{s.label}</dt>
                <dd>
                  {s.temperature === null
                    ? 'No reading at this time'
                    : `${fixed(s.temperature, 1)} °C${s.relativeHumidity !== null ? `, ${s.relativeHumidity > 100 ? 'above 100' : fixed(s.relativeHumidity, 0)} % RH` : ''}`}
                </dd>
              </div>
            ))}
          </dl>
          {tl.gaps.some((g) => g.start <= sample.t && sample.t < g.end) && (
            <p className={styles.fieldHint}>This time is near a gap in the record.</p>
          )}

          <div className={styles.buttonRow}>
            {confirmLoad ? (
              <>
                <span>
                  Load the readings at {when(sample.t)} into your investigation? This replaces the air and surface
                  readings that are there.
                </span>
                <button type="button" className="btn primary" onClick={loadSample}>
                  Yes, load them
                </button>
                <button type="button" className="btn" onClick={() => setConfirmLoad(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => setConfirmLoad(true)}>
                Use these readings in the investigation
              </button>
            )}
          </div>

          <h3>Over time</h3>
          <p className={styles.fieldHint}>
            Click a chart to move to that time. Hatched bands are gaps in the record. Amber bands are{' '}
            {tl.surfaces.length
              ? 'when a recorded surface was at or below the dew point'
              : 'when a hypothetical surface would have been'}
            .
          </p>
          <TimeChart
            basis={basis}
            title="Temperatures"
            unit="°C"
            lines={lines.temps}
            bands={[...gapBands, ...tempFindings]}
            start={tl.start}
            end={tl.end}
            cursor={sample.t}
            onCursor={(t) => {
              setPlaying(false);
              setIndex(sampleIndexAt(tl, t));
            }}
          />
          {lines.rh.length > 0 && (
            <TimeChart
              basis={basis}
              title="Relative humidity"
              unit="%"
              lines={lines.rh}
              bands={[...gapBands, ...findBands(tl.roomHumidityAbove)]}
              start={tl.start}
              end={tl.end}
              cursor={sample.t}
              onCursor={(t) => {
                setPlaying(false);
                setIndex(sampleIndexAt(tl, t));
              }}
              levels={[{ value: roomRh ?? 70, label: `Your level, ${roomRh ?? 70} %` }]}
            />
          )}
          {lines.moisture.length > 0 && (
            <TimeChart
              basis={basis}
              title="Water in the air"
              unit="g/m³"
              lines={lines.moisture}
              bands={gapBands}
              start={tl.start}
              end={tl.end}
              cursor={sample.t}
              onCursor={(t) => {
                setPlaying(false);
                setIndex(sampleIndexAt(tl, t));
              }}
            />
          )}
          {lines.surfaceRh.length > 0 && (
            <TimeChart
              basis={basis}
              title="Surface relative humidity, from the recorded surface temperature"
              unit="%"
              lines={lines.surfaceRh}
              bands={[...gapBands, ...tempFindings]}
              start={tl.start}
              end={tl.end}
              cursor={sample.t}
              onCursor={(t) => {
                setPlaying(false);
                setIndex(sampleIndexAt(tl, t));
              }}
              levels={[
                { value: investigation.threshold, label: `Screening level, ${investigation.threshold} %` },
                { value: 100, label: 'Saturation' },
              ]}
            />
          )}

          {tl.gaps.length > 0 && (
            <div
              className={styles.tableWrap}
              role="region"
              aria-label="Gaps in the record, scrolls sideways on narrow screens"
              tabIndex={0}
            >
              <table className={styles.table}>
                <caption>Gaps in the record</caption>
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col">From</th>
                    <th scope="col">To</th>
                    <th scope="col">Length</th>
                  </tr>
                </thead>
                <tbody>
                  {tl.gaps.slice(0, 50).map((g, i) => (
                    <tr key={i}>
                      <th scope="row">{g.channel}</th>
                      <td>{when(g.start)}</td>
                      <td>{when(g.end)}</td>
                      <td>{duration(g.ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <ul className={styles.notes}>
            {tl.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
