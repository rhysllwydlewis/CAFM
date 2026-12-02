/**
 * Colour scales built from the design tokens only, so the tool follows the site's theme. Cold is petrol, warm is amber
 * and red. A colour is a reading of the number beside it and never carries meaning on its own.
 */
const mix = (a: string, b: string, p: number) =>
  `color-mix(in srgb, var(${a}) ${Math.round((1 - p) * 100)}%, var(${b}))`;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Temperature to colour: petrol at the cold end, through amber, to red at the warm end. */
export function temperatureColour(t: number, min = 5, max = 24): string {
  const p = clamp01((t - min) / (max - min));
  return p < 0.5 ? mix('--petrol-400', '--amber-500', p * 2) : mix('--amber-500', '--red-500', (p - 0.5) * 2);
}

/**
 * Surface relative humidity to colour, following the screening level the user has chosen: calm green well below it, amber
 * as it is approached, red from the level up to saturation. 20 points below the level is where amber begins.
 */
export function humidityColour(rh: number, threshold = 80): string {
  const lo = Math.max(0, threshold - 20);
  if (rh <= lo) return 'var(--green-500)';
  if (rh <= threshold) return mix('--green-500', '--amber-500', (rh - lo) / Math.max(1, threshold - lo));
  if (rh < 100) return mix('--amber-500', '--red-500', (rh - threshold) / Math.max(1, 100 - threshold));
  return 'var(--red-500)';
}

/**
 * Colour for a meter reading on the wall map. Readings are compared with each other: lowest to highest on that scale,
 * wall and visit. Only where a quantity has a published screening level (timber moisture content, in-situ humidity under
 * a floor finish) are colours split at that level instead. There are no dry, damp and wet bands.
 */
export function readingColour(value: number, min: number, max: number, screening: number | null = null): string {
  if (screening !== null) return value >= screening ? 'var(--red-500)' : 'var(--green-500)';
  const p = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0.5;
  return p < 0.5 ? mix('--petrol-300', '--amber-500', p * 2) : mix('--amber-500', '--red-500', (p - 0.5) * 2);
}
