'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from './anim';
import { AirScene } from './scene-air';
import { DewScene } from './scene-dew';
import { MeterStep } from './scene-meter';
import { RoomStep } from './scene-room';
import { SourcesScene } from './scene-sources';
import { WarmScene } from './scene-warm';
import styles from '../tool.module.css';

const STEP_MS = 9000;

interface Step {
  title: string;
  line: string;
  /** Drawn with the paused state, so Pause holds the pictures still as well as stopping the steps. */
  scene: (paused: boolean) => ReactNode;
}

const STEPS: Step[] = [
  { title: 'Air carries water', line: 'An invisible vapour, in every room.', scene: () => <AirScene /> },
  {
    title: 'Warm air holds more',
    line: 'The same water in a bigger jar: the percentage falls.',
    scene: (paused) => <WarmScene paused={paused} />,
  },
  {
    title: 'Cool it and it lets go',
    line: 'At the dew point the air is full. Colder than that, water forms.',
    scene: () => <DewScene />,
  },
  {
    title: 'Cold spots go first',
    line: 'The same air is damper against cold surfaces.',
    scene: () => <RoomStep />,
  },
  {
    title: 'Not all damp is condensation',
    line: 'Leaks, rain and the ground can wet a wall too.',
    scene: () => <SourcesScene />,
  },
  {
    title: 'A meter compares, it does not count',
    line: 'A reading is not a percentage of water.',
    scene: () => <MeterStep />,
  },
];

/**
 * The guidance at the top of the page: a few animated pictures, one short line each, that move on by themselves and can
 * be paused, stepped or skipped. The tool to check a room is below it. Every picture is an illustration with made-up
 * readings, and says so.
 */
export function Explainer({ onCheck, onExample }: { onCheck: () => void; onExample: () => void }) {
  const reduced = useReducedMotion();
  const last = STEPS.length; // the closing step after the pictures
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [announce, setAnnounce] = useState('');
  // The steps only move on by themselves while they can be seen, so they do not run (or distract) while someone is
  // working in the tool below.
  const [seen, setSeen] = useState(true);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? true), { threshold: 0.2 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const auto = playing && seen && !reduced && step < last;

  // Moves on by itself, once per step, until the last. A person who steps, pauses or leaves it alone is never fought.
  useEffect(() => {
    if (!auto) return;
    const timer = window.setTimeout(() => setStep((s) => Math.min(last, s + 1)), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [auto, step, last]);

  const go = useCallback(
    (next: number) => {
      const to = Math.max(0, Math.min(last, next));
      setStep(to);
      // Said aloud only when a person moved it: an automatic change would talk over a screen reader.
      setAnnounce(`${to === last ? 'Check a room' : STEPS[to]!.title}, step ${to + 1} of ${last + 1}`);
    },
    [last],
  );

  const current = step < last ? STEPS[step]! : null;

  return (
    <section
      ref={root}
      className={styles.simple}
      aria-labelledby="simple-title"
      data-paused={!playing}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(step + 1);
        else if (e.key === 'ArrowLeft') go(step - 1);
      }}
    >
      <div className={styles.simpleHead}>
        <h2 id="simple-title" className={styles.srOnly}>
          How condensation forms
        </h2>
        <p className={styles.simpleCount} aria-hidden="true">
          {step + 1} of {last + 1}
        </p>
        <span className={styles.simpleTag}>AI-generated illustration, not a real building</span>
      </div>

      <div className={styles.simpleStageWrap} key={step}>
        {current ? (
          <>
            <div className={styles.simpleScene}>{current.scene(!playing)}</div>
            <div className={styles.simpleCaption}>
              <h3 className={styles.simpleTitle}>{current.title}</h3>
              <p className={styles.simpleLine}>{current.line}</p>
            </div>
          </>
        ) : (
          <div className={`${styles.simpleScene} ${styles.simpleEndScene}`}>
            <div aria-hidden="true" className={styles.simpleEndBackdrop}>
              <AirScene label={false} cover />
            </div>
            <div className={styles.simpleEnd}>
              <h3 className={styles.simpleTitle}>Now check a room</h3>
              <p className={styles.simpleLine}>Take three readings below, or start from an example.</p>
              <div className={styles.buttonRow}>
                <button type="button" className="btn primary lg" onClick={onCheck}>
                  Check a room
                </button>
                <button type="button" className="btn lg" onClick={onExample}>
                  Start from an example
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className={styles.simpleControls}>
        <button type="button" className="btn" onClick={() => go(step - 1)} disabled={step === 0}>
          Back
        </button>
        <ol className={styles.simpleDots} aria-label="Steps">
          {Array.from({ length: last + 1 }, (_, i) => (
            <li key={i}>
              <button
                type="button"
                aria-label={`Step ${i + 1}: ${i === last ? 'Check a room' : STEPS[i]!.title}`}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => go(i)}
                data-active={i === step}
              >
                <span
                  className={styles.simpleFillBar}
                  data-running={i === step && auto}
                  style={{ animationDuration: `${STEP_MS}ms` }}
                />
              </button>
            </li>
          ))}
        </ol>
        {!reduced && step < last && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPlaying(!playing);
              setAnnounce(playing ? 'Paused' : 'Playing');
            }}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
        )}
        {step < last && (
          <button type="button" className="btn primary" onClick={() => go(step + 1)}>
            Next
          </button>
        )}
      </div>
      {reduced && (
        <p className={styles.fieldHint}>
          Your device asks for less motion, so the pictures are still and nothing moves on by itself. Use Next and Back.
        </p>
      )}
      <p className={styles.srOnly} role="status" aria-live="polite">
        {announce}
      </p>
    </section>
  );
}
