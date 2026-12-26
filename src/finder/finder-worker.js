// The two models, loaded once and kept. The detector goes first: it is quick, and says roughly where the figures are; then the cut-out finds their outline.
import { merge } from './merge.js';

const HOME = new URL('/finder/1/', location.href).href; // put there by scripts/models.mjs. Another number when any of them changes
const FILES = { wasm: [['ort-wasm-simd-threaded.wasm'], 14848852], detector: [['rfdetr.0.bin', 'rfdetr.1.bin'], 33214755], cutter: [['ormbg.0.bin', 'ormbg.1.bin', 'ormbg.2.bin'], 44315205] };
const TOTAL = Object.values(FILES).reduce((sum, [, size]) => sum + size, 0), STORE = 'shhhard-finder-1';
const threads = +new URLSearchParams(location.search).get('threads');
const tell = (what, rest, give = []) => postMessage({ what, ...rest }, give);

let bytes = 0, told = 0;
function arrived(n) { bytes += n; if (bytes - told > 5e5 || bytes >= TOTAL) { told = bytes; tell('loading', { share: Math.min(1, bytes / TOTAL) }); } }
async function get([parts, size]) { // from the browser's own store after the first visit
  const url = HOME + parts[0], store = await self.caches?.open(STORE).catch(() => null);
  const kept = await store?.match(url).catch(() => null);
  if (kept) { const data = new Uint8Array(await kept.arrayBuffer()); arrived(data.length); return data; }
  const data = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    const reply = await fetch(HOME + part);
    if (!reply.ok) throw new Error(part + ' ' + reply.status);
    const reader = reply.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; data.set(value, at); at += value.length; arrived(value.length); }
  }
  if (at !== size) throw new Error(parts[0] + ' is incomplete');
  store?.put(url, new Response(data)).catch(() => {}); // no room: it is simply fetched again next time
  return data;
}
let ort;
const loaded = (async () => {
  const [runtime, wasm, detector, cutter] = await Promise.all([import(/* @vite-ignore */ HOME + 'ort.wasm.min.mjs'), ...Object.values(FILES).map(get)]);
  ort = runtime;
  Object.assign(ort.env.wasm, { wasmBinary: wasm.buffer, wasmPaths: HOME, numThreads: self.crossOriginIsolated ? threads : 1 });
  ort.env.logLevel = 'error';
  const make = model => ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const sessions = { detector: await make(detector), cutter: await make(cutter) };
  tell('ready');
  return sessions;
})();
loaded.catch(error => tell('broken', { error: String(error) }));

const context = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
function tensor(photo, n, mean, spread) {
  const ctx = context(n, n);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, 0, 0, n, n);
  const px = ctx.getImageData(0, 0, n, n).data, data = new Float32Array(3 * n * n);
  for (let c = 0, at = 0; c < 3; c++) for (let i = c; i < px.length; i += 4) data[at++] = (px[i] / 255 - mean[c]) / spread[c];
  return new ort.Tensor('float32', data, [1, 3, n, n]);
}
async function detect({ detector }, photo) {
  const out = await detector.run({ [detector.inputNames[0]]: tensor(photo, 384, [.485, .456, .406], [.229, .224, .225]) });
  const { logits, pred_boxes, pred_masks } = out, kinds = logits.dims[2], found = [];
  for (let q = 0; q < logits.dims[1]; q++) {
    let best = -1e9, cls = 0;
    for (let k = 0; k < kinds; k++) if (logits.data[q * kinds + k] > best) { best = logits.data[q * kinds + k]; cls = k; }
    const score = 1 / (1 + Math.exp(-best));
    if (score > .2) found.push({ score, cls, box: [...pred_boxes.data.slice(q * 4, q * 4 + 4)], mask: pred_masks.data.slice(q * 9216, (q + 1) * 9216) });
  }
  return found;
}
async function cutOut({ cutter }, photo) {
  const N = 1024, out = await cutter.run({ [cutter.inputNames[0]]: tensor(photo, N, [0, 0, 0], [1, 1, 1]) }), a = out[cutter.outputNames[0]].data, cut = new Uint8Array(N * N);
  let lo = 1e9, hi = -1e9;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < cut.length; i++) cut[i] = 255 * (a[i] - lo) / (hi - lo || 1);
  return { cut, n: N };
}
const SIDE = 96;
function rough(inst) { // whose is each cell of a 96 x 96 grid: 0 nobody, 1 the largest sure figure, 2 ...
  const sure = inst.filter(f => f.score > .5).map(f => ({ ...f, size: f.mask.reduce((n, v) => n + (v > 0), 0) })).filter(f => f.size > SIDE * SIDE * .004).sort((a, b) => b.size - a.size);
  const who = new Uint8Array(SIDE * SIDE);
  for (let i = 0; i < who.length; i++) { let top = 0; sure.forEach((f, k) => { if (f.mask[i] > top) { top = f.mask[i]; who[i] = 1 + k % 4; } }); }
  return sure.length ? { who, w: SIDE, h: SIDE } : null;
}

let latest = 0;
const breathe = () => new Promise(done => setTimeout(done)); // lets a newer photo in
onmessage = async ({ data: { id, small } }) => {
  latest = id;
  try {
    const sessions = await loaded;
    await breathe();
    if (id !== latest) return;
    tell('looking', { id });
    const { width: w, height: h } = small, n = w * h, drawn = context(w, h), photo = drawn.canvas;
    drawn.putImageData(new ImageData(small.data, w, h), 0, 0);
    const inst = await detect(sessions, photo);
    await breathe();
    if (id !== latest) return;
    tell('seen', { id, rough: rough(inst) });
    const cut = await cutOut(sessions, photo);
    await breathe();
    if (id !== latest) return;
    const r = merge({ ...cut, inst, rgb: small.data, w, h }), mask = new ImageData(w, h), size = [0, 0, 0, 0];
    let some = false;
    for (let i = 0; i < n; i++) { const v = Math.round(r.mask[i] * 255); mask.data.set([v, v, v, 255], i * 4); some ||= v > 127; if (r.who[i] >= 0) size[r.who[i]] += v; }
    if (!some) return tell('found', { id, mask: null, figures: null });
    let figures = null;
    if (r.count > 1) { // the largest first
      const place = []; [0, 1, 2, 3].sort((a, b) => size[b] - size[a]).forEach((k, i) => place[k] = i);
      const data = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) data[i * 4 + place[Math.max(0, r.who[i])]] = mask.data[i * 4];
      figures = { width: w, height: h, count: r.count, data };
    }
    const picture = await createImageBitmap(mask);
    tell('found', { id, mask: picture, figures }, [picture, figures?.data.buffer].filter(Boolean));
  } catch (error) { tell('found', { id, mask: null, figures: null, error: String(error) }); }
};
