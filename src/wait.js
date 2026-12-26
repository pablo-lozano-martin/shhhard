// The wait, while the photo is searched for figures. Two layers:
//   cells    the photo as cells that keep splitting; how far they are split is how far the search is.
//   reading  the machine's eye: a patch of ink and letters that jumps from detail to detail, as eyes do. Once it knows where the figures are
//            it stays on them and letters gather there, each figure in its own ink. When the outline is known they fill up for a moment, and let go.
import { noise, smooth } from './tools.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+=*', FONT = '700 1px Menlo,ui-monospace,monospace';
const STEP = 1000 / 24, REST = 480, JUMP = 280; // ms: between two drawings of the letters; an eye's stay in one place; and its way to the next

export function createWait(under, over) {
  const ctx = under.getContext('2d'), ink = over.getContext('2d');
  let cells = null, next = 0, shown = 0;

  /* ---------- cells: they cover the ones they came from, so each frame only adds the new ones ---------- */
  const paint = () => {
    const { data, fields, splits, w, h } = cells, across = under.width / w, down = under.height / h, until = splits ** shown - 1 + 1e-3;
    for (; next < data.length && data[next + 3] <= until; next += fields) {
      const x = Math.round(data[next] * across), y = Math.round(data[next + 1] * down), s = data[next + 2];
      ctx.fillStyle = `rgb(${data[next + 4]},${data[next + 5]},${data[next + 6]})`;
      ctx.fillRect(x, y, Math.round((data[next] + s) * across) - x, Math.round((data[next + 1] + s) * down) - y);
    }
  };

  /* ---------- reading ---------- */
  let grid = null, colours = null, eye = null, who = null, mood = '', drawn = 0, since = 0;
  // the grid: how lit each letter's place is now, its tone in the photo, and the places worth looking at
  const layOut = (w, h, density) => {
    const size = Math.max(7, Math.min(11, Math.max(w, h) / density / 78)) * density, cols = Math.round(w / size), rows = Math.round(h / size / 1.25);
    const old = grid; grid = { cols, rows, lit: new Float32Array(cols * rows), tone: new Float32Array(cols * rows), last: new Int32Array(cols * rows).fill(-1), spots: [] };
    const { data, fields } = cells, busy = new Float32Array(144);
    for (let k = 0; k < data.length; k += fields) { // later cells are smaller and lie on top
      const l = (data[k + 4] * .3 + data[k + 5] * .59 + data[k + 6] * .11) / 255, s = data[k + 2];
      const x0 = Math.floor(data[k] / cells.w * cols), x1 = Math.ceil((data[k] + s) / cells.w * cols), y0 = Math.floor(data[k + 1] / cells.h * rows), y1 = Math.ceil((data[k + 1] + s) / cells.h * rows);
      for (let y = y0; y < Math.min(rows, y1); y++) for (let x = x0; x < Math.min(cols, x1); x++) grid.tone[y * cols + x] = l;
      busy[Math.min(11, data[k + 1] / cells.h * 12 | 0) * 12 + Math.min(11, data[k] / cells.w * 12 | 0)]++;
    }
    const sorted = [...grid.tone].sort((a, b) => a - b), low = sorted[sorted.length * .1 | 0], high = sorted[sorted.length * .9 | 0];
    grid.tone.forEach((l, i) => grid.tone[i] = (l - low) / (high - low || 1)); // a dark photo is read as well as a light one
    grid.spots = [...busy].map((n, i) => [n * (1 - .3 * Math.hypot(i % 12 - 5.5, (i / 12 | 0) - 5.5) / 5.5), (i % 12 + .5) / 12, ((i / 12 | 0) + .5) / 12]).sort((a, b) => b[0] - a[0]).slice(0, 16);
    if (old && old.cols === cols && old.rows === rows) grid.lit = old.lit;
    over.width = w; over.height = h;
    ink.font = FONT.replace('1px', (h / rows * .82).toFixed(1) + 'px'); ink.textAlign = 'center'; ink.textBaseline = 'middle';
  };
  const nextSpot = (x, y) => { // a detailed place, not where it is already
    if (who) for (let k = 0; k < 40; k++) { // on a figure, once they are known: anywhere but near
      const i = Math.random() * who.length | 0, s = [(i % grid.cols + .5) / grid.cols, ((i / grid.cols | 0) + .5) / grid.rows];
      if (who[i] && Math.hypot(s[0] - x, s[1] - y) > (k < 25 ? .2 : 0)) return s;
    }
    const far = grid.spots.filter(s => Math.hypot(s[1] - x, s[2] - y) > .22), from = far.length ? far : grid.spots, s = from[Math.random() ** 1.5 * from.length | 0];
    return [s[1], s[2]];
  };
  const look = now => {
    if (now - eye.at > REST + JUMP) { eye.from = eye.to; eye.to = nextSpot(...eye.to); eye.at = now; }
    const t = Math.min(1, (now - eye.at) / JUMP), k = 1 - (1 - t) ** 4;
    return eye.from.map((v, i) => v + (eye.to[i] - v) * k);
  };
  const read = now => {
    const { cols, rows, lit, tone, last } = grid, cw = over.width / cols, ch = over.height / rows, wide = over.width / over.height;
    const [ex, ey] = look(now), beat = now / 1000, age = now - since;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, u = (x + .5) / cols, v = (y + .5) / rows, grain = noise(x + 3, y + 7), owner = who ? who[i] : 0;
      let goal = 0;
      if (mood === 'eye' || mood === 'figures') {
        const d = Math.hypot((u - ex) * Math.max(1, wide), (v - ey) * Math.max(1, 1 / wide));
        goal = 1 - smooth(.07, .25, d + .1 * (noise(x >> 2, y >> 1) - .5) + .02 * Math.sin(beat * 3 + y));
        if (mood === 'figures') goal = owner ? Math.max(goal, .2 + .3 * shown * noise(x >> 1, y) + .16 * noise(x >> 3, (y >> 2) + Math.floor(beat * 1.5))) : goal * .5; // sparse, more as the search goes on
      } else if (mood === 'whole') goal = owner && age > grain * 160 ? 1 : 0;
      lit[i] += (goal - lit[i]) * (goal > lit[i] ? .5 : mood === 'leaving' ? .3 : .13); // comes at once, fades slowly: the eye leaves a trail
      const on = lit[i] > .16 + grain * .62;
      // what this place shows: nothing, or a colour and a letter that changes now and then
      const dark = tone[i] < .34, letter = tone[i] < .72 && grain < .8, key = !on ? 0 : 1 + owner * 1000 + (dark ? 500 : 0) + (letter ? 1 + (noise(x + Math.floor(beat * (mood === 'whole' ? 1.6 : 4) + grain * 9), y) * LETTERS.length | 0) : 0);
      if (key === last[i]) continue;
      last[i] = key;
      const X = Math.round(x * cw), Y = Math.round(y * ch), W = Math.round((x + 1) * cw) - X, H = Math.round((y + 1) * ch) - Y;
      if (!on) { ink.clearRect(X, Y, W, H); continue; }
      const own = owner && mood !== 'eye' ? colours.figures[(owner - 1) % colours.figures.length] : colours.paper;
      ink.fillStyle = dark ? colours.ink : own; ink.fillRect(X, Y, W, H);
      if (letter) { ink.fillStyle = dark ? own : colours.ink; ink.fillText(LETTERS[(key - 2) % 500 % LETTERS.length], X + W / 2, Y + H / 2 + H * .04); }
    }
  };
  /** whose: { who, w, h }, a number for each place, 0 for nobody. */
  const claim = ({ who: from, w, h }) => { who = new Uint8Array(grid.cols * grid.rows).map((_, i) => from[((i / grid.cols | 0) + .5) / grid.rows * h | 0 ? (((i / grid.cols | 0) + .5) / grid.rows * h | 0) * w + ((i % grid.cols + .5) / grid.cols * w | 0) : (i % grid.cols + .5) / grid.cols * w | 0]); grid.last.fill(-1); };
  const turnTo = (name, now = performance.now()) => { if (mood !== name) { mood = name; since = now; } };
  let whose = null;

  return {
    /** palette: { ink, paper, loud, second }. density: canvas pixels per CSS pixel. */
    start(newCells, w, h, palette, density) {
      cells = newCells; shown = 0; whose = who = null; grid = null;
      colours = { ink: palette.ink, paper: palette.paper, figures: [palette.loud, palette.paper, palette.second, palette.loud] };
      this.resize(w, h, density);
      eye = { from: [.5, .5], to: nextSpot(.5, .5), at: performance.now() }; mood = ''; drawn = 0;
      under.classList.add('on'); over.classList.add('on');
    },
    resize(w, h, density) {
      if (!cells) return;
      under.width = w; under.height = h; next = 0; paint();
      layOut(w, h, density); if (whose) claim(whose);
    },
    /** 0: the first big cells. 1: all of them. */
    show(share) { if (cells) { shown = Math.max(shown, share); paint(); } },
    /** Once per frame. */
    read(now) { if (cells && mood && now - drawn >= STEP - 4) { drawn = now; read(now); } },
    look() { if (!mood) turnTo('eye'); },
    get reading() { return !!mood; },
    /** The figures are roughly here; or, when whole, exactly here. */
    settle(figures, whole) {
      if (!cells) return;
      const old = who;
      claim(figures);
      if (old) { // the same figure keeps its ink
        const both = new Map(); who.forEach((a, i) => { if (a && old[i]) both.set(a * 8 + old[i], (both.get(a * 8 + old[i]) || 0) + 1); });
        const to = {}, taken = new Set();
        for (const [key] of [...both].sort((a, b) => b[1] - a[1])) { const a = key >> 3, b = key & 7; if (!to[a] && !taken.has(b)) { to[a] = b; taken.add(b); } }
        for (let a = 1; a < 5; a++) if (!to[a]) { to[a] = [1, 2, 3, 4].find(b => !taken.has(b)); taken.add(to[a]); }
        figures = { ...figures, who: figures.who.map(a => a && to[a]) };
        claim(figures);
      }
      whose = figures; turnTo(whole ? 'whole' : 'figures');
    },
    leave() { turnTo('leaving'); },
    /** The cells go; the letters may stay a little longer. */
    uncover() { under.classList.remove('on'); under.width = under.height = 1; },
    end() { this.uncover(); cells = grid = who = whose = null; mood = ''; over.classList.remove('on'); over.width = over.height = 1; },
  };
}
/** What findFigures found, as wait.settle takes it: whose each place is. */
export function ownersOf({ mask, figures }) {
  if (!mask) return null;
  const W = 160, w = mask.width >= mask.height ? W : Math.round(W * mask.width / mask.height), h = Math.max(1, Math.round(w * mask.height / mask.width)), who = new Uint8Array(w * h);
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(mask, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < who.length; i++) if (px[i * 4] > 110) {
    who[i] = 1;
    if (figures) { const at = (((i / w | 0) + .5) / h * figures.height | 0) * figures.width + ((i % w + .5) / w * figures.width | 0); let top = 0; for (let k = 0; k < figures.count; k++) if (figures.data[at * 4 + k] > top) { top = figures.data[at * 4 + k]; who[i] = k + 1; } }
  }
  return { who, w, h };
}
