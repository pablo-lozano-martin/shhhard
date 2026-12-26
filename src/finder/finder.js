// Finds the figures in a photo, in the browser: finder-worker.js does the work and stays, so that its models load only once.
import finderUrl from './finder-worker.js?worker&url';

// Safari from version 27 on (seen in 27.2) sometimes closes the page when several threads run code it is still compiling: there, one. Slower, but it stays.
// And if any browser goes away in the middle of a search, the next visit uses one as well.
const HURT = 'finder-hurt', keep = (name, value) => { try { if (value == null) localStorage.removeItem(name); else localStorage.setItem(name, value); } catch {} }, kept = name => { try { return localStorage.getItem(name); } catch { return null; } };
if (kept(HURT) === 'searching') keep(HURT, 'yes');
function threads() {
  const safari = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent) && +(navigator.userAgent.match(/Version\/(\d+)/)?.[1] ?? 99);
  return safari >= 27 || kept(HURT) === 'yes' ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
}
addEventListener('pagehide', () => { if (kept(HURT) === 'searching') keep(HURT, null); }); // leaving is not being closed

const NONE = { mask: null, figures: null }, STALLED = 25000;
let worker = null, loading = 0, up = false, broken = false, job = null, next = 0;
let took = [600, 2600];                  // ms the two looks took last time, for the estimate
try { took = JSON.parse(kept('looks')) || took; } catch {}

/** Starts loading the models, if they are not there yet. */
export function warmUp() {
  if (worker || broken) return;
  try { worker = new Worker(`${finderUrl}${finderUrl.includes('?') ? '&' : '?'}threads=${threads()}`, { type: 'module' }); } catch { broken = true; return; }
  worker.onerror = () => fail();
  worker.onmessage = ({ data }) => {
    if (data.what === 'loading') loading = data.share;
    if (data.what === 'ready') up = true;
    if (data.what === 'broken') return fail();
    if (!job) return;
    job.watch();
    if (data.id !== job.id) return;
    const now = performance.now();
    if (data.what === 'looking') { job.looks = [now]; if (kept(HURT) !== 'yes') keep(HURT, 'searching'); }
    if (data.what === 'seen') { job.looks.push(now); job.seen(data.rough); }
    if (data.what === 'found') {
      if (job.looks?.length === 2) { took = [job.looks[1] - job.looks[0], now - job.looks[1]]; keep('looks', JSON.stringify(took)); }
      job.done(data);
    }
  };
}
function fail() { worker?.terminate(); worker = null; broken = !up; up = false; loading = 0; job?.done(NONE); } // it ran once: worth another try with the next photo

/** small: { data, width, height }, plain pixels; they are given away. Returns { mask, figures }, never rejects. seen(rough): a first idea of where they are, { who, w, h } or null. */
export function findFigures(small, seen = () => {}) {
  job?.done(NONE);
  warmUp();
  if (broken) return Promise.resolve(NONE);
  return new Promise(resolve => {
    const id = ++next, mine = job = { id, seen, looks: null, timer: 0, loadedAt: loading,
      watch() { clearTimeout(this.timer); this.timer = setTimeout(fail, STALLED); },
      done({ mask, figures }) { clearTimeout(this.timer); if (kept(HURT) === 'searching') keep(HURT, null); if (job === this) job = null; resolve({ mask, figures }); } };
    mine.watch();
    worker.postMessage({ id, small }, [small.data.buffer]);
  });
}
/** How far the search is, 0 to 1. Loading is counted in bytes; the two looks by how long they took last time, ever slower when they take longer. */
export function progress() {
  if (!job) return 1;
  const load = job.loadedAt < 1 ? .7 : 0, part = (from, ms) => 1 - Math.exp(-1.6 * (performance.now() - from) / ms), [a, b] = took;
  if (!job.looks) return load * (loading - job.loadedAt) / (1 - job.loadedAt || 1);
  const [one, two] = job.looks, half = a / (a + b);
  return load + (1 - load) * (two ? half + (1 - half) * part(two, b) : half * part(one, a));
}
/** True while the models are still on their way: the only wait long enough to want a measure. */
export const isLoading = () => !!job && !job.looks && loading < 1;
/** How much of the models has come in, 0 to 1. */
export const loaded = () => loading;
