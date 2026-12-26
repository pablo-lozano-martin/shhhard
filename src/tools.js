// Small helpers shared by the knob drawings.
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export const noise = (a, b) => { const z = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return z - Math.floor(z); };
/** Dither threshold, 0 to 1, of cell i, j. */
export const dither = (i, j) => (BAYER[(j & 3) * 4 + (i & 3)] + .5) / 16;
