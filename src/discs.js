// The drawings on the three knobs. Each is made once per size and kept.

import { palette } from './palette.js';
import { sectorAt } from './styles.js';
import { dither, noise, smooth } from './tools.js';

const INK = '#121113', PAPER = '#f3ecdc';
const kept = new Map();

/** Puts a drawing ('style', 'form' or 'colour') on a knob's canvas, size device pixels across. */
export function drawDisc(canvas, name, size) {
  const key = name === 'colour' ? name : name + size;
  if (canvas.dataset.key === key) return;
  if (!kept.has(key)) kept.set(key, DRAW[name](size));
  const picture = kept.get(key);
  canvas.width = canvas.height = picture.width;
  canvas.getContext('2d').drawImage(picture, 0, 0);
  canvas.dataset.key = key;
}
const square = size => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; return [canvas, canvas.getContext('2d')]; };

const DRAW = {
  // What each sector looks like is data, in styles.js.
  style(size) {
    const [canvas, ctx] = square(size), [big, pen] = square(size * 2), n = size * 2, R = n / 2, CELLS = 40, ROWS = CELLS * 3, cell = n / CELLS, row = cell / 3;
    const angleOf = (u, v) => (Math.atan2(u, v) * 180 / Math.PI + 360) % 360;
    const inked = (i, k) => { // cell column i, and k in thirds of a cell down
      const j = k / 3 | 0, u = (i + .5) * cell / R - 1, v = 1 - (j + .5) * cell / R, angle = angleOf(u, v), r = Math.hypot(u, v);
      return r > .16 && !!sectorAt(angle)?.ink?.({ i, j, u, v, y: 1 - (k + .5) * row / R, angle, r, dither: dither(i, j), on: smooth(.14, .42, r) });
    };
    const map = new Uint8Array(CELLS * ROWS); // one answer per cell and third, then spread over the pixels
    for (let k = 0; k < ROWS; k++) for (let i = 0; i < CELLS; i++) map[k * CELLS + i] = inked(i, k);
    const image = pen.createImageData(n, n), px = new Uint32Array(image.data.buffer), INK32 = 0xff131112, PAPER32 = 0xffdcecf3; // the same two colours, as bytes
    for (let y = 0; y < n; y++) { const k = (y / row | 0) * CELLS; for (let x = 0; x < n; x++) px[y * n + x] = map[k + (x / cell | 0)] ? INK32 : PAPER32; }
    pen.putImageData(image, 0, 0);
    pen.fillStyle = INK; pen.font = `700 ${cell * 3.1}px Menlo,monospace`; pen.textAlign = 'center'; pen.textBaseline = 'middle';
    for (let j = 0; (j + .75) * 2.75 < CELLS; j++) for (let i = 0; i < CELLS / 2; i++) {
      const x = (i + .5) * cell * 2, y = (j + .75) * cell * 2.75, u = x / R - 1, v = 1 - y / R, r = Math.hypot(u, v), letters = r > .2 && r < .99 && sectorAt(angleOf(u, v))?.letters;
      if (letters) pen.fillText(letters[(i * 5 + j * 3) % letters.length], x, y);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, size, size);
    return canvas;
  },

  // Quiet dots in the middle; up: columns pulled out; right: dipped in ink; down: lines round a shape; left: drips.
  form(size) {
    const [canvas, ctx] = square(size), CELLS = 40, cell = size / CELLS;
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = INK;
    for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
      const u = (i + .5) / CELLS * 2 - 1, v = 1 - (j + .5) / CELLS * 2, r = Math.hypot(u, v), out = Math.max(Math.abs(u), Math.abs(v));
      if (r > 1.1 || (v > .2 && v > Math.abs(u) * 1.15)) continue; // the columns have the top
      const calm = i % 3 === 1 && j % 3 === 1;
      let on;
      if (u > Math.abs(v)) on = u > .56 + .09 * Math.sin(v * 6 + .5) + .16 * (dither(i, j) - .5) || (calm && r > .12);
      else if (-u > Math.abs(v)) on = u < -.3 && (v > .12 || v > [.1, -.5, -.02, .02, -.28, .06, -.12, -.62, 0][Math.floor((i - 1) / 2)] || (v > -.02 && i % 4 < 2)) || (calm && r > .12 && u > -.3);
      else on = out > .36 ? [8, 9, 13, 17].includes(Math.round(out * CELLS / 2 - .5)) : calm && r > .12;
      if (on) { const x = Math.round(i * cell), y = Math.round(j * cell); ctx.fillRect(x, y, Math.round((i + 1) * cell) - x, Math.round((j + 1) * cell) - y); }
    }
    const w = size / 40;
    for (let i = 0; i < 40; i++) {
      const u = (i + .5) / 20 - 1, from = Math.max(.2, Math.abs(u) * 1.15);
      if (from > .8) continue;
      const to = from + (1.02 - from) * (.3 + .75 * noise(i >> (noise(i, 9) > .6 ? 1 : 0), 3)), solid = from + (to - from) * (.4 + .35 * noise(i, 5));
      for (let j = 0; j < 20; j++) {
        const v = 1 - (j + .5) / 20, k = (v - solid) / (to - solid);
        if (v < from || v > to) continue;
        if (k < 0) ctx.fillRect(i * w, j * w, noise(i, 1) > .3 ? w + .5 : w * .6, w + .5);
        else if (noise(i, j) > k * .9) ctx.fillRect(i * w + w * .2, j * w + w * .2, w * .55, w * .55);
      }
    }
    return canvas;
  },

  // The six inks, dithered into paper towards the middle. Always 40 dots across; the style sheet makes them bigger.
  colour() {
    const N = 40, [canvas, ctx] = square(N), SIXTH = Math.PI / 3, inks = new Map();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + .5) / N * 2 - 1, v = 1 - (j + .5) / N * 2, edge = dither(i + 2, (j >> 2) + j);
      const ink = Math.round((Math.atan2(u, v) + (edge - .5) * .42) / SIXTH);
      if (!inks.has(ink)) inks.set(ink, palette((Math.sin(ink * SIXTH) * .95 + 1) / 2, (1 - Math.cos(ink * SIXTH) * .95) / 2));
      ctx.fillStyle = smooth(.12, .62, Math.hypot(u, v)) > dither(i, j) ? inks.get(ink).loud : inks.get(ink).paper;
      ctx.fillRect(i, j, 1, 1);
    }
    return canvas;
  },
};
