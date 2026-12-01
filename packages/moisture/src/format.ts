/** Number formatting for the readouts. One decimal place unless the quantity needs more: no false precision. */
export const fixed = (n: number, digits = 1): string => (Number.isFinite(n) ? n.toFixed(digits) : '–');
export const temp = (n: number): string => `${fixed(n, 1)} °C`;
export const percent = (n: number, digits = 0): string => `${fixed(n, digits)} %`;
