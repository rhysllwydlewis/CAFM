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

/** Surface relative humidity to colour: calm green below 60 %, amber toward the 80 % screening level, red at saturation. */
export function humidityColour(rh: number): string {
  if (rh <= 60) return 'var(--green-500)';
  if (rh <= 80) return mix('--green-500', '--amber-500', (rh - 60) / 20);
  if (rh <= 100) return mix('--amber-500', '--red-500', (rh - 80) / 20);
  return 'var(--red-500)';
}
