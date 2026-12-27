// What the knobs sound like: small notches as a dot travels, each sector of the style knob in its own material, a note for each
// colour, a little air that rises with the speed, and one knock for a throw of the die. All of it is worked out here, once; there are
// no files to load.
import { sectorAt } from './styles.js';

const LEVEL = .5;                                            // everything goes through this one
const PAN = { style: -.35, form: 0, colour: .35 };           // each knob sounds from where it is
const NOTCH = { style: .075, form: .07, colour: .115 };      // how far a dot goes from one notch to the next
const RATE = 44100, TAU = 2 * Math.PI, REST = 12000;         // ms without moving until the audio is put to sleep
const random = Math.random, noise = () => random() * 2 - 1, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const scale = k => 2 ** ((12 * Math.floor(k / 5) + [0, 2, 4, 7, 9][k % 5]) / 12); // pentatonic: any two notes go together
const angleOf = (x, y) => (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;

/* ---------- the notches, as short recordings ---------- */
function record(seconds, sample) {
  const n = Math.round(seconds * RATE), buffer = new AudioBuffer({ length: n, sampleRate: RATE }), data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = sample(i / RATE, i) * Math.min(1, i / 12, (n - i) / 200);
  return buffer;
}
const ring = parts => s => parts.reduce((v, [pitch, loud, fade]) => v + loud * Math.sin(TAU * pitch * s) * Math.exp(-s / fade), 0);
function band(pitch, sharp) { // lets through what is around one pitch
  const w = 2 * Math.sin(Math.PI * pitch / RATE); let a = 0, b = 0;
  return x => { a += w * b; b += w * (x - a - b / sharp); return b; };
}
const click = (pitch, loud, at = 0) => { const pass = band(pitch, 1.6); return s => s < at ? 0 : loud * pass(noise()) * Math.exp((at - s) / .0022); };
const both = (...sounds) => (s, i) => sounds.reduce((v, sound) => v + sound(s, i), 0);
const NOTCHES = { // dry and short: they end before the next one comes
  words: () => record(.03, both(click(3600, 1.1), ring([[1720, .33, .006], [2650, .22, .004], [410, .38, .008]]))),
  solid: () => record(.045, both(click(1800, .5), ring([[330, .8, .011], [655, .5, .008], [1290, .24, .005]]))),
  strokes() {
    const pass = band(1500 + random() * 1900, 2.2), long = .018 + random() * .01;
    return record(long, both(s => 1.2 * pass(noise()) * Math.sin(Math.PI * s / long) ** .7, ring([[240, .35, .008]])));
  },
  grain: () => record(.03, both(...Array.from({ length: 3 }, () => click(2200 + random() * 4200, .6 + random() * .7, random() * .014)), ring([[280, .4, .008]]))),
  blocks() { let v = 0; return record(.028, both((s, i) => { if (i % 7 === 0) v = .32 * Math.sign(Math.sin(TAU * 740 * s)) * Math.exp(-s / .009); return v; }, click(2600, .4))); },
  form: () => record(.04, both(s => .85 * Math.sin(TAU * (255 * s + 1200 * s * s)) * Math.exp(-s / .01), click(2100, .5))),
  colour: () => record(.09, both(ring([[587, .65, .022], [1620, .13, .01], [3170, .03, .005]]), click(5200, .2))),
  die: () => record(.04, both(ring([[470, .75, .0065], [1180, .4, .004], [2300, .14, .0022]]), click(2900, .25))), // a small die on wood
};
NOTCHES.tiles = NOTCHES.blocks;
function air() { // softer than white noise, its end blended into its beginning
  const n = 2 * RATE, over = RATE / 5; let a = 0, b = 0, c = 0;
  const all = Float32Array.from({ length: n + over }, () => { const w = noise(); a = .997 * a + .03 * w; b = .963 * b + .08 * w; c = .57 * c + .3 * w; return a + b + c; });
  for (let i = 0; i < over; i++) { const u = i / over; all[i] = all[i] * Math.sqrt(u) + all[n + i] * Math.sqrt(1 - u); }
  const buffer = new AudioBuffer({ length: n, sampleRate: RATE });
  buffer.copyToChannel(all.subarray(0, n), 0);
  return buffer;
}

/** The sound of the knobs and its switch. The switch is remembered. */
export function createSound(button) {
  const notches = {}, pause = () => new Promise(done => setTimeout(done, 30));
  let on = true, audio = null, preparing = null, out, wind, die = null, last = {}, hush = 0, sleep = 0;
  try { on = localStorage.getItem('sound') !== 'off'; } catch { /* no storage: on */ }
  const show = () => button.setAttribute('aria-pressed', on);

  async function build() { // a little at a time, so that the page never stands still
    for (const name in NOTCHES) { notches[name] = [0, 1, 2].map(NOTCHES[name]); await pause(); }
    const breath = air();
    await pause();
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // on an iPhone: the person's music goes on, and the silent switch counts
    const context = new AudioContext({ latencyHint: 'interactive' });
    await pause();
    const master = new GainNode(context, { gain: LEVEL });
    master.connect(context.destination);
    out = Object.fromEntries(Object.entries(PAN).map(([name, pan]) => { const p = new StereoPannerNode(context, { pan }); p.connect(master); return [name, p]; }));
    const source = new AudioBufferSourceNode(context, { buffer: breath, loop: true });
    wind = { gain: new GainNode(context, { gain: 0 }), tone: new BiquadFilterNode(context, { type: 'lowpass', frequency: 260, Q: .4 }) };
    source.connect(wind.tone).connect(new BiquadFilterNode(context, { type: 'highpass', frequency: 220 })).connect(wind.gain).connect(master);
    source.start();
    audio = context;
  }
  const prepare = () => on && (preparing ||= build().catch(() => {})); // no audio here: stay silent
  /** Browsers only let a page sound from a touch or a key, so each of them passes through here. */
  function wake() {
    if (!on) return;
    prepare();
    if (!audio) return;
    if (audio.state !== 'running') audio.resume().catch(() => {});
    rest();
  }
  const rest = () => { clearTimeout(sleep); sleep = setTimeout(() => audio.suspend(), REST); };
  function blow(force) { // the air follows a tenth of a second behind
    const now = audio.currentTime;
    wind.gain.gain.setTargetAtTime(.03 * force ** 1.15, now, .1);
    wind.tone.frequency.setTargetAtTime(260 + 2300 * force ** 1.2, now, .1);
  }
  function play(name, notch, speed, loud, after) {
    const list = notches[notch], source = new AudioBufferSourceNode(audio, { buffer: list[random() * list.length | 0], playbackRate: speed });
    const gain = new GainNode(audio, { gain: loud });
    source.connect(gain).connect(out[name]);
    source.start(audio.currentTime + after);
    return { source, gain };
  }
  function knock() { // one die at a time: the one still sounding fades out in a few ms, then the new one lands
    const now = audio.currentTime;
    if (die) { die.gain.gain.setTargetAtTime(0, now, .0015); die.source.stop(now + .008); }
    die = play('form', 'die', .94 + .12 * random(), .11 * (.9 + .2 * random()), die ? .008 : 0); // from the middle, like the form knob
  }
  function notch(name, x, y, fast, after) {
    const loud = (.085 + .045 * fast ** .8) * (.85 + .3 * random()), reach = Math.hypot(x, y), angle = angleOf(x, y);
    if (name === 'style') play(name, reach < .25 ? 'solid' : sectorAt(angle).ground || 'words', .95 + .12 * random(), loud, after);
    if (name === 'form') play(name, 'form', (150 + 210 * reach) / 255, loud, after);
    if (name === 'colour') play(name, 'colour', scale(Math.round((angle + 60) % 360 / 36)), loud, after);
  }

  button.addEventListener('click', () => {
    on = !on; show();
    try { localStorage.setItem('sound', on ? 'on' : 'off'); } catch { /* not remembered */ }
    if (on) prepare().then(() => { if (!on || !audio) return; wake(); play('colour', 'colour', scale(5), .12, .05); }); else audio?.suspend();
  });
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, e => { if (!button.contains(e.target)) wake(); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio?.suspend(); });
  show();

  return {
    /** Opening the audio takes a moment: better before the first touch than during it. */
    prepare,
    /** The die has been thrown. Audio that was asleep gets a moment to wake; later than that, the knock would be out of place. */
    roll() {
      if (!on || !audio) return;
      if (audio.state === 'running') return knock();
      const asked = performance.now();
      audio.resume().then(() => { if (on && audio.state === 'running' && performance.now() - asked < 150) knock(); }).catch(() => {});
    },
    /** A dot is here now. A silent one is only remembered, so that the next drag starts from where it is. */
    move(name, [x, y], now, silent) {
      const was = last[name], here = last[name] = { x, y, now, gone: was?.gone || 0 };
      const far = was ? Math.hypot(x - was.x, y - was.y) : 0;
      if (!far || silent || !on || audio?.state !== 'running') return;
      const fast = clamp(far / clamp(now - was.now, 8, 34) * 1000 / 2.6);
      here.gone += far;
      const count = Math.floor(here.gone / NOTCH[name]), few = Math.min(3, count); // a quick hand passes several in one frame
      here.gone -= count * NOTCH[name];
      for (let i = 1; i <= few; i++) notch(name, was.x + (x - was.x) * i / few, was.y + (y - was.y) * i / few, fast, .016 * (i - 1) / few);
      blow(fast);
      clearTimeout(hush); hush = setTimeout(() => blow(0), 70);
      rest();
    },
    /** The dots are about to be put somewhere else, without travelling. */
    forget() { last = {}; },
  };
}
