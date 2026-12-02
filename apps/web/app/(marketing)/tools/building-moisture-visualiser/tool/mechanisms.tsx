'use client';

import { useId, useState } from 'react';
import { STATUS_LABELS, type Assessment } from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Badge } from './fields';
import { MECHANISMS, type El, type Mechanism, type Tone } from './mechanism-scenes';
import styles from '../tool.module.css';

const toneClass = (t: Tone | undefined) => styles[`tone_${t ?? 'water'}`];

function Scene({ els, label, reduced }: { els: El[]; label: string; reduced: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg data-image={label} viewBox="0 0 800 460" className={styles.mechSvg} role="img" aria-label={label}>
      <defs>
        <pattern id={`${uid}h`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--graphite-600)" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect width="800" height="460" fill="var(--graphite-900)" />
      {els.map((e, i) => {
        switch (e.t) {
          case 'rect':
            return (
              <g key={i}>
                <rect x={e.x} y={e.y} width={e.w} height={e.h} className={toneClass(e.tone)} opacity={e.opacity ?? 1} />
                {e.tone === 'masonry' && (
                  <rect x={e.x} y={e.y} width={e.w} height={e.h} fill={`url(#${uid}h)`} opacity="0.7" />
                )}
                {e.label && (
                  <text x={e.x + e.w / 2} y={e.y - 5} textAnchor="middle" className={styles.mechLabel}>
                    {e.label}
                  </text>
                )}
              </g>
            );
          case 'path':
            return (
              <path
                key={i}
                d={e.d}
                fill="none"
                strokeWidth={e.width ?? 3}
                className={`${toneClass(e.tone)} ${styles.mechStroke} ${e.flow ? styles.mechFlow : ''}`}
                data-reduced={reduced}
              />
            );
          case 'drops':
            return (
              <g key={i}>
                {Array.from({ length: e.n }, (_, k) => {
                  const x = e.x + ((k * 37) % Math.max(1, e.w));
                  return (
                    <path
                      key={k}
                      d={`M${x} ${e.y} c3 -4 6 -2 6 2 c0 4 -3 6 -6 4 c-3 -2 -3 -4 0 -6z`}
                      className={`${styles.mechDrop} ${toneClass(e.tone ?? 'water')}`}
                      data-reduced={reduced}
                      style={{
                        ['--travel' as string]: `${e.h}px`,
                        animationDelay: `-${(k * 0.45) % 3}s`,
                        animationDuration: `${2.4 + (k % 3) * 0.3}s`,
                      }}
                    />
                  );
                })}
              </g>
            );
          case 'dots':
            return (
              <g key={i}>
                {Array.from({ length: e.n }, (_, k) => {
                  const along = e.dir === 'up' || e.dir === 'down';
                  const cx = along ? e.x + ((k * 53) % Math.max(1, e.w)) : e.x + (e.dir === 'left' ? e.w : 0);
                  const cy = along ? e.y + (e.dir === 'up' ? e.h : 0) : e.y + ((k * 41) % Math.max(1, e.h));
                  const travel = e.dir === 'up' ? -e.h : e.dir === 'down' ? e.h : e.dir === 'left' ? -e.w : e.w;
                  return (
                    <circle
                      key={k}
                      cx={cx}
                      cy={cy}
                      r="3"
                      className={`${styles.mechDot} ${toneClass(e.tone ?? 'water')}`}
                      data-axis={along ? 'y' : 'x'}
                      data-reduced={reduced}
                      style={{
                        ['--travel' as string]: `${travel}px`,
                        animationDelay: `-${(k * 0.37) % 3}s`,
                        animationDuration: `${3 + (k % 4) * 0.4}s`,
                      }}
                    />
                  );
                })}
              </g>
            );
          case 'crystals':
            return (
              <g key={i}>
                {Array.from({ length: e.n }, (_, k) => (
                  <rect
                    key={k}
                    x={e.x - 2 + (k % 2) * 4}
                    y={e.y + k * 14}
                    width={e.w + 2}
                    height="6"
                    rx="1"
                    className={`${styles.tone_salt} ${styles.mechCrystal}`}
                    data-reduced={reduced}
                    style={{ animationDelay: `${k * 0.2}s` }}
                  />
                ))}
              </g>
            );
          case 'stain':
            return (
              <rect
                key={i}
                x={e.x}
                y={e.y}
                width={e.w}
                height={e.h}
                rx="8"
                className={`${styles.mechStain} ${e.fade ? styles.mechFade : ''}`}
                data-reduced={reduced}
              />
            );
          case 'text':
            return (
              <text key={i} x={e.x} y={e.y} textAnchor={e.anchor ?? 'start'} className={styles.mechText}>
                {e.text}
              </text>
            );
        }
      })}
    </svg>
  );
}

export function Mechanisms({ assessments }: { assessments: Assessment[] }) {
  const reduced = useReducedMotion();
  const [id, setId] = useState(MECHANISMS[0]!.id);
  const mech: Mechanism = MECHANISMS.find((m) => m.id === id) ?? MECHANISMS[0]!;
  const [on, setOn] = useState<Record<string, Record<string, boolean>>>({});
  const state = Object.fromEntries(mech.switches.map((s) => [s.id, on[mech.id]?.[s.id] ?? s.on]));
  const mine = assessments.filter((a) => mech.evidence.some((p) => a.id === p || a.id.startsWith(`${p}:`)));

  return (
    <section className={styles.lab} aria-labelledby="mech-title">
      <div className={styles.labHead}>
        <h2 id="mech-title">How moisture gets into buildings</h2>
        <p>
          Sixteen mechanisms, each drawn as a cross-section you can change. Switch the defects on and off to see what
          drives it. <Badge kind="illustrative" /> These are educational demonstrations of a mechanism, not drawn to
          scale, and they do not calculate how much water moves. Nothing here is evidence about your building: the
          evidence is in the Evidence tab and below.
        </p>
      </div>

      <div className={styles.mechPicker} role="group" aria-label="Choose a mechanism">
        {MECHANISMS.map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === mech.id} onClick={() => setId(m.id)}>
            <strong>{m.title}</strong>
            <small>{m.blurb}</small>
          </button>
        ))}
      </div>

      <div className={styles.mechStage}>
        <div>
          <h3>{mech.title}</h3>
          <Scene
            els={mech.scene(state)}
            label={`${mech.title}: ${mech.blurb} ${mech.switches.map((s) => `${s.label}: ${state[s.id] ? 'on' : 'off'}`).join('. ')}`}
            reduced={reduced}
          />
          <div className={styles.switches}>
            {mech.switches.map((s) => (
              <label key={s.id} className={styles.check}>
                <input
                  type="checkbox"
                  checked={state[s.id]}
                  onChange={(e) => setOn({ ...on, [mech.id]: { ...(on[mech.id] ?? {}), [s.id]: e.target.checked } })}
                />{' '}
                {s.label}
              </label>
            ))}
          </div>
        </div>
        <div className={styles.mechText2}>
          <h4>How it works</h4>
          <p>{mech.how}</p>
          <h4>What is often seen</h4>
          <ul>
            {mech.looksLike.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h4>What cannot be concluded</h4>
          <ul>
            {mech.cannot.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h4>What would help</h4>
          <ul>
            {mech.next.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className={styles.callout}>
        <h3>In your investigation</h3>
        {mine.length === 0 ? (
          <p className={styles.fieldHint}>
            {mech.evidence.length === 0
              ? 'This mechanism is not assessed from the readings this tool takes.'
              : 'Nothing entered bears on this mechanism yet. Add meter readings and observations to see what they show.'}
          </p>
        ) : (
          mine.map((a) => (
            <p key={a.id}>
              <Badge kind="measured" /> <strong>{STATUS_LABELS[a.status]}.</strong> {a.summary}
            </p>
          ))
        )}
        <p className={styles.fieldHint}>
          The picture above is a demonstration of the mechanism. The statement here comes from your readings and
          observations, and says what they do and do not show.
        </p>
      </div>
    </section>
  );
}
