// shhhard: a photo becomes a digital artwork under three knobs.
import { palette } from './palette.js';
import { createArt } from './art.js';
import { drawDisc } from './discs.js';
import { createKnob } from './knob.js';
import { createPace } from './pace.js';
import { PRESETS } from './presets.js';
import { findFigures, isLoading, loaded, progress, warmUp } from './finder/finder.js';
import { getReady, openPhoto } from './photo.js';
import { createSound } from './sound.js';
import { drawStart, pickStart } from './start.js';
import { STOPS } from './styles.js';
import { createWait, ownersOf } from './wait.js';

const $ = selector => document.querySelector(selector);
const frame = $('#frame'), original = $('#original'), start = $('#start'), dice = $('#dice'), save = $('#save'), file = $('#file'), measure = $('#measure');
const calm = matchMedia('(prefers-reduced-motion: reduce)'), touch = matchMedia('(pointer: coarse)');
const HOME = { style: [.65, -.66], form: [0, 0], colour: [.74, .43] }; // the look of the first artwork
const ease = t => 1 - (1 - t) ** 3, share = (now, start, ms) => Math.min(1, Math.max(0, (now - start) / ms));

/* ---------- what is on screen ---------- */
let mode = 'empty';                 // 'empty' -> 'wait' -> 'art' -> 'wait' ...
let photo = null;                   // what the artwork is made from, and what you see while holding the picture
let box = { w: 1, h: 1 };           // the picture, in CSS pixels
let cast = 1, turn = 0;             // several figures: each its own treatment (1) or all alike (0), and who gets which
let grow = 1, growing = null;       // the look growing out of the photo, 0 to 1
let left = null;                    // where the dots stood on the start screen, while the first artwork grows
const density = () => Math.min(2, devicePixelRatio || 1), pixels = (scale = 1) => [box.w, box.h].map(v => Math.round(v * density() * scale));

const sound = createSound($('#sound')), pace = createPace(), wait = createWait($('#cells'), $('#letters'));
const art = createArt($('#art'), { first: () => mode === 'empty' ? { sx: HOME.style[0], sy: -HOME.style[1], fx: 0, fy: 0 } : look(), redraw: () => render(), gone: gone => showOriginal(gone && !!photo, 'gone') });
const knobs = Object.fromEntries(Object.entries(pickStart()).map(([name, home]) => [name, createKnob($('#' + name), home, {
  ready: () => mode !== 'wait', still: () => calm.matches,
  moved: () => { byHand = true; if (growing && knobs[name].held) growing.ms = Math.min(growing.ms, performance.now() - growing.start + 120); requestFrame(); },
})]));
const each = Object.values(knobs), letGo = () => { for (const knob of each) knob.letGo(); };

/* ---------- one drawing per frame ---------- */
let asked = 0, changed = false, drew = false, sharpen = 0;
const anyHeld = () => each.some(knob => knob.held);
let thrown = false; // the die is moving the knobs: it has made its own sound, so they make none
let byHand = false; // the last to move something was a finger or a key, not the die
function requestFrame() { changed = true; asked ||= requestAnimationFrame(tick); }
function tick(now) {
  asked = 0;
  pace.frame(now, drew);
  drew = changed && mode === 'art';
  if (changed) {
    changed = false;
    let more = false;
    if (growing) {
      grow = ease(share(now, growing.start, growing.ms));
      if (grow === 1) growing = left = null; else more = true;
    }
    let gliding = false; // any knob still going on without a finger
    for (const knob of each) { const going = knob.step(now); more ||= going; gliding ||= going && !knob.held; }
    if (mode !== 'wait') for (const name in knobs) sound.move(name, knobs[name].value, now, thrown && !knobs[name].held);
    thrown &&= gliding;
    render(pace.scale);
    clearTimeout(sharpen);
    if (more) requestFrame();
    else if (pace.scale < 1 && !anyHeld()) sharpen = setTimeout(() => { if (!anyHeld()) render(); }, 120);
  }
  if (anyHeld()) asked ||= requestAnimationFrame(tick); // keep counting frames under a resting finger, without drawing
  else if (!asked) pace.rest();
}
function render(scale = 1) {
  for (const name in knobs) knobs[name].show(mode === 'wait' ? 0 : knobs[name].held ? 1 : grow, left?.[name]);
  if (mode === 'empty') drawStart(start.querySelector('canvas'), values(), pixels()[0]);
  if (mode === 'art') art.draw({ ...look(), lighter: byHand && pace.scale < 1 }, ...pixels(scale));
}
const values = () => Object.fromEntries(Object.entries(knobs).map(([name, { value }]) => [name, value]));
function look() { // the engine counts y downwards, and colour from 0 to 1
  const { style: s, form: f, colour: c } = values();
  return { wild: 1, cast, turn, sx: s[0], sy: -s[1], fx: f[0], fy: -f[1], px: (c[0] + 1) / 2, py: (1 - c[1]) / 2, grow };
}

/* ---------- sizes: the style sheet places everything, this only redraws at the new size ---------- */
let settle = 0;
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = frame;
  if (w && h && (w !== box.w || h !== box.h)) { box = { w, h }; letGo(); release(); resized(); }
}).observe(frame);
function resized() {
  wait.resize(...pixels(), density());
  render(pace.scale);
  clearTimeout(settle);
  settle = setTimeout(() => { pace.forget(); render(); fitOriginal(); drawDiscs(); }, 150);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { letGo(); release(); } pace.rest(); }); // some phones do not say that the finger is gone
(function watchDensity() { // another screen, or the browser's own zoom
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { watchDensity(); resized(); }, { once: true });
})();
function drawDiscs() { for (const [name, { element }] of Object.entries(knobs)) drawDisc(element.querySelector('canvas'), name, Math.round(element.clientWidth * density())); }

/* ---------- the photo itself, over the artwork ---------- */
const reasons = new Set(); // why the photo is showing
function showOriginal(on, reason) { reasons[on ? 'add' : 'delete'](reason); original.classList.toggle('on', reasons.size > 0); }
function fitOriginal() {
  if (!photo) return;
  [original.width, original.height] = pixels();
  const ctx = original.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, 0, 0, original.width, original.height);
}

/* ---------- opening a photo ---------- */
const CREEP = 380, FINISH = 320, FADE = 220, LEAST = 700, GROW = 1100, SETTLE = 380, LEAVE = 520; // ms
const play = draw => new Promise(done => {
  const start = performance.now();
  (function next(now) { if (draw(Math.max(0, now - start), now)) requestAnimationFrame(next); else done(); })(start);
});
const frames = draw => { pace.rest(); return play((t, now) => { pace.frame(now, false); return draw(t, now); }).then(() => pace.rest()); };
let opening = null, waiting = null; // the photo being read, and the one on screen as cells

async function open(picture) {
  opening?.stop();
  const job = opening = openPhoto(picture), current = () => job === waiting;
  let ready;
  try { ready = await job.ready; } catch { return; } // not a picture, or another one came: leave everything as it is
  if (job !== opening) return ready.photo.close();
  waiting?.stop();
  waiting = job; opening = null;

  letGo(); sound.forget();
  const old = photo, was = frame.getBoundingClientRect();
  if (mode === 'empty') { // the dots will glide from the start look to the opening one
    left = values(); start.remove();
    for (const name in knobs) knobs[name].settle(HOME[name]);
  }
  photo = ready.photo; mode = 'wait'; growing = null;
  dice.disabled = save.disabled = true;
  frame.setAttribute('aria-busy', 'true');
  frame.style.setProperty('--r', photo.width / photo.height);
  box = { w: frame.clientWidth, h: frame.clientHeight };
  showOriginal(false, 'hold'); showOriginal(false, 'wait');
  { const { colour: [x, y] } = values(); wait.start(ready.cells, ...pixels(), palette((x + 1) / 2, (1 - y) / 2), density()); }
  render();
  slideFrom(was);
  fitOriginal();
  art.expect(photo);
  if (old && !art.uses(old)) old.close();

  let found = false, drawable; // the engine reads the photo while the last cells come in and the photo fades in over them
  const lively = !calm.matches, settle = (owners, whole) => { if (owners && lively && current()) wait.settle(owners, whole); };
  const search = findFigures(ready.small, rough => settle(rough, false)).then(figures => { found = true; if (current()) { settle(ownersOf(figures), true); drawable = art.setPhoto(ready.photo, figures); } });
  let shown = 0;
  const measuring = setTimeout(() => { if (current() && isLoading()) placeMeasure(true); }, 900);
  await frames((t, now) => { // the cells split as far as the search is, quickly at first; the eye keeps moving however long it takes
    const far = progress();
    shown += ((.5 * (1 - Math.exp(-t / CREEP)) + .42 * far) - shown) * .12;
    wait.show(shown); measure.style.setProperty('--share', loaded());
    if (lively) { if (t > 260 && !wait.reading) wait.look(); wait.read(now); }
    if (!isLoading()) placeMeasure(false);
    return current() && !(found && t >= LEAST);
  });
  clearTimeout(measuring); placeMeasure(false);
  const from = shown;
  if (lively) await frames((t, now) => { wait.show(from + (1 - from) * share(t, 0, FINISH)); wait.read(now); return current() && t < SETTLE; }); // the figures stand there in letters
  if (!current()) return;

  showOriginal(true, 'wait');
  const another = () => waiting && waiting !== job;
  const reading = lively && play((t, now) => { if (t > FADE * .6) wait.leave(); if (!another()) wait.read(now); return !another() && t < FADE + LEAVE; }); // they let go while the artwork grows
  if (lively) await original.animate({ opacity: [0, 1] }, FADE).finished;
  const drawn = await drawable;
  if (!current()) return;
  waiting = null;

  mode = 'art';
  grow = calm.matches ? 1 : 0;
  if (!grow) growing = { start: performance.now(), ms: GROW };
  render();
  if (reading) { wait.uncover(); reading.then(() => { if (!another()) wait.end(); }); } else wait.end();
  showOriginal(!drawn, 'gone'); showOriginal(false, 'wait');
  dice.disabled = save.disabled = false;
  frame.removeAttribute('aria-busy');
  frame.setAttribute('aria-label', 'Change the photo');
  requestFrame();
}
function placeMeasure(on) { measure.classList.toggle('on', on); }
function slideFrom(was) { // from the old photo's shape to the new one's
  const now = frame.getBoundingClientRect();
  if (calm.matches || !now.width) return;
  frame.animate({ transform: [`translate(${was.left - now.left}px,${was.top - now.top}px) scale(${was.width / now.width},${was.height / now.height})`, 'none'] },
    { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

/* ---------- the picture: tap to choose, hold to see the photo ---------- */
let holding = 0, held = false, from = [0, 0], finger = null; // only the first finger on the picture counts
function release() { clearTimeout(holding); finger = null; showOriginal(false, 'hold'); }
frame.addEventListener('pointerdown', e => {
  if (finger !== null && !e.isPrimary) return;
  clearTimeout(holding);
  held = false; from = [e.clientX, e.clientY]; finger = e.pointerId;
  if (mode === 'art' && !e.button) holding = setTimeout(() => { if (mode === 'art') { held = true; showOriginal(true, 'hold'); } }, 220);
});
frame.addEventListener('pointermove', e => { if (e.pointerId === finger && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 12) clearTimeout(holding); });
for (const end of ['pointerup', 'pointercancel', 'pointerleave']) frame.addEventListener(end, e => { if (e.pointerId === finger) release(); });
frame.addEventListener('contextmenu', e => { if (mode === 'art' && (held || e.pointerType === 'touch')) e.preventDefault(); });
frame.addEventListener('click', e => { if (held && e.detail) held = false; else { getReady(); warmUp(); file.click(); } }); // a key press has no detail
file.addEventListener('change', () => { if (file.files[0]) open(file.files[0]); file.value = ''; });

let over = 0;
const dragging = by => { over = by ? Math.max(0, over + by) : 0; document.body.classList.toggle('over', over > 0); };
addEventListener('dragenter', e => { e.preventDefault(); getReady(); warmUp(); dragging(1); });
addEventListener('dragleave', () => dragging(-1));
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragging(0); const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/')); if (f) open(f); });
addEventListener('paste', e => { const f = e.clipboardData.files[0]; if (f) open(f); });
document.addEventListener('touchmove', e => { if (e.touches.length < 2 && (visualViewport?.scale ?? 1) <= 1.01 && e.cancelable) e.preventDefault(); }, { passive: false }); // no bounce

/* ---------- dice ---------- */
const PIPS = [[], [[11, 11]], [[7.3, 7.3], [14.7, 14.7]]];
PIPS[3] = [...PIPS[1], ...PIPS[2]]; PIPS[4] = [...PIPS[2], [14.7, 7.3], [7.3, 14.7]]; PIPS[5] = [...PIPS[1], ...PIPS[4]]; PIPS[6] = [...PIPS[4], [7.3, 11], [14.7, 11]];
const chance = Math.random, polar = (degrees, r) => [r * Math.sin(degrees * Math.PI / 180), r * Math.cos(degrees * Math.PI / 180)];
const CURATED = .5; // how often the dice brings one of the chosen combinations instead of pure chance
let bag = [];       // the chosen ones still to come: none returns until all have been out
const ROLL = {
  style: () => polar(STOPS[chance() * STOPS.length | 0] + chance() * 16 - 8, .45 + .55 * Math.sqrt(chance())),
  form: () => chance() < .55 ? [0, 0] : polar((chance() * 4 | 0) * 90 + chance() * 50 - 25, .4 + .45 * chance()), // half the time at rest; else one of its four sides
  colour: () => polar(chance() * 360, .2 + .8 * Math.sqrt(chance())),
};
let face = 5;
const showFace = () => { dice.querySelector('g').innerHTML = PIPS[face].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.25"/>`).join(''); };
showFace();
dice.addEventListener('click', () => {
  thrown = true; sound.roll();
  face = 1 + (face + (chance() * 5 | 0)) % 6; // never the same face twice
  showFace();
  if (!bag.length) bag = PRESETS.map(p => [chance(), p]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const chosen = chance() < CURATED && bag.pop();
  cast = chosen || chance() < .8 ? 1 : 0; turn = (turn + 1 + (chance() * 3 | 0)) % 4;
  for (const name in knobs) {
    const [x, y] = knobs[name].value;
    let to = chosen ? polar(...chosen[name]) : ROLL[name]();
    for (let i = 0; i < 20 && !chosen && name !== 'form' && Math.hypot(to[0] - x, to[1] - y) <= .5; i++) to = ROLL[name](); // somewhere clearly else
    knobs[name].glideTo(to, 200);
  }
  byHand = false;
});

/* ---------- save ---------- */
let saving = false;
save.addEventListener('click', async () => {
  if (saving) return;
  saving = true;
  try {
    const png = await art.save({ ...look(), grow: 1 }, ...pixels());
    if (!png) return;
    const picture = new File([png], 'shhhard.png', { type: 'image/png' });
    if (touch.matches && navigator.canShare?.({ files: [picture] })) {
      try { return await navigator.share({ files: [picture] }); } catch (e) { if (e.name === 'AbortError') return; } // closed by the person; anything else: a file
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(picture), download: picture.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000); // an iPhone asks first, and reads the file only after the answer
  } finally { saving = false; }
});

/* ---------- start: the page first, then the engine, a piece at a time ---------- */
const painted = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)));
box = { w: frame.clientWidth, h: frame.clientHeight };
drawDiscs();
render();
await painted();
art.build();
setTimeout(sound.prepare, 300);
if (!navigator.connection?.saveData) setTimeout(warmUp, 600); // the models start coming in while the person is still choosing
