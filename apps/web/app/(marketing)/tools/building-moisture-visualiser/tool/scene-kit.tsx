'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';

/**
 * Shared parts of the simple view's illustrations: a safe id for each drawing, the gradients and filters they share, and
 * the water molecule that stands for vapour. Colours are the design tokens only; depth comes from layering them with
 * opacity, light and blur, not from new colours.
 */

/** An id that is safe inside an SVG url(#…) reference, and different for each drawing on the page. */
export function useSceneId(): string {
  return 's' + useId().replace(/[^a-zA-Z0-9]/g, '');
}

/** A number between 0 and 1 that is always the same for the same inputs, so a scene looks the same every time. */
export const seeded = (i: number, k: number): number => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  // Rounded, so the server and the browser draw the very same numbers.
  return Math.round((x - Math.floor(x)) * 10000) / 10000;
};

export const stop = (offset: number, token: string, opacity = 1) => (
  <stop offset={offset} style={{ stopColor: `var(--${token})`, stopOpacity: opacity }} />
);

/** Gradients, filters and the molecule symbol every scene can use. Put once inside each scene's <defs>. */
export function Kit({ id }: { id: string }) {
  return (
    <>
      {/* Glass: a light edge on the left, a dark body, a faint light edge on the right. */}
      <linearGradient id={`${id}-glass`} x1="0" x2="1" y1="0" y2="0">
        {stop(0, 'graphite-0', 0.5)}
        {stop(0.08, 'graphite-0', 0.14)}
        {stop(0.5, 'graphite-0', 0.03)}
        {stop(0.92, 'graphite-0', 0.1)}
        {stop(1, 'graphite-0', 0.32)}
      </linearGradient>
      <linearGradient id={`${id}-water`} x1="0" x2="0" y1="0" y2="1">
        {stop(0, 'petrol-200', 0.55)}
        {stop(0.35, 'petrol-400', 0.5)}
        {stop(1, 'petrol-600', 0.7)}
      </linearGradient>
      <radialGradient id={`${id}-warm`} cx="0.5" cy="0.5" r="0.5">
        {stop(0, 'amber-500', 0.55)}
        {stop(0.5, 'amber-500', 0.16)}
        {stop(1, 'amber-500', 0)}
      </radialGradient>
      <radialGradient id={`${id}-cold`} cx="0.5" cy="0.5" r="0.5">
        {stop(0, 'petrol-300', 0.6)}
        {stop(0.5, 'petrol-400', 0.2)}
        {stop(1, 'petrol-400', 0)}
      </radialGradient>
      <radialGradient id={`${id}-oxygen`} cx="0.35" cy="0.3" r="0.8">
        {stop(0, 'petrol-100')}
        {stop(0.45, 'petrol-300')}
        {stop(1, 'petrol-500')}
      </radialGradient>
      <radialGradient id={`${id}-hydrogen`} cx="0.35" cy="0.3" r="0.8">
        {stop(0, 'graphite-0')}
        {stop(1, 'petrol-200')}
      </radialGradient>
      {/* A bead of water on a surface: a faint body, a bright rim and a highlight, with a small shadow beneath. */}
      <radialGradient id={`${id}-bead`} cx="0.38" cy="0.3" r="0.8">
        {stop(0, 'graphite-0', 0.08)}
        {stop(0.6, 'petrol-200', 0.22)}
        {stop(1, 'graphite-0', 0.55)}
      </radialGradient>
      <g id={`${id}-bead-shape`}>
        <ellipse cx="0" cy="1.5" rx="5" ry="6" fill="#000" opacity="0.28" />
        <ellipse
          cx="0"
          cy="0"
          rx="5"
          ry="6"
          fill={`url(#${id}-bead)`}
          style={{ stroke: 'var(--graphite-0)', strokeOpacity: 0.5 }}
          strokeWidth="0.7"
        />
        <ellipse cx="-1.7" cy="-2.2" rx="1.5" ry="1.1" fill="#fff" opacity="0.85" />
      </g>
      <filter id={`${id}-glow`} x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
      <filter id={`${id}-soft`} x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.5" />
      </filter>
      <filter id={`${id}-shadow`} x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#000" floodOpacity="0.45" />
      </filter>
      {/* A water molecule: one oxygen and two hydrogens at the real angle, about 104.5 degrees. */}
      <g id={`${id}-h2o`}>
        <circle cx="-10.5" cy="8" r="6.2" fill={`url(#${id}-hydrogen)`} />
        <circle cx="10.5" cy="8" r="6.2" fill={`url(#${id}-hydrogen)`} />
        <circle cx="0" cy="-2" r="10" fill={`url(#${id}-oxygen)`} />
        <ellipse cx="-3.2" cy="-5.6" rx="3.2" ry="2" fill="#fff" opacity="0.55" />
      </g>
    </>
  );
}

/** One molecule at a place and size. `loop` marks it as an animation that keeps going, so Pause can hold it. */
export function Molecule({
  id,
  x,
  y,
  size = 1,
  opacity = 1,
  className,
  style,
  loop = true,
}: {
  id: string;
  x: number;
  y: number;
  size?: number;
  opacity?: number;
  className?: string;
  style?: CSSProperties;
  loop?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`} opacity={opacity}>
      <g className={className} style={style} data-loop={loop ? '' : undefined}>
        <use href={`#${id}-h2o`} />
      </g>
    </g>
  );
}

/**
 * A painted plate behind a scene: generated artwork in the design palette, with the live parts of the scene (molecules,
 * beads, labels) drawn over it. It is a picture and carries no meaning of its own, so it is hidden from assistive
 * technology and each scene's label says what is shown. A soft shade at the top and bottom keeps labels readable.
 */
export function Plate({
  id,
  src,
  x = 0,
  y = 0,
  w = 800,
  h = 440,
  dim = 0,
}: {
  id: string;
  src: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** How much the picture is darkened, 0 to 1, so the live parts drawn over it stay clear on a light photograph. */
  dim?: number;
}) {
  return (
    <g aria-hidden="true">
      <image href={src} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid slice" />
      {dim > 0 && <rect x={x} y={y} width={w} height={h} style={{ fill: 'var(--graphite-950)', opacity: dim }} />}
      <rect x={x} y={y} width={w} height={h} fill={`url(#${id}-plateShade)`} />
    </g>
  );
}

/** The soft shade a Plate uses. Put once inside each scene's <defs>, next to <Kit>. */
export function PlateShade({ id }: { id: string }) {
  return (
    <linearGradient id={`${id}-plateShade`} x1="0" x2="0" y1="0" y2="1">
      {stop(0, 'graphite-950', 0.45)}
      {stop(0.3, 'graphite-950', 0)}
      {stop(0.75, 'graphite-950', 0)}
      {stop(1, 'graphite-950', 0.55)}
    </linearGradient>
  );
}

/** The frame every illustration is drawn in: a fixed shape, so the steps do not jump about as they change. */
export function Stage({
  label,
  children,
  viewBox = '0 0 800 440',
  cover = false,
}: {
  label: string;
  children: ReactNode;
  viewBox?: string;
  /** Fills whatever shape it is given, cropping the edges, instead of fitting inside it. Used behind other content. */
  cover?: boolean;
}) {
  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio={cover ? 'xMidYMid slice' : 'xMidYMid meet'}
      role="img"
      aria-label={label}
      style={
        cover
          ? { display: 'block', width: '100%', height: '100%' }
          : { display: 'block', width: '100%', height: 'auto' }
      }
    >
      {children}
    </svg>
  );
}
