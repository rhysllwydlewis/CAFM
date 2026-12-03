'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEMOS,
  blankInvestigation,
  buildReport,
  derive,
  explanations as buildExplanations,
  fixed,
  interpret,
  isUnchanged,
  noScenario,
  parseInvestigation,
  extractPhotos,
  readingsToCsv,
  runScenario,
  serialiseInvestigation,
  type Scenario,
} from '@fmstead/moisture';
import { CondensationLab } from './condensation-lab';
import { LoggerPanel } from './logger-panel';
import { MeterPanel, type MeterUi } from './meter-panel';
import { Mechanisms } from './mechanisms';
import { clearPhotos, loadPhotos, removePhoto, savePhoto } from './photo-store';
import { WallMap } from './wall-map';
import { Badge, NumField } from './fields';
import { HumidityExplainer } from './humidity-explainer';
import { EvidenceList, ExplanationList } from './insight-panel';
import { Presentation } from './presentation';
import { PsychroChart } from './psychro-chart';
import { PrintSummary } from './print-summary';
import { Explainer } from './explainer';
import { QuickCheck } from './quick-check';
import { savableSvgs, svgsToPng } from './save-image';
import { ReadingsPanel } from './readings-panel';
import { RoomScene, type SceneSurface } from './room-scene';
import { scenarioSentences, WhatIfPanel } from './whatif-panel';
import { useInvestigation } from './use-investigation';
import styles from '../tool.module.css';

const TABS = [
  { id: 'room', label: 'Room' },
  { id: 'condensation', label: 'Condensation' },
  { id: 'humidity', label: 'Humidity' },
  { id: 'whatif', label: 'What if' },
  { id: 'chart', label: 'Chart' },
  { id: 'meter', label: 'Meter readings' },
  { id: 'wall', label: 'Wall map' },
  { id: 'logger', label: 'Logger data' },
  { id: 'mechanisms', label: 'Mechanisms' },
  { id: 'meaning', label: 'What it means' },
  { id: 'evidence', label: 'Evidence' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const VIEW_KEY = 'fmstead-moisture-view';

function download(name: string, type: string, data: BlobPart) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MoistureTool() {
  const { investigation, update, replace, storageOk, clearSaved } = useInvestigation();
  const [tab, setTab] = useState<TabId>('room');
  const [roomMode, setRoomMode] = useState<'temperature' | 'humidity'>('humidity');
  const [selectedSurface, setSelectedSurface] = useState<string | null>(null);
  const [scenario, setScenario] = useState<Scenario>(noScenario);
  const [view, setView] = useState<'measured' | 'scenario'>('measured');
  const [presenting, setPresenting] = useState(false);
  // The page opens on the quick check of a room. A person who chooses the advanced tool is taken to it from then on, and
  // can come back. (The stored values keep their old names, 'simple' and 'full', so a choice already made is kept.)
  const [advanced, setAdvanced] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // The save and report buttons are open in the row on a wide screen and folded behind a button on a phone.
  const [shareOpen, setShareOpen] = useState(false);
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 761px)');
    const sync = () => setShareOpen(wide.matches);
    sync();
    wide.addEventListener('change', sync);
    return () => wide.removeEventListener('change', sync);
  }, []);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<{ label: string; apply: () => void } | null>(null);
  const [ready, setReady] = useState(false);
  const [readingsOpen, setReadingsOpen] = useState(true);
  const [meterUi, setMeterUi] = useState<MeterUi>({ wallId: null, visitId: null });
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [preparedBy, setPreparedBy] = useState('');
  // What the user chose to count in the logger record. The reports use the same choices as the screen.
  const [roomRh, setRoomRh] = useState<number | null>(70);
  const [hypo, setHypo] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Marks that the page's scripts are running, so nothing typed before then is lost (and so tests know when to start).
  useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_KEY) === 'full') setAdvanced(true);
    } catch {
      // Storage can be unavailable: the quick check is then shown each time, which is the default anyway.
    }
    setReady(true);
  }, []);
  const chooseAdvanced = (next: boolean) => {
    setAdvanced(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next ? 'full' : 'simple');
    } catch {
      // Not remembered, and nothing else depends on it.
    }
  };

  // A status message fades after a few seconds rather than staying on screen until something replaces it.
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 8000);
    return () => window.clearTimeout(timer);
  }, [message]);

  // Scenario changes for a surface that has since been removed are dropped, so they cannot keep "a change" alive.
  const scenarioNow = useMemo(() => {
    const ids = new Set(investigation.surfaces.map((s) => s.id));
    return {
      ...scenario,
      surfaceDeltas: Object.fromEntries(Object.entries(scenario.surfaceDeltas).filter(([id]) => ids.has(id))),
    };
  }, [scenario, investigation.surfaces]);

  // Wall photographs live in this browser's IndexedDB, not in the record. They are loaded once, and a photograph whose
  // wall has been removed is deleted rather than left behind.
  useEffect(() => {
    void loadPhotos().then((stored) => setPhotos((now) => ({ ...stored, ...now })));
  }, []);
  useEffect(() => {
    const ids = new Set(investigation.meter.walls.map((w) => w.id));
    const orphans = Object.keys(photos).filter((id) => !ids.has(id));
    if (orphans.length === 0) return;
    for (const id of orphans) void removePhoto(id);
    setPhotos((now) => Object.fromEntries(Object.entries(now).filter(([id]) => ids.has(id))));
  }, [investigation.meter.walls, photos]);

  const setPhoto = async (wallId: string, dataUrl: string | null): Promise<boolean> => {
    update((i) => ({
      ...i,
      meter: {
        ...i.meter,
        walls: i.meter.walls.map((w) => (w.id === wallId ? { ...w, hasPhoto: dataUrl !== null } : w)),
      },
    }));
    if (dataUrl === null) {
      setPhotos((now) => Object.fromEntries(Object.entries(now).filter(([id]) => id !== wallId)));
      await removePhoto(wallId);
      return true;
    }
    setPhotos((now) => ({ ...now, [wallId]: dataUrl }));
    return savePhoto(wallId, dataUrl);
  };

  const derived = useMemo(() => derive(investigation), [investigation]);
  const result = useMemo(
    () => (derived.inside.status === 'ok' ? runScenario(investigation, derived, scenarioNow) : null),
    [investigation, derived, scenarioNow],
  );
  const explanations = useMemo(() => buildExplanations(investigation, derived), [investigation, derived]);
  const assessments = useMemo(() => interpret(investigation, derived), [investigation, derived]);

  const baseSurfaces: SceneSurface[] = derived.surfaces.map((d) => ({
    id: d.surface.id,
    label: d.surface.label,
    kind: d.surface.kind,
    temperature: d.surface.temperature,
    analysis: d.analysis.status === 'ok' ? d.analysis.value : null,
  }));
  const scenarioSurfaces: SceneSurface[] | null = result
    ? derived.surfaces.map((d) => {
        const r = result.surfaces.find((s) => s.id === d.surface.id);
        return {
          id: d.surface.id,
          label: d.surface.label,
          kind: d.surface.kind,
          temperature: d.surface.temperature === null ? null : d.surface.temperature + (r?.deltaTemperature ?? 0),
          analysis: r?.after ?? null,
        };
      })
    : null;
  const showingScenario = view === 'scenario' && result !== null && result.air.status === 'ok';
  const scenarioAir = result && result.air.status === 'ok' ? result.air.value : null;
  const sceneAir = showingScenario ? scenarioAir : derived.inside.status === 'ok' ? derived.inside.value : null;
  const sceneSurfaces = showingScenario && scenarioSurfaces ? scenarioSurfaces : baseSurfaces;
  const outsideTemp = investigation.outside.temperature;
  const insideTemp = sceneAir ? sceneAir.dryBulb : investigation.inside.temperature;

  const selected = selectedSurface ? derived.surfaces.find((s) => s.surface.id === selectedSurface) : null;
  const selectedScene = selectedSurface ? sceneSurfaces.find((s) => s.id === selectedSurface) : null;

  // Readings the user has entered themselves (an example does not count). Loading something else would replace them,
  // and they are saved as they type, so that is asked about first.
  const hasOwnReadings =
    (!investigation.example &&
      [
        investigation.inside.temperature,
        investigation.inside.humidity,
        investigation.outside.temperature,
        investigation.outside.humidity,
        investigation.pressureHpa,
        ...investigation.surfaces.map((s) => s.temperature),
      ].some((v) => v !== null)) ||
    (!investigation.example &&
      (investigation.meter.readings.length > 0 ||
        investigation.meter.walls.length > 0 ||
        investigation.logger.channels.length > 0));
  const replaceWith = (label: string, apply: () => void) => (hasOwnReadings ? setPending({ label, apply }) : apply());

  // On a phone or portrait tablet the readings would push the results a screen down, so after loading something they
  // fold away. They stay open on wider screens, where they sit beside the results.
  const collapseOnNarrow = () => {
    if (window.matchMedia('(max-width: 1080px)').matches) setReadingsOpen(false);
  };

  const loadDemo = (id: string) => {
    const demo = DEMOS.find((d) => d.id === id);
    if (!demo) return;
    replaceWith(`the example “${demo.title}”`, () => {
      replace(structuredClone(demo.investigation));
      setPhotos({});
      void clearPhotos();
      setMeterUi({ wallId: null, visitId: null });
      setScenario(noScenario());
      setView('measured');
      setSelectedSurface(null);
      setConfirmClear(false);
      collapseOnNarrow();
      setMessage(`Loaded “${demo.title}”. This is illustrative example data.`);
    });
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 30_000_000) return setMessage('That file is too large to be an investigation.');
    const text = await file.text();
    const parsed = parseInvestigation(text);
    const imported = parsed.ok
      ? Object.fromEntries(
          Object.entries(extractPhotos(text)).filter(([id]) => parsed.value.meter.walls.some((w) => w.id === id)),
        )
      : {};
    if (!parsed.ok) return setMessage(parsed.error);
    replaceWith('the imported investigation', () => {
      replace(parsed.value);
      setMeterUi({ wallId: null, visitId: null });
      setPhotos(imported);
      void clearPhotos().then(() => Promise.all(Object.entries(imported).map(([id, url]) => savePhoto(id, url))));
      setScenario(noScenario());
      setSelectedSurface(null);
      collapseOnNarrow();
      setMessage('Investigation loaded.');
    });
  };

  // The record plus the photographs of its walls, so an exported file holds everything.
  const exportText = () => {
    const keep = Object.fromEntries(
      Object.entries(photos).filter(([id]) => investigation.meter.walls.some((w) => w.id === id)),
    );
    return Object.keys(keep).length
      ? JSON.stringify({ ...JSON.parse(serialiseInvestigation(investigation)), photos: keep }, null, 2)
      : serialiseInvestigation(investigation);
  };

  const saveImage = async () => {
    const svgs = panel.current ? savableSvgs(panel.current) : [];
    if (svgs.length === 0) {
      setMessage(
        'There is no picture on this tab to save. Try Room, Condensation, Humidity, Chart, Wall map, Logger data or Mechanisms.',
      );
      return;
    }
    try {
      const where = [investigation.title, investigation.location, investigation.room].filter(Boolean).join(' · ');
      const blob = await svgsToPng(svgs, {
        heading: where || 'Building moisture visualiser',
        footer: `FM Stead building moisture visualiser${investigation.example ? ' · Illustrative example, not a real building' : ''}${tab === 'mechanisms' ? ' · An illustration of a mechanism, not evidence of conditions in a building' : ''}`,
      });
      download(`${slug}-${tab}.png`, 'image/png', blob);
      setMessage('The picture was made in your browser and downloaded.');
    } catch {
      setMessage('The picture could not be made in this browser.');
    }
  };

  const makeReport = (kind: 'technical' | 'client') => {
    try {
      const bytes = buildReport({
        investigation,
        kind,
        photos: Object.fromEntries(
          Object.entries(photos).filter(([id]) => investigation.meter.walls.some((w) => w.id === id)),
        ),
        ...(preparedBy.trim() ? { preparedBy: preparedBy.trim() } : {}),
        timeline: { roomRhThreshold: roomRh ?? 70, hypotheticalSurfaceC: hypo },
      });
      download(`${slug}-${kind}-report.pdf`, 'application/pdf', new Uint8Array(bytes));
      setMessage(
        `The ${kind === 'technical' ? 'technical' : 'client'} report was made in your browser and downloaded.`,
      );
    } catch {
      setMessage('The report could not be made. Your readings are unchanged; please try again.');
    }
  };

  const slug =
    (investigation.title || 'investigation')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'investigation';

  // The presentation goes over the tool, which stays mounted (and hidden), so nothing is lost and focus can return to the
  // button that opened it.
  return (
    <>
      {presenting && (
        <Presentation
          investigation={investigation}
          derived={derived}
          surfaces={baseSurfaces}
          explanations={explanations}
          assessments={assessments}
          scenarioSurfaces={scenarioSurfaces && !isUnchanged(scenarioNow) ? scenarioSurfaces : null}
          scenarioAir={
            scenarioAir ? { temperature: scenarioAir.dryBulb, relativeHumidity: scenarioAir.relativeHumidity } : null
          }
          onExit={() => setPresenting(false)}
        />
      )}
      <div className={styles.toolRoot} id="tool" data-ready={ready} hidden={presenting}>
        <Explainer
          onCheck={() => {
            chooseAdvanced(false);
            // The quick check is drawn on the next render, so it is found and focused after that.
            window.setTimeout(() => {
              const check = document.getElementById('quick-check');
              check?.scrollIntoView({ block: 'start' });
              check?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
            }, 0);
          }}
          onExample={() => loadDemo('cold-bedroom')}
        />
        <div className={styles.viewBar}>
          <span id="view-label">Tool</span>
          <div className={styles.segment} role="group" aria-labelledby="view-label">
            <button type="button" aria-pressed={!advanced} onClick={() => chooseAdvanced(false)}>
              Quick check
            </button>
            <button type="button" aria-pressed={advanced} onClick={() => chooseAdvanced(true)}>
              Advanced tool
            </button>
          </div>
        </div>
        <p className={styles.privacy} role="status">
          {message ??
            (storageOk
              ? 'Everything stays in this browser. Nothing you enter is sent anywhere, and your work is saved here as you go.'
              : 'Everything stays in this browser. Saving here is switched off in this browser, so use Export to keep your work.')}
        </p>
        {pending && (
          <div className={styles.confirm} role="alert">
            <p>
              Loading {pending.label} replaces the readings you have entered here. They are kept only in this browser.
              Export them first if you want to keep them.
            </p>
            <div className={styles.buttonRow}>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  pending.apply();
                  setPending(null);
                }}
              >
                Replace my readings
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => download(`${slug}.json`, 'application/json', serialiseInvestigation(investigation))}
              >
                Export mine first
              </button>
              <button type="button" className="btn primary" autoFocus onClick={() => setPending(null)}>
                Keep my readings
              </button>
            </div>
          </div>
        )}
        {investigation.example && (
          <p className={styles.exampleBanner} role="note">
            Illustrative example: these readings are made up to show what the tool can do. They are not a real building.
          </p>
        )}
        {!advanced && (
          <QuickCheck
            investigation={investigation}
            derived={derived}
            update={update}
            onAdvanced={() => chooseAdvanced(true)}
            onExample={() => loadDemo('cold-bedroom')}
          />
        )}
        <div hidden={!advanced}>
          <div className={styles.toolbar} role="toolbar" aria-label="Investigation">
            <div className={styles.toolbarGroup}>
              <label htmlFor="example-select" className={styles.srOnly}>
                Load an example
              </label>
              <select id="example-select" value="" onChange={(e) => e.target.value && loadDemo(e.target.value)}>
                <option value="">Load an example…</option>
                {DEMOS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
              <button type="button" className="btn primary" onClick={() => setPresenting(true)}>
                Present to a client
              </button>
            </div>
            {/* On a wide screen these sit in the row. On a phone they fold behind one button, so the page opens on the tool. */}
            <details
              className={styles.shareDetails}
              open={shareOpen}
              onToggle={(e) => setShareOpen(e.currentTarget.open)}
            >
              <summary className={styles.shareSummary}>Save, export and reports</summary>
              <div className={styles.shareBody}>
                <div className={styles.toolbarGroup}>
                  <p className={styles.shareHeading}>Your work</p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => download(`${slug}.json`, 'application/json', exportText())}
                  >
                    Export investigation
                  </button>
                  <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                    Import
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => {
                      void importFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => download(`${slug}-readings.csv`, 'text/csv', readingsToCsv(investigation))}
                  >
                    Readings as CSV
                  </button>
                  <button type="button" className="btn" onClick={() => window.print()}>
                    Print summary
                  </button>
                </div>
                <div className={styles.toolbarGroup} role="group" aria-label="Reports">
                  <p className={styles.shareHeading}>Reports and images</p>
                  <label htmlFor="prepared-by" className={styles.srOnly}>
                    Prepared by, shown on the reports (optional)
                  </label>
                  <input
                    id="prepared-by"
                    type="text"
                    className={styles.preparedBy}
                    placeholder="Prepared by (optional)"
                    maxLength={80}
                    value={preparedBy}
                    onChange={(e) => setPreparedBy(e.target.value)}
                  />
                  <button type="button" className="btn" onClick={() => void saveImage()}>
                    Save this view as an image
                  </button>
                  <button type="button" className="btn" onClick={() => makeReport('technical')}>
                    Technical report (PDF)
                  </button>
                  <button type="button" className="btn" onClick={() => makeReport('client')}>
                    Client report (PDF)
                  </button>
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        className="btn danger"
                        onClick={() => {
                          replace(blankInvestigation());
                          clearSaved();
                          setPhotos({});
                          void clearPhotos();
                          setMeterUi({ wallId: null, visitId: null });
                          setScenario(noScenario());
                          setSelectedSurface(null);
                          setConfirmClear(false);
                          setMessage('All readings cleared.');
                        }}
                      >
                        Yes, clear everything
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn" onClick={() => setConfirmClear(true)}>
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </details>
          </div>
          <div className={styles.workspace}>
            <aside className={styles.sidebar} aria-label="Readings">
              <details
                open={readingsOpen}
                onToggle={(e) => setReadingsOpen(e.currentTarget.open)}
                className={styles.sidebarDetails}
              >
                <summary>
                  <h2>Readings</h2>
                  <span className={styles.summaryHint}>{readingsOpen ? '' : ' (tap to enter or change them)'}</span>
                </summary>
                <p className={styles.fieldHint}>
                  Enter any combination. Blank means no reading, and is never treated as zero. Results appear as you
                  type.
                </p>
                <ReadingsPanel
                  investigation={investigation}
                  update={update}
                  derived={derived}
                  selectedSurface={selectedSurface}
                  onSelectSurface={(id) => {
                    setSelectedSurface(id);
                    setTab('room');
                  }}
                />
              </details>
            </aside>

            <div className={styles.stage}>
              <div role="tablist" aria-label="Views" className={styles.tabs}>
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`tab-${t.id}`}
                    aria-selected={tab === t.id}
                    aria-controls={tab === t.id ? `panel-${t.id}` : undefined}
                    tabIndex={tab === t.id ? 0 : -1}
                    onClick={() => setTab(t.id)}
                    onKeyDown={(e) => {
                      const i = TABS.findIndex((x) => x.id === tab);
                      const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
                      if (n === null) return;
                      const next = TABS[(n + TABS.length) % TABS.length]!;
                      setTab(next.id);
                      document.getElementById(`tab-${next.id}`)?.focus();
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {derived.problems.length > 0 && (
                <ul className={styles.problems} role="alert">
                  {derived.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}

              <div
                ref={panel}
                role="tabpanel"
                id={`panel-${tab}`}
                aria-labelledby={`tab-${tab}`}
                className={styles.panel}
              >
                {tab === 'room' && (
                  <section aria-labelledby="room-title">
                    <div className={styles.labHead}>
                      <h2 id="room-title">The room and its surfaces</h2>
                      <p>
                        One body of air, several surfaces. The same air meets each surface, so surface temperature alone
                        decides which are at risk. Select a surface to see why.{' '}
                        {showingScenario ? <Badge kind="scenario" /> : <Badge kind="measured" />}
                      </p>
                      <div className={styles.buttonRow}>
                        <div className={styles.segment} role="group" aria-label="Colour the surfaces by">
                          <button
                            type="button"
                            aria-pressed={roomMode === 'humidity'}
                            onClick={() => setRoomMode('humidity')}
                          >
                            Surface humidity
                          </button>
                          <button
                            type="button"
                            aria-pressed={roomMode === 'temperature'}
                            onClick={() => setRoomMode('temperature')}
                          >
                            Temperature
                          </button>
                        </div>
                        {scenarioAir && (
                          <div className={styles.segment} role="group" aria-label="Show">
                            <button
                              type="button"
                              aria-pressed={view === 'measured'}
                              onClick={() => setView('measured')}
                            >
                              Measured
                            </button>
                            <button
                              type="button"
                              aria-pressed={view === 'scenario'}
                              onClick={() => setView('scenario')}
                            >
                              Scenario
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <RoomScene
                      air={sceneAir}
                      insideTemperature={insideTemp}
                      outsideTemperature={outsideTemp}
                      surfaces={sceneSurfaces}
                      mode={roomMode}
                      selectedId={selectedSurface}
                      onSelect={setSelectedSurface}
                      threshold={investigation.threshold}
                    />
                    <ul className={styles.chips} aria-label="Surfaces">
                      {sceneSurfaces.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            aria-pressed={selectedSurface === s.id}
                            data-state={
                              !s.analysis
                                ? 'none'
                                : s.analysis.belowDewPoint
                                  ? 'bad'
                                  : s.analysis.atOrAboveThreshold
                                    ? 'warn'
                                    : 'ok'
                            }
                            onClick={() => setSelectedSurface(selectedSurface === s.id ? null : s.id)}
                          >
                            <span>{s.label}</span>
                            <small>
                              {s.temperature === null
                                ? 'No reading'
                                : `${fixed(s.temperature, 1)} °C${s.analysis ? `, ${s.analysis.surfaceRelativeHumidity > 100 ? 'above 100' : fixed(s.analysis.surfaceRelativeHumidity, 0)} % RH` : ''}`}
                            </small>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {selected && selectedScene && (
                      <div className={styles.callout} aria-live="polite">
                        <h3>{selected.surface.label}</h3>
                        <NumField
                          label={
                            showingScenario
                              ? 'Measured surface temperature (the scenario is shown above)'
                              : 'Surface temperature'
                          }
                          unit="°C"
                          value={selected.surface.temperature}
                          min={-40}
                          max={60}
                          step={0.1}
                          slider
                          sliderMin={0}
                          sliderMax={30}
                          onChange={(temperature) =>
                            update((i) => ({
                              ...i,
                              surfaces: i.surfaces.map((x) =>
                                x.id === selected.surface.id ? { ...x, temperature } : x,
                              ),
                            }))
                          }
                        />
                        {selectedScene.analysis ? (
                          <>
                            <dl className={styles.metrics}>
                              <div>
                                <dt>Surface relative humidity</dt>
                                <dd>
                                  {selectedScene.analysis.surfaceRelativeHumidity > 100
                                    ? `above 100 % (${fixed(selectedScene.analysis.surfaceRelativeHumidity, 0)} %)`
                                    : `${fixed(selectedScene.analysis.surfaceRelativeHumidity, 0)} %`}
                                </dd>
                              </div>
                              <div>
                                <dt>Surface minus dew point</dt>
                                <dd>
                                  {selectedScene.analysis.marginToDewPoint >= 0 ? '+' : '−'}
                                  {fixed(Math.abs(selectedScene.analysis.marginToDewPoint), 1)} K
                                </dd>
                              </div>
                              <div>
                                <dt>Coldest it can be without condensation</dt>
                                <dd>{fixed(selectedScene.analysis.minimumTemperatureToAvoidCondensation, 1)} °C</dd>
                              </div>
                              <div>
                                <dt>Coldest at {fixed(investigation.threshold, 0)} % surface humidity</dt>
                                <dd>{fixed(selectedScene.analysis.minimumTemperatureForThreshold, 1)} °C</dd>
                              </div>
                              <div>
                                <dt>Most humid the room can be without condensation here</dt>
                                <dd>{fixed(selectedScene.analysis.maximumRoomRHToAvoidCondensation, 0)} %</dd>
                              </div>
                              <div>
                                <dt>Most humid at {fixed(investigation.threshold, 0)} % surface humidity</dt>
                                <dd>{fixed(selectedScene.analysis.maximumRoomRHForThreshold, 0)} %</dd>
                              </div>
                              {selected.factor.status === 'ok' && (
                                <div>
                                  <dt>Temperature factor (fRsi)</dt>
                                  <dd>
                                    {fixed(selected.factor.value.value, 2)}
                                    {selected.factor.value.reliable
                                      ? ''
                                      : ' (unreliable: small temperature difference)'}
                                    {selected.factor.value.critical !== null
                                      ? `, critical ${fixed(selected.factor.value.critical, 2)}`
                                      : ''}
                                  </dd>
                                </div>
                              )}
                            </dl>
                            <p className={styles.verdictLine}>
                              {selectedScene.analysis.belowDewPoint
                                ? 'This surface is at or below the dew point of the room air: condensation is possible on it.'
                                : selectedScene.analysis.atOrAboveThreshold
                                  ? 'No condensation, but the air next to this surface is humid enough to be at or above the screening level.'
                                  : 'This surface is warm enough, in this air, to stay clear of condensation and under the screening level.'}
                            </p>
                          </>
                        ) : (
                          <p className={styles.fieldHint}>
                            {selected.analysis.status === 'missing'
                              ? `Needs: ${selected.analysis.needs.join(', ')}.`
                              : ''}
                          </p>
                        )}
                        {selected.factor.status === 'missing' && selected.surface.temperature !== null && (
                          <p className={styles.fieldHint}>
                            The temperature factor also needs {selected.factor.needs.join(' and ')}.
                          </p>
                        )}
                      </div>
                    )}
                    {sceneSurfaces.filter((s, i, all) => all.findIndex((x) => x.kind === s.kind) !== i).length > 0 && (
                      <p className={styles.fieldHint}>
                        Extra surfaces of the same kind are listed in the readings and the evidence but drawn once.
                      </p>
                    )}
                    {showingScenario &&
                      result &&
                      scenarioSentences(derived, scenarioNow, result).map((s) => (
                        <p key={s} className={styles.scenarioLine}>
                          {s}
                        </p>
                      ))}
                  </section>
                )}
                {tab === 'condensation' && <CondensationLab investigation={investigation} derived={derived} />}
                {tab === 'humidity' && <HumidityExplainer derived={derived} />}
                {tab === 'whatif' && (
                  <WhatIfPanel
                    investigation={investigation}
                    derived={derived}
                    scenario={scenarioNow}
                    setScenario={setScenario}
                    result={result}
                    view={view}
                    setView={setView}
                  />
                )}
                {tab === 'chart' && (
                  <PsychroChart derived={derived} scenario={result} threshold={investigation.threshold} />
                )}
                {tab === 'meter' && (
                  <MeterPanel
                    investigation={investigation}
                    update={update}
                    derived={derived}
                    ui={meterUi}
                    setUi={setMeterUi}
                  />
                )}
                {tab === 'wall' && (
                  <WallMap
                    investigation={investigation}
                    update={update}
                    ui={meterUi}
                    setUi={setMeterUi}
                    photos={photos}
                    setPhoto={setPhoto}
                  />
                )}
                {tab === 'logger' && (
                  <LoggerPanel
                    investigation={investigation}
                    update={update}
                    derived={derived}
                    roomRh={roomRh}
                    setRoomRh={setRoomRh}
                    hypo={hypo}
                    setHypo={setHypo}
                  />
                )}
                {tab === 'mechanisms' && <Mechanisms assessments={assessments} />}
                {tab === 'meaning' && (
                  <section aria-labelledby="meaning-title">
                    <div className={styles.labHead}>
                      <h2 id="meaning-title">What the numbers mean</h2>
                      <p>
                        Each result is explained three ways, from your readings: technically, in practice, and in a
                        sentence for a client.
                      </p>
                    </div>
                    <ExplanationList items={explanations} />
                  </section>
                )}
                {tab === 'evidence' && (
                  <EvidenceList items={assessments} hasMeter={investigation.meter.readings.length > 0} />
                )}
              </div>
            </div>
          </div>
        </div>
        <PrintSummary
          investigation={investigation}
          derived={derived}
          explanations={explanations}
          assessments={assessments}
        />
      </div>
    </>
  );
}
