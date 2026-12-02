'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { STATUS_LABELS, type Assessment } from '@fmstead/moisture';
import { useReducedMotion } from './anim';
import { Badge, scrollable } from './fields';
import { Kit, Molecule, stop } from './scene-kit';
import { MECHANISMS, type El, type Mechanism, type Tone } from './mechanism-scenes';
import styles from '../tool.module.css';

const toneClass = (t: Tone | undefined) => styles[`tone_${t ?? 'water'}`];

/** A label on a pill, so it reads clearly over whatever is drawn beneath it. */
function Tag({
  x,
  y,
  text,
  anchor = 'start',
  small = false,
}: {
  x: number;
  y: number;
  text: string;
  anchor?: 'start' | 'middle' | 'end';
  small?: boolean;
}) {
  const size = small ? 12 : 13.5;
  const w = text.length * (small ? 6.3 : 6.9) + 16;
  const h = small ? 20 : 24;
  const left = anchor === 'start' ? x - 8 : anchor === 'end' ? x - w + 8 : x - w / 2;
  return (
    <g pointerEvents="none">
      <rect x={left} y={y - h + 6} width={w} height={h} rx={h / 2.4} className={styles.sceneChip} />
      <text x={x} y={y} textAnchor={anchor} className={styles.mechTag} style={{ fontSize: size }}>
        {text}
      </text>
    </g>
  );
}

/** The colour a flow takes: it is also the colour of its arrowhead. */
const FLOW_COLOUR: Partial<Record<Tone, string>> = {
  water: 'var(--petrol-300)',
  warn: 'var(--amber-500)',
  defect: 'var(--red-500)',
  cold: 'var(--petrol-400)',
};

function Scene({ els, label, reduced }: { els: El[]; label: string; reduced: boolean }) {
  const u = useId().replace(/[^a-zA-Z0-9]/g, '');
  const fill = (name: string) => `url(#${u}${name})`;
  const sky = els.some((e) => e.t === 'rect' && e.x === 0 && e.y === 300);
  const room = els.some((e) => e.t === 'rect' && e.x >= 430 && e.y === 300 && e.w >= 300);
  const arrows = Object.keys(FLOW_COLOUR) as Tone[];
  return (
    <svg data-image={label} viewBox="0 0 800 460" className={styles.mechSvg} role="img" aria-label={label}>
      <defs>
        <Kit id={u} />
        <linearGradient id={`${u}bg`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800')}
          {stop(1, 'graphite-950')}
        </linearGradient>
        {/* Materials. Each is a base and, where it helps, a texture drawn over it. */}
        <linearGradient id={`${u}m-ground`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-600')}
          {stop(1, 'graphite-800')}
        </linearGradient>
        <pattern id={`${u}t-soil`} width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="5" r="1.4" style={{ fill: 'var(--graphite-0)', opacity: 0.1 }} />
          <circle cx="15" cy="9" r="1" style={{ fill: 'var(--graphite-950)', opacity: 0.4 }} />
          <circle cx="9" cy="17" r="1.6" style={{ fill: 'var(--graphite-950)', opacity: 0.3 }} />
          <circle cx="19" cy="19" r="1" style={{ fill: 'var(--graphite-0)', opacity: 0.08 }} />
        </pattern>
        <linearGradient id={`${u}m-masonry`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-600')}
          {stop(1, 'graphite-700')}
        </linearGradient>
        <pattern id={`${u}t-brick`} width="40" height="20" patternUnits="userSpaceOnUse">
          <path
            d="M0 0H40M0 10H40M20 0V10M0 10V20M40 10V20"
            fill="none"
            style={{ stroke: 'var(--graphite-950)', strokeOpacity: 0.4 }}
            strokeWidth="1.2"
          />
          <path d="M1 1H19M21 1H39M1 11H39" fill="none" style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.07 }} />
        </pattern>
        <linearGradient id={`${u}m-plaster`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-300')}
          {stop(1, 'graphite-200')}
        </linearGradient>
        <linearGradient id={`${u}m-finish`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-300')}
          {stop(1, 'graphite-500')}
        </linearGradient>
        <linearGradient id={`${u}m-slate`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-500')}
          {stop(1, 'graphite-700')}
        </linearGradient>
        <pattern id={`${u}t-slate`} width="16" height="10" patternUnits="userSpaceOnUse">
          <path
            d="M0 5Q4 9 8 5T16 5M0 0H16"
            fill="none"
            style={{ stroke: 'var(--graphite-950)', strokeOpacity: 0.4 }}
            strokeWidth="1"
          />
        </pattern>
        <linearGradient id={`${u}m-insul`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'amber-100', 0.95)}
          {stop(1, 'amber-100', 0.75)}
        </linearGradient>
        <pattern id={`${u}t-insul`} width="14" height="14" patternUnits="userSpaceOnUse">
          <path
            d="M0 4Q3.5 0 7 4T14 4M0 11Q3.5 7 7 11T14 11"
            fill="none"
            style={{ stroke: 'var(--amber-600)', strokeOpacity: 0.45 }}
            strokeWidth="1.1"
          />
        </pattern>
        <linearGradient id={`${u}m-timber`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'amber-600')}
          {stop(1, 'amber-700')}
        </linearGradient>
        <pattern id={`${u}t-grain`} width="40" height="8" patternUnits="userSpaceOnUse">
          <path
            d="M0 3Q10 0 20 3T40 3M0 7Q10 4 20 7T40 7"
            fill="none"
            style={{ stroke: 'var(--amber-100)', strokeOpacity: 0.25 }}
            strokeWidth="1"
          />
        </pattern>
        <linearGradient id={`${u}m-steel`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'graphite-500')}
          {stop(0.35, 'graphite-100')}
          {stop(1, 'graphite-400')}
        </linearGradient>
        <linearGradient id={`${u}m-pipe`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'amber-700')}
          {stop(0.3, 'amber-500')}
          {stop(0.45, 'amber-100')}
          {stop(1, 'amber-700')}
        </linearGradient>
        <linearGradient id={`${u}m-defect`} x1="0" x2="1" y1="0" y2="1">
          {stop(0, 'red-500')}
          {stop(1, 'red-500', 0.7)}
        </linearGradient>
        <linearGradient id={`${u}m-cold`} x1="0" x2="1" y1="0" y2="0">
          {stop(0, 'petrol-300')}
          {stop(1, 'petrol-400')}
        </linearGradient>
        <linearGradient id={`${u}m-warn`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'amber-500')}
          {stop(1, 'amber-600')}
        </linearGradient>
        <linearGradient id={`${u}sky`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'petrol-900', 0.55)}
          {stop(1, 'graphite-800', 0)}
        </linearGradient>
        <linearGradient id={`${u}room`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-800', 0.9)}
          {stop(1, 'graphite-900', 0.9)}
        </linearGradient>
        <linearGradient id={`${u}shadeV`} x1="0" x2="0" y1="0" y2="1">
          {stop(0, 'graphite-950', 0.6)}
          {stop(1, 'graphite-950', 0)}
        </linearGradient>
        <filter id={`${u}stain`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        {arrows.map((t) => (
          <marker
            key={t}
            id={`${u}arr-${t}`}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto"
          >
            <path d="M0 0 L10 5 L0 10 z" fill={FLOW_COLOUR[t]} />
          </marker>
        ))}
      </defs>
      <rect width="800" height="460" fill={fill('bg')} />
      {/* The setting. Where a scene has the usual ground to the left of the wall and a floor to its right, they get a
          sky and a lit room, so the picture reads as a building and not as shapes on black. */}
      {sky && (
        <g aria-hidden="true">
          <rect x="0" y="0" width="430" height="300" fill={fill('sky')} />
          <ellipse cx="90" cy="70" rx="90" ry="22" fill="#fff" opacity="0.07" filter={`url(#${u}stain)`} />
          <ellipse cx="250" cy="120" rx="70" ry="16" fill="#fff" opacity="0.06" filter={`url(#${u}stain)`} />
          {/* The wall's footing, in the ground beneath it, so the wall does not hang in the dark. */}
          {room && (
            <>
              <rect x="326" y="372" width="108" height="88" fill={fill('m-ground')} />
              <rect x="326" y="372" width="108" height="88" fill={fill('t-soil')} />
            </>
          )}
        </g>
      )}
      {room && (
        <g aria-hidden="true">
          <rect x="430" y="0" width="370" height="300" fill={fill('room')} />
          <ellipse cx="620" cy="200" rx="230" ry="130" fill={`url(#${u}-warm)`} opacity="0.35" />
          <rect x="430" y="0" width="370" height="70" fill={fill('shadeV')} />
          <rect x="430" y="284" width="370" height="16" fill="var(--graphite-700)" />
          <rect x="430" y="284" width="370" height="2" fill="#fff" opacity="0.14" />
          <rect x="430" y="314" width="370" height="146" fill={fill('m-ground')} opacity="0.55" />
          <rect x="430" y="314" width="370" height="146" fill={fill('t-soil')} opacity="0.55" />
        </g>
      )}
      {els.map((e, i) => {
        switch (e.t) {
          case 'rect': {
            const materials: Tone[] = [
              'ground',
              'masonry',
              'plaster',
              'finish',
              'slate',
              'insul',
              'timber',
              'steel',
              'pipe',
              'defect',
              'cold',
              'warn',
            ];
            const base =
              e.tone === 'water'
                ? fill('-water')
                : materials.includes(e.tone)
                  ? fill(`m-${e.tone}`)
                  : 'var(--graphite-0)';
            const texture =
              e.tone === 'ground'
                ? fill('t-soil')
                : e.tone === 'masonry'
                  ? fill('t-brick')
                  : e.tone === 'slate'
                    ? fill('t-slate')
                    : e.tone === 'insul'
                      ? fill('t-insul')
                      : e.tone === 'timber'
                        ? fill('t-grain')
                        : null;
            const glows = e.tone === 'defect' || e.tone === 'cold';
            const slab = e.w >= e.h;
            return (
              <g key={i} opacity={e.opacity ?? 1}>
                {glows && (
                  <rect
                    x={e.x - 3}
                    y={e.y - 3}
                    width={e.w + 6}
                    height={e.h + 6}
                    rx="4"
                    fill={base}
                    opacity="0.55"
                    filter={`url(#${u}-soft)`}
                  />
                )}
                <rect x={e.x} y={e.y} width={e.w} height={e.h} rx="2" fill={base} />
                {texture && <rect x={e.x} y={e.y} width={e.w} height={e.h} rx="2" fill={texture} />}
                {e.tone === 'water' && (
                  <rect x={e.x} y={e.y} width={e.w} height={Math.min(3, e.h)} fill="#fff" opacity="0.3" />
                )}
                <rect
                  x={e.x}
                  y={e.y}
                  width={e.w}
                  height={e.h}
                  rx="2"
                  fill="none"
                  style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.14 }}
                />
                {slab ? (
                  <rect x={e.x + 2} y={e.y + 1} width={Math.max(0, e.w - 4)} height="1.5" fill="#fff" opacity="0.22" />
                ) : (
                  <rect x={e.x + 1} y={e.y + 2} width="1.5" height={Math.max(0, e.h - 4)} fill="#fff" opacity="0.18" />
                )}
              </g>
            );
          }
          case 'path': {
            const colour = FLOW_COLOUR[e.tone ?? 'water'];
            const width = e.width ?? 3;
            return (
              <g key={i}>
                {e.flow && (
                  <path
                    d={e.d}
                    fill="none"
                    strokeWidth={width + 8}
                    className={`${toneClass(e.tone)} ${styles.mechStroke}`}
                    opacity="0.28"
                    filter={`url(#${u}-soft)`}
                  />
                )}
                <path
                  d={e.d}
                  fill="none"
                  strokeWidth={width}
                  className={`${toneClass(e.tone)} ${styles.mechStroke} ${e.flow ? styles.mechFlow : ''}`}
                  markerEnd={e.flow && colour ? `url(#${u}arr-${e.tone ?? 'water'})` : undefined}
                  data-reduced={reduced}
                />
                {!e.flow && (
                  <path
                    d={e.d}
                    fill="none"
                    strokeWidth={Math.max(1, width / 4)}
                    className={styles.mechStroke}
                    style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.22 }}
                  />
                )}
              </g>
            );
          }
          case 'drops':
            return (
              <g key={i} aria-hidden="true">
                {Array.from({ length: e.n }, (_, k) => {
                  const x = e.x + ((k * 37) % Math.max(1, e.w));
                  return (
                    <g key={k} transform={`translate(${x} ${e.y})`}>
                      <g
                        className={`${styles.mechDrop} ${reduced ? styles.mechStill : ''}`}
                        style={{
                          ['--travel' as string]: `${e.h}px`,
                          animationDelay: `-${(k * 0.45) % 3}s`,
                          animationDuration: `${2.4 + (k % 3) * 0.3}s`,
                        }}
                      >
                        <use href={`#${u}-bead-shape`} />
                      </g>
                    </g>
                  );
                })}
              </g>
            );
          case 'dots':
            return (
              <g key={i} aria-hidden="true">
                {Array.from({ length: e.n }, (_, k) => {
                  const along = e.dir === 'up' || e.dir === 'down';
                  const cx = along ? e.x + ((k * 53) % Math.max(1, e.w)) : e.x + (e.dir === 'left' ? e.w : 0);
                  const cy = along ? e.y + (e.dir === 'up' ? e.h : 0) : e.y + ((k * 41) % Math.max(1, e.h));
                  const travel = e.dir === 'up' ? -e.h : e.dir === 'down' ? e.h : e.dir === 'left' ? -e.w : e.w;
                  return (
                    <Molecule
                      key={k}
                      id={u}
                      x={cx}
                      y={cy}
                      size={0.55 + (k % 3) * 0.08}
                      loop={false}
                      className={`${styles.mechDot} ${along ? styles.mechDotY : ''} ${reduced ? styles.mechStill : ''}`}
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
              <g key={i} aria-hidden="true">
                {Array.from({ length: e.n }, (_, k) => (
                  <g key={k} transform={`translate(${e.x - 2 + (k % 2) * 4} ${e.y + k * 14 + 3})`}>
                    <g
                      className={`${styles.mechCrystal} ${reduced ? styles.mechStill : ''}`}
                      style={{ animationDelay: `${k * 0.2}s` }}
                    >
                      <path
                        d={`M0 0L${(e.w + 2) * 0.45} -4.5L${e.w + 2} 0L${(e.w + 2) * 0.45} 4.5Z`}
                        style={{ fill: 'var(--graphite-0)' }}
                        opacity="0.92"
                      />
                      <path
                        d={`M${(e.w + 2) * 0.1} 0L${(e.w + 2) * 0.45} -3L${(e.w + 2) * 0.45} 0Z`}
                        fill="#fff"
                        opacity="0.8"
                      />
                    </g>
                  </g>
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
                rx="10"
                filter={`url(#${u}stain)`}
                className={`${styles.mechStain} ${e.fade ? styles.mechFade : ''}`}
                data-reduced={reduced}
              />
            );
          case 'text':
            return null;
        }
      })}
      {/* Every label is drawn last, above the moving water, so none is ever hidden by it. */}
      {els.map((e, i) =>
        e.t === 'text' ? (
          <Tag key={i} x={e.x} y={e.y} text={e.text} anchor={e.anchor} />
        ) : e.t === 'rect' && e.label ? (
          <Tag key={i} x={e.x + e.w / 2} y={e.y - 10} text={e.label} anchor="middle" small />
        ) : null,
      )}
    </svg>
  );
}

/** What the marks in the pictures mean. */
function Key() {
  return (
    <ul className={styles.mechKey} aria-label="Key to the pictures">
      <li>
        <svg width="26" height="20" viewBox="-13 -10 26 20" aria-hidden="true">
          <circle cx="-5" cy="3" r="3.4" style={{ fill: 'var(--graphite-0)' }} />
          <circle cx="5" cy="3" r="3.4" style={{ fill: 'var(--graphite-0)' }} />
          <circle cx="0" cy="-2" r="5.4" style={{ fill: 'var(--petrol-300)' }} />
        </svg>
        Water vapour: water as a gas
      </li>
      <li>
        <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true">
          <ellipse
            cx="0"
            cy="0"
            rx="5"
            ry="6"
            style={{ fill: 'var(--petrol-200)', fillOpacity: 0.3, stroke: 'var(--graphite-0)', strokeOpacity: 0.6 }}
          />
          <ellipse cx="-1.7" cy="-2.2" rx="1.5" ry="1.1" fill="#fff" opacity="0.85" />
        </svg>
        Liquid water
      </li>
      <li>
        <svg width="30" height="20" viewBox="0 0 30 20" aria-hidden="true">
          <path
            d="M2 10H22"
            fill="none"
            strokeWidth="3"
            strokeDasharray="6 4"
            strokeLinecap="round"
            style={{ stroke: 'var(--petrol-300)' }}
          />
          <path d="M20 4L28 10L20 16Z" style={{ fill: 'var(--petrol-300)' }} />
        </svg>
        Water moving (amber: heat)
      </li>
      <li>
        <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
          <rect x="2" y="7" width="20" height="6" rx="2" style={{ fill: 'var(--red-500)' }} />
        </svg>
        A defect or a barrier
      </li>
      <li>
        <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
          <rect x="3" y="4" width="18" height="12" rx="6" style={{ fill: 'var(--petrol-400)', opacity: 0.55 }} />
        </svg>
        Damp material
      </li>
    </ul>
  );
}

export function Mechanisms({ assessments }: { assessments: Assessment[] }) {
  const reduced = useReducedMotion();
  const [id, setId] = useState(MECHANISMS[0]!.id);
  const mech: Mechanism = MECHANISMS.find((m) => m.id === id) ?? MECHANISMS[0]!;
  const [on, setOn] = useState<Record<string, Record<string, boolean>>>({});
  const state = Object.fromEntries(mech.switches.map((s) => [s.id, on[mech.id]?.[s.id] ?? s.on]));
  // On a narrow screen the picture scrolls sideways. It opens with the wall and the room in view, not the empty sky.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, el.scrollWidth * 0.62 - el.clientWidth / 2);
  }, [mech.id]);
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
          <div
            ref={frame}
            className={styles.mechFrame}
            {...scrollable('The picture, scrolls sideways on a narrow screen')}
          >
            <Scene
              els={mech.scene(state)}
              label={`${mech.title}: ${mech.blurb} ${mech.switches.map((s) => `${s.label}: ${state[s.id] ? 'on' : 'off'}`).join('. ')}`}
              reduced={reduced}
            />
          </div>
          <p className={styles.scrollHint}>Drag sideways to see all of it.</p>
          <Key />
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
