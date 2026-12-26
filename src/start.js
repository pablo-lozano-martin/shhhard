// The picture before there is a photo: flat paper, and one ink that gathers in a corner, far from the upload symbol. The symbol itself is
// in index.html, on top and always the same, so whatever the knobs do only the ground answers.
import { palette } from './palette.js';
import { GROUNDS, sectorAt } from './styles.js';
import { dither, noise, smooth } from './tools.js';

/** The start looks: one ink and one small detail each. Everything else is the same. */
export const STARTS = [
  { style: [.58, -.62], form: [0, 0], colour: [.74, .43] },  // torn strokes, pink
  { style: [0, .85], form: [0, 0], colour: [.74, -.43] },    // letters, cobalt
  { style: [-.29, -.8], form: [0, 0], colour: [0, .86] },    // grain, red
  { style: [.36, -.77], form: [0, 0], colour: [-.74, .43] }, // torn strokes, marigold
];

/** One of them, never the one from the last visit. */
export function pickStart() {
  let last = -1;
  try { last = +(localStorage.getItem('start') ?? -1); } catch {}
  const others = STARTS.map((_, i) => i).filter(i => i !== last), next = others[Math.random() * others.length | 0];
  try { localStorage.setItem('start', next); } catch {}
  return STARTS[next];
}

const CELLS = 144; // across the picture

/** The ground for the three knobs' values: style is the material, colour the ink, form the shape of the cells. */
export function drawStart(canvas, { style, form, colour }, size) {
  const ctx = canvas.getContext('2d'), cell = size / CELLS, { paper, loud } = palette((colour[0] + 1) / 2, (1 - colour[1]) / 2);
  const angle = (Math.atan2(style[0], style[1]) * 180 / Math.PI + 360) % 360, amount = smooth(.05, .7, Math.hypot(...style));
  const [right, up, left, down] = [form[0], form[1], -form[0], -form[1]].map(v => Math.max(0, v));
  canvas.width = canvas.height = size;
  ctx.fillStyle = paper; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = loud; ctx.font = `700 ${cell * 3}px Menlo,monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = Math.ceil(cell * (1 - .45 * left)), h = Math.ceil(cell * (1 - .45 * left - .5 * down)); // form: smaller cells, or flatter ones
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const { letters, ground, step = 1 } = sectorAt(angle + 14 * (noise(i >> 2, j >> 2) - .5)); // neighbouring materials mix where they meet
    const at = n => (n - n % step + step / 2) / CELLS * 2 - 1;
    const u = at(i) + right * .3 * (noise(j >> 1, 5) - .5), v = -at(j) - up * .3 * noise(i >> 1, 6); // form: rows pulled sideways, columns pulled up
    const edge = smooth(.52, 1.06, (u - v) / 2) * amount; // the lower right corner; the symbol ends at .22, and the pulls above never reach it
    if (!edge) continue;
    const x = Math.round(i * cell), y = Math.round(j * cell);
    if (!letters) { if (GROUNDS[ground]({ i, j, u, v, edge, dither: dither(i, j) })) ctx.fillRect(x, y, w, h); }
    else if (i % 2 === 0 && j % 4 === 0 && noise(i >> 3, j) * .8 + noise(i, j) * .2 < edge * 1.2) ctx.fillText(letters[noise(j, i) * letters.length | 0], x + cell, y + cell * 2);
  }
}
