// Opening a file away from the page, if the browser can.
import { howToRead, prepare } from './prepare.js';

let spare = null; // a worker started ahead, while the person is still choosing
function newWorker() {
  const worker = new Worker(new URL('./prepare-worker.js', import.meta.url), { type: 'module' });
  worker.onerror = e => { e.preventDefault(); worker.broken = true; }; // it can break before there is a photo for it
  return worker;
}
export const getReady = () => { try { spare ||= newWorker(); } catch {} };

/** file -> { ready, stop }. ready: { photo: ImageBitmap, cells, small }, see prepare.js; it rejects when the file is not a picture, or when stopped. */
export function openPhoto(file) {
  let worker = null, stopped = false, stop;
  const halt = new Promise((_, reject) => stop = () => { stopped = true; worker?.terminate(); reject(new Error('stopped')); });
  halt.catch(() => {});
  const inWorker = read => new Promise((resolve, reject) => {
    worker = spare || newWorker(); spare = null; // one per photo: all its memory goes with it
    if (worker.broken) return reject(new Error('no worker'));
    worker.onmessage = ({ data }) => { worker.terminate(); if (data.photo) resolve(data); else reject(data.error); };
    worker.onerror = e => { worker.terminate(); reject(e); };
    worker.postMessage({ file, read });
  });
  const open = async () => {
    getReady();
    const url = URL.createObjectURL(file), image = new Image();
    try {
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; }); // only its size: nothing is decoded yet
      const { naturalWidth: w, naturalHeight: h } = image;
      try { return await inWorker(howToRead(w, h)); } catch {}
      if (stopped) return;
      await image.decode();
      return await prepare(image, w, h);
    } finally { URL.revokeObjectURL(url); }
  };
  return { ready: Promise.race([open(), halt]), stop };
}
