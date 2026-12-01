'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  HUMIDITY_KINDS,
  analyseSurface,
  fixed,
  type Assessment,
  type Derived,
  type Explanation,
  type Investigation,
} from '@fmstead/moisture';
import { Wordmark } from '@fmstead/ui';
import { RoomScene, type SceneSurface } from './room-scene';
import styles from '../tool.module.css';

/** The client presentation. It is built from the readings: nothing in it is a fixed slide. */
export function Presentation({
  investigation,
  derived,
  surfaces,
  explanations,
  assessments,
  scenarioSurfaces,
  scenarioAir,
  onExit,
}: {
  investigation: Investigation;
  derived: Derived;
  surfaces: SceneSurface[];
  explanations: Explanation[];
  assessments: Assessment[];
  scenarioSurfaces: SceneSurface[] | null;
  scenarioAir: { temperature: number; relativeHumidity: number } | null;
  onExit: () => void;
}) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<'temperature' | 'humidity'>('humidity');
  const [selected, setSelected] = useState<string | null>(null);
  const [showScenario, setShowScenario] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [host] = useState(() => document.createElement('div'));
  const inside = derived.inside.status === 'ok' ? derived.inside.value : null;
  const outside = derived.outside.status === 'ok' ? derived.outside.value : null;
  const explain = (id: string) => explanations.find((e) => e.id === id);

  // What was measured is shown as entered, whether or not it was enough to calculate anything from.
  const tiles: Array<{ label: string; value: string; sub?: string }> = [];
  for (const [label, air] of [
    ['Inside air', investigation.inside],
    ['Outside air', investigation.outside],
  ] as const) {
    if (air.temperature === null && air.humidity === null) continue;
    const kind = HUMIDITY_KINDS.find((k) => k.kind === air.humidityKind)!;
    tiles.push({
      label,
      value: air.temperature === null ? 'No temperature' : `${fixed(air.temperature, 1)} °C`,
      sub: air.humidity === null ? 'no humidity reading' : `${air.humidity} ${kind.unit} ${kind.label.toLowerCase()}`,
    });
  }
  for (const s of investigation.surfaces)
    if (s.temperature !== null)
      tiles.push({ label: s.label, value: `${fixed(s.temperature, 1)} °C`, sub: 'surface temperature' });

  const worst = surfaces
    .filter((s) => s.analysis)
    .sort((a, b) => b.analysis!.surfaceRelativeHumidity - a.analysis!.surfaceRelativeHumidity);

  const needed: string[] = [];
  for (const a of assessments) for (const n of a.next) if (!needed.includes(n)) needed.push(n);
  if (!outside) needed.push('Record the outside air temperature and humidity at the same time as the room readings.');
  if (!inside) needed.push('Record the room air temperature and humidity.');

  const slides: Array<{ title: string; body: ReactNode }> = [
    {
      title: 'What we measured',
      body: (
        <>
          <p className={styles.presLede}>
            {investigation.title || investigation.room || 'These are the readings taken'}
            {investigation.date ? `, ${investigation.date}` : ''}.{' '}
            {investigation.example && 'Illustrative example, not a real building.'}
          </p>
          {tiles.length === 0 ? (
            <p>No readings have been entered yet.</p>
          ) : (
            <ul className={styles.tiles}>
              {tiles.map((t) => (
                <li key={t.label}>
                  <span>{t.label}</span>
                  <strong>{t.value}</strong>
                  {t.sub && <small>{t.sub}</small>}
                </li>
              ))}
            </ul>
          )}
        </>
      ),
    },
    {
      title: 'What the measurements mean',
      body: (
        <div className={styles.presCols}>
          {['dewPoint', 'relativeHumidity', 'absoluteHumidity', 'moistureExcess'].map((id) => {
            const e = explain(id);
            return e ? (
              <div key={id} className={styles.presCard}>
                <h3>{e.title}</h3>
                <strong>{e.value}</strong>
                <p>{e.client}</p>
              </div>
            ) : null;
          })}
          {tiles.length === 0 && <p>Enter readings to see what they mean.</p>}
        </div>
      ),
    },
    {
      title: 'What is happening at the surfaces',
      body: (
        <div className={styles.presSplit}>
          <div>
            <div className={styles.segment} role="group" aria-label="What to show on the surfaces">
              <button type="button" aria-pressed={mode === 'humidity'} onClick={() => setMode('humidity')}>
                Surface humidity
              </button>
              <button type="button" aria-pressed={mode === 'temperature'} onClick={() => setMode('temperature')}>
                Temperature
              </button>
            </div>
            <RoomScene
              air={inside}
              insideTemperature={inside?.dryBulb ?? null}
              outsideTemperature={outside?.dryBulb ?? null}
              surfaces={surfaces}
              mode={mode}
              selectedId={selected}
              onSelect={setSelected}
              threshold={investigation.threshold}
              label="The room, with each surface coloured by what the air does to it"
            />
          </div>
          <ol className={styles.surfaceList}>
            {worst.length === 0 && <li>Enter surface temperatures to compare them.</li>}
            {worst.map((s) => (
              <li
                key={s.id}
                data-state={s.analysis!.belowDewPoint ? 'bad' : s.analysis!.atOrAboveThreshold ? 'warn' : 'ok'}
              >
                <strong>{s.label}</strong> {fixed(s.temperature!, 1)} °C
                <span>
                  {s.analysis!.belowDewPoint
                    ? 'Colder than the dew point: water can form here.'
                    : s.analysis!.atOrAboveThreshold
                      ? `Air next to it is at about ${fixed(s.analysis!.surfaceRelativeHumidity, 0)} % humidity: damp enough to watch.`
                      : `Air next to it is at about ${fixed(s.analysis!.surfaceRelativeHumidity, 0)} % humidity.`}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    },
    {
      title: 'What could be going on',
      body: (
        <div className={styles.presCols}>
          {assessments.map((a) => (
            <div key={a.id} className={styles.presCard}>
              <h3>{a.title}</h3>
              <small className={styles.statusTag}>
                {a.status === 'demonstrated'
                  ? 'The readings show this'
                  : a.status === 'possible'
                    ? 'A possible explanation'
                    : a.status === 'supporting'
                      ? 'Some evidence for this'
                      : a.status === 'notDemonstrated'
                        ? 'The readings do not show this'
                        : 'Not enough evidence yet'}
              </small>
              <p>{a.summary}</p>
            </div>
          ))}
          <p className={styles.fieldHint}>
            These describe what the readings show at one moment. They are not a diagnosis, and several things can be
            true at once.
          </p>
        </div>
      ),
    },
    {
      title: 'What changing conditions could achieve',
      body: (
        <div className={styles.presSplit}>
          <div>
            {scenarioSurfaces && scenarioAir ? (
              <>
                <div className={styles.segment} role="group" aria-label="Measured or scenario">
                  <button type="button" aria-pressed={!showScenario} onClick={() => setShowScenario(false)}>
                    As measured
                  </button>
                  <button type="button" aria-pressed={showScenario} onClick={() => setShowScenario(true)}>
                    With the changes
                  </button>
                </div>
                <RoomScene
                  air={inside}
                  insideTemperature={showScenario ? scenarioAir.temperature : (inside?.dryBulb ?? null)}
                  outsideTemperature={outside?.dryBulb ?? null}
                  surfaces={showScenario ? scenarioSurfaces : surfaces}
                  mode="humidity"
                  selectedId={null}
                  onSelect={() => undefined}
                  threshold={investigation.threshold}
                  label={showScenario ? 'The room with the changes you chose' : 'The room as measured'}
                />
                <p className={styles.fieldHint}>
                  The right-hand view is a scenario: what the same calculations give for different conditions. It is not
                  a prediction of how the building would behave.
                </p>
              </>
            ) : (
              <p>Use “What if” to try a change, and it will appear here to compare.</p>
            )}
          </div>
          <ul className={styles.surfaceList}>
            {inside &&
              surfaces
                .filter((s) => s.analysis && (s.analysis.belowDewPoint || s.analysis.atOrAboveThreshold))
                .map((s) => {
                  const a = analyseSurface(inside, s.temperature!, investigation.threshold);
                  return a.ok ? (
                    <li key={s.id}>
                      <strong>{s.label}</strong>
                      <span>
                        {`To keep this surface under ${fixed(investigation.threshold, 0)} % humidity in this air it would need to be about ${fixed(a.value.minimumTemperatureForThreshold, 1)} °C, or the room humidity at most ${fixed(a.value.maximumRoomRHForThreshold, 0)} % at the same temperature.`}
                      </span>
                    </li>
                  ) : null;
                })}
          </ul>
        </div>
      ),
    },
    {
      title: 'What needs further investigation',
      body: (
        <>
          {needed.length === 0 ? (
            <p>Nothing further is suggested by these readings.</p>
          ) : (
            <ul className={styles.nextList}>
              {needed.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <p className={styles.fieldHint}>
            This tool works from temperatures and humidity. It does not replace an inspection of the building.
          </p>
        </>
      ),
    },
  ];

  const last = slides.length - 1;
  const go = useCallback((n: number) => setStep((s) => Math.min(last, Math.max(0, s + n))), [last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'Escape') onExit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onExit]);

  // The presentation sits on top of the page, so the page behind it is made inert: it cannot be tabbed into or read out
  // while the presentation is open. Focus goes back to where it was when the presentation closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    document.body.appendChild(host);
    const others = Array.from(document.body.children).filter((el) => el !== host && !el.hasAttribute('inert'));
    for (const el of others) el.setAttribute('inert', '');
    root.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      for (const el of others) el.removeAttribute('inert');
      host.remove();
      document.body.style.overflow = '';
      before?.focus?.();
    };
  }, [host]);

  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (root.current?.requestFullscreen) await root.current.requestFullscreen();
      else
        await (
          root.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }) | null
        )?.webkitRequestFullscreen?.();
    } catch {
      /* Some tablets do not allow it; the presentation already fills the window. */
    }
  };

  const slide = slides[step]!;
  return createPortal(
    <div
      ref={root}
      className={styles.presentation}
      role="dialog"
      aria-modal="true"
      aria-label="Client presentation"
      tabIndex={-1}
    >
      <header className={styles.presBar}>
        <Wordmark height={20} tone="current" />
        <ol className={styles.dots} aria-label="Steps">
          {slides.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-label={`${i + 1}. ${s.title}`}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => setStep(i)}
              />
            </li>
          ))}
        </ol>
        <div className={styles.presActions}>
          <button type="button" className="btn" onClick={fullscreen}>
            Full screen
          </button>
          <button type="button" className="btn primary" onClick={onExit}>
            Back to the tool
          </button>
        </div>
      </header>
      <main className={styles.presMain}>
        <p className={styles.presStep}>
          {step + 1} of {slides.length}
        </p>
        <h1>{slide.title}</h1>
        {slide.body}
      </main>
      <footer className={styles.presNav}>
        <button type="button" className="btn lg" onClick={() => go(-1)} disabled={step === 0}>
          Back
        </button>
        <button type="button" className="btn primary lg" onClick={() => go(1)} disabled={step === last}>
          Next
        </button>
      </footer>
    </div>,
    host,
  );
}
