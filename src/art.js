// The artwork: the engine drawing straight onto the canvas you see. Rebuilds itself when the phone throws its drawing memory away.

const SAVED_SIDE = 2400;
const loaded = () => import('./engine/engine.js'); // on its own: the page is there before it

/** first(): the look that will be drawn first, so that it is ready. redraw(): asked for when the canvas has to be drawn again. gone(true or false): there is nothing to show, or there is again. */
export function createArt(canvas, { redraw, gone, first }) {
  let engine = null, source = null, gl = null, fed = false; // fed: the engine has read the photo
  let built, expected = null;                               // a promise: the engine is there, or never will be; and the photo it may begin with

  const feed = async () => {
    const to = engine, from = source;
    fed = false;
    if (!to || !from) return;
    const read = await Promise.resolve(to.setPhoto(from.photo, from.mask, from.figures)).catch(() => false);
    if (to === engine && from === source) fed = read !== false;
  };
  const build = () => built = (async () => {
    const on = canvas;
    let made = null;
    try { await loaded(); made = window.Shhh.create(on, { first: first() }); gl = on.getContext('webgl2'); } catch {}
    if (on !== canvas) return;
    engine = made;
    await feed();
    if (fed) redraw();
    gone(!engine);
  })();
  const listen = () => {
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (e.target !== canvas) return; engine = null; fed = false; gone(true); rescue(3000); });
    canvas.addEventListener('webglcontextrestored', e => { if (e.target === canvas) build(); });
  };
  const rescue = ms => setTimeout(() => { // some phones never say it is back: then start on a fresh canvas
    if (document.hidden || !gl?.isContextLost()) return;
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh); canvas = fresh;
    listen(); build();
  }, ms);
  listen();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { redraw(); rescue(600); } });

  return {
    build,
    uses(photo) { return source?.photo === photo; },
    /** This photo comes next: the engine may do what does not depend on its figures. */
    expect(photo) {
      if (engine) return void engine.expect?.(photo); // at once: the engine then lets go of the photo before it
      expected = photo; built?.then(() => { if (expected === photo) engine?.expect?.(photo); });
    },
    /** True once it can be drawn. The photo is ours from here on: it is let go when the next one comes. */
    async setPhoto(photo, { mask, figures }) {
      const old = source, mine = source = { photo, mask, figures };
      expected = null; fed = false;
      await built;
      if (source === mine && !fed) await feed();
      if (old && old.photo !== photo) { old.photo.close?.(); old.mask?.close?.(); }
      return source === mine && fed;
    },
    draw(look, w, h) { if (fed) engine.draw({ ...look, w, h }); },
    /** A PNG with a long side of 2400, or null. The canvas is drawn again as it was before the screen is painted, so nothing shows. */
    async save(look, width, height) {
      if (!fed) return null;
      await engine.warm(look);
      if (!fed) return null;
      const k = SAVED_SIDE / Math.max(width, height);
      return new Promise(done => {
        this.draw(look, Math.round(width * k), Math.round(height * k));
        canvas.toBlob(done, 'image/png');
        redraw();
      });
    },
  };
}
