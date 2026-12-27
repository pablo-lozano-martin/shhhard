// Runs the built page and prints what it finds: npm run build, then node tests/page.mjs [chrome|safari] [layout,flow,slow,finder]
// No words: everything, about two minutes; the parts can also run side by side. What does not measure time shares a browser.
// Uses the Chrome installed on this computer, and Playwright's WebKit if it is there: Safari's engine, not an iPhone.
import { chromium, webkit } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { createPace } from '../src/pace.js';
import { serve } from './serve.mjs';

const HERE = import.meta.dirname, PHOTO = process.env.PHOTO || path.join(HERE, 'mustangs.jpg');
const [browsers, parts] = [process.argv[2]?.split(',') || ['chrome', 'safari'], process.argv[3]?.split(',') || ['layout', 'flow', 'slow', 'finder']];
let bad = 0;
const say = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? '  ok  ' : '  BAD ', what, more === '' ? '' : typeof more === 'string' ? more : JSON.stringify(more)); };
const middle = (list, share = .5) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, list.length * share | 0)];

const SIZES = [[320, 568], [375, 667], [390, 844], [430, 932], [360, 800], [667, 375], [844, 390], [820, 1180], [1280, 720], [1440, 900], [2560, 1440]];
const ODD = [[320, 454], [375, 553], [390, 664], [412, 915], [568, 320], [844, 340], [932, 430], [600, 960], [700, 900], [740, 1000], [900, 500]]; // browser bars showing, small tablets
const NOTCH = [[390, 844, { top: 59, bottom: 34 }], [844, 390, { left: 59, right: 59, bottom: 21 }], [932, 340, { left: 62, right: 62, bottom: 21 }], [1180, 820, { top: 24, bottom: 20 }]];

let site; // the server
(async () => {
  site = await serve();
  for (const name of browsers) {
    const browser = name === 'chrome' ? await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }) : await webkit.launch({ headless: true });
    console.log(name, browser.version());
    if (parts.includes('layout')) await layout(browser, site.origin, name);
    if (parts.includes('flow')) await flow(browser, site.origin, name);
    if (parts.includes('slow') && name === 'chrome') await slow(browser, site.origin);
    if (parts.includes('finder')) await finder(browser, site.origin, name);
    await browser.close();
  }
  site.server.close();
  console.log(bad ? bad + ' BAD' : 'all ok');
  process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });

/** A fresh visitor. Only the finder's own checks load its models: everything else does not depend on them. */
async function visitor(browser, options) {
  const context = await browser.newContext(options);
  await context.route('**/finder/1/*', route => route.abort());
  return context;
}
async function start(browser, origin, options, before) {
  const context = await visitor(browser, options), page = await context.newPage();
  page.on('pageerror', e => say(false, 'page error', e.message));
  if (before) await page.addInitScript(before);
  await page.goto(origin);
  await page.waitForTimeout(900);
  return page;
}
const playable = page => page.waitForFunction(() => !document.querySelector('#dice').disabled && !document.querySelector('#cells').matches('.on'), null, { timeout: 15000 });
const open = async (page, file) => { await page.setInputFiles('#file', file); await page.waitForTimeout(50); await page.waitForSelector('#frame[aria-busy]', { timeout: 15000 }).catch(() => {}); await playable(page); };
/** What the eye sees of the picture, as a small list of numbers. */
const seen = async (page, selector = '#frame') => {
  const shot = (await page.locator(selector).screenshot()).toString('base64');
  return page.evaluate(async data => {
    const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }), x = c.getContext('2d'); x.drawImage(image, 0, 0, 24, 24);
    return [...x.getImageData(0, 0, 24, 24).data].filter((_, i) => i % 4 < 3);
  }, shot);
};
const apart = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

/* ---------- everything visible, nothing overlapping or cut, 44 px to touch ---------- */
async function layout(browser, origin, name) {
  const all = [...SIZES, ...ODD, ...(name === 'chrome' ? NOTCH : [])], shots = [], PAGES = 3;
  await Promise.all(Array.from({ length: PAGES }, (_, n) => sizes(browser, origin, name, all.filter((_, i) => i % PAGES === n), shots)));
  if (shots.length) await sheet(browser, shots.sort((a, b) => a[4] - b[4]));
}
async function sizes(browser, origin, name, list, shots) {
  const page = await start(browser, origin, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await open(page, PHOTO);
  await page.waitForTimeout(1200);
  const cdp = name === 'chrome' ? await page.context().newCDPSession(page) : null;
  const look = () => page.evaluate(() => {
    const $ = q => document.querySelector(q), W = innerWidth, H = innerHeight, problems = [], frame = $('#frame'), first = frame.style.getPropertyValue('--r');
    const css = getComputedStyle(document.body), line = parseFloat(css.getPropertyValue('--line'));
    const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;left:env(safe-area-inset-left,0px);right:env(safe-area-inset-right,0px);top:env(safe-area-inset-top,0px);bottom:env(safe-area-inset-bottom,0px);visibility:hidden';
    document.body.append(probe); const safe = probe.getBoundingClientRect(); probe.remove();
    const range = document.createRange(); const rects = [...document.querySelectorAll('#by a')].map(a => { range.selectNodeContents(a); return range.getBoundingClientRect(); }), text = { left: Math.min(...rects.map(r => r.left)), top: Math.min(...rects.map(r => r.top)), right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)) }; // the link's touch area may reach further than its words
    const share = {};
    for (const r of [first, .5, 1, 2]) {
      frame.style.setProperty('--r', r);
      const boxes = Object.fromEntries(['frame', 'style', 'form', 'colour', 'dice', 'save', 'sound', 'by'].map(id => {
        const b = $('#' + id).getBoundingClientRect(), o = /style|form|colour/.test(id) ? line : 0;
        return [id, [b.left - o, b.top - o, b.right + o, b.bottom + o]];
      }));
      for (const [id, [l, t, x, b]] of Object.entries(boxes)) {
        if (l < safe.left - .6 || t < safe.top - .6 || x > safe.right + .6 || (id === 'by' ? text.bottom : id === 'sound' ? $('#sound svg').getBoundingClientRect().bottom : b) > safe.bottom + .6) problems.push(`${id} outside the safe area ${[l, t, x, b].map(Math.round)}`);
        if (id !== 'frame' && Math.min(x - l, b - t) < 43.9) problems.push(id + ' smaller than 44');
      }
      const ids = Object.keys(boxes);
      ids.forEach((a, i) => ids.slice(i + 1).forEach(c => { const A = boxes[a], C = boxes[c]; if (Math.min(A[2], C[2]) - Math.max(A[0], C[0]) > .6 && Math.min(A[3], C[3]) - Math.max(A[1], C[1]) > .6) problems.push(`${a} over ${c} (picture ${r})`); }));
      const hits = (id, points) => points.forEach(([x, y]) => { const e = document.elementFromPoint(x, y); if (!e?.closest('#' + id)) problems.push(`${id} cannot be touched at ${Math.round(x)},${Math.round(y)}: ${e?.id || e?.tagName}`); });
      for (const id of ['dice', 'save', 'sound', 'by']) { const b = $('#' + id).getBoundingClientRect(); hits(id, [.02, .5, .98].flatMap(u => [.02, .5, .98].map(v => [b.left + b.width * u, b.top + b.height * v]))); }
      for (const id of ['style', 'form', 'colour']) { const b = $('#' + id).getBoundingClientRect(); hits(id, Array.from({ length: 12 }, (_, i) => [b.left + b.width / 2 * (1 + .97 * Math.cos(i * Math.PI / 6)), b.top + b.height / 2 * (1 + .97 * Math.sin(i * Math.PI / 6))])); }
      const b = frame.getBoundingClientRect(); share[r === first ? 'photo' : r] = Math.round(b.width) + 'x' + Math.round(b.height);
    }
    frame.style.setProperty('--r', first);
    if (document.scrollingElement.scrollHeight > H + 1 || document.scrollingElement.scrollWidth > W + 1) problems.push('the page scrolls');
    return { problems: [...new Set(problems)], share };
  });
  for (const [w, h, inset] of list) {
    if (cdp) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset || {} });
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(230);
    const { problems, share } = await look();
    say(!problems.length, `${w}x${h}${inset ? ' with notch' : ''}`, problems.length ? problems.slice(0, 4) : `picture ${share.photo}`);
    if (name === 'chrome' && (inset || SIZES.some(s => s[0] === w && s[1] === h))) shots.push([`${w}x${h}${inset ? ' notch' : ''}`, w, h, (await page.screenshot()).toString('base64'), SIZES.length * !!inset * 100 + w]);
  }
  await page.context().close();
}
async function sheet(browser, shots) {
  const page = await browser.newPage({ viewport: { width: 1900, height: 1000 } });
  await page.setContent(`<body style="margin:20px;background:#777;font:14px monospace;color:#fff;display:flex;flex-wrap:wrap;gap:18px;align-items:flex-end">` +
    shots.map(([name, w, h, data]) => `<figure style="margin:0"><img style="display:block;height:${h > w ? 430 : 300}px" src="data:image/png;base64,${data}">${name}</figure>`).join(''));
  await page.screenshot({ path: path.join(HERE, '../shots/layout.png'), fullPage: true });
  await page.close();
}

/* ---------- opening, playing, holding, saving, losing the drawing memory ---------- */
async function flow(browser, origin, name) {
  await quick(browser, origin, name);                 // these measure time: one after the other, alone
  if (name === 'chrome') { await fingers(browser, origin); await own(browser, origin); }
  await computer(browser, origin, name);
  await Promise.all([visits, shapes, touches, lost, odd, sounds, throws].map(part => part(browser, origin, name)));
}
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const watch = () => { // counts drawings per frame and keeps the engine's context at hand
    window.draws = 0; window.made = 0; window.madeAt = 0; // made: shaders
    const link = WebGL2RenderingContext.prototype.linkProgram;
    WebGL2RenderingContext.prototype.linkProgram = function (...a) { made++; madeAt = performance.now(); return link.apply(this, a); };
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...a) { if (this.canvas.id === 'art') { window.draws++; window.art = this; } return draw.apply(this, a); };
    navigator.canShare = () => true;
    navigator.share = async d => { window.shared = [d.files[0].name, d.files[0].type, d.files[0].size]; };
  };
const playing = async (browser, origin, options = PHONE, file = PHOTO) => { const page = await start(browser, origin, options, watch); await open(page, file); await page.waitForTimeout(1200); return page; };

async function visits(browser, origin) {
  const phone = await start(browser, origin, PHONE);
  // the start: another look each visit, and no ink near the symbol at any position of the knobs
  const visits = [];
  for (let i = 0; i < 8; i++) { visits.push(await phone.evaluate(() => localStorage.getItem('start'))); await phone.reload(); await phone.waitForTimeout(150); }
  say(visits.every((v, i) => v !== null && v !== visits[i - 1]), 'never the same start twice running', visits.join(' '));
  await phone.route('**/src/*.js', route => route.fulfill({ contentType: 'text/javascript', path: path.join(HERE, '..', new URL(route.request().url()).pathname) }));
  const near = await phone.evaluate(async () => {
    const { drawStart } = await import('/src/start.js'), c = document.createElement('canvas'), N = 288, polar = (r, i) => [r * Math.sin(i * Math.PI / 12), r * Math.cos(i * Math.PI / 12)];
    let near = 1;
    for (let s = 0; s < 24; s++) for (let f = 0; f < 8; f++) {
      drawStart(c, { style: polar(1, s), form: polar(1, f * 3), colour: [0, 1] }, N);
      const d = c.getContext('2d').getImageData(0, 0, N, N).data;
      for (let i = 0; i < N * N; i++) if (d[i * 4 + 1] < 120) near = Math.min(near, Math.hypot(Math.max(0, Math.abs(i % N / N - .5) - .096), Math.max(0, Math.abs((i / N | 0) / N - .5) - .127)));
    }
    return near;
  });
  say(near > .1, 'the symbol stays clear at every position of the knobs', `nearest ink ${(near * 100).toFixed(0)}% of the picture away`);
  await phone.context().close();
}
async function quick(browser, origin) {
  const phone = await start(browser, origin, PHONE);
  await phone.evaluate(() => {
    const frame = document.querySelector('#frame');
    new MutationObserver(() => { if (frame.hasAttribute('aria-busy')) window.waitFrom = performance.now(); else window.waited = Math.round(performance.now() - window.waitFrom); }).observe(frame, { attributeFilter: ['aria-busy'] });
  });
  await open(phone, PHOTO);
  const waited = await phone.evaluate('waited');
  say(waited < 1600, 'photo ready to playable, ms', waited);
  await phone.context().close();
}
async function shapes(browser, origin, name) {
  const chrome = name === 'chrome', phone = await start(browser, origin, PHONE);
  // photos of every shape. exif6 is stored lying down with a red corner that belongs at the top right
  const make = (w, h, mark) => phone.evaluate(async ([w, h, mark]) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#246'); g.addColorStop(1, '#eda'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (mark) { x.fillStyle = '#f00'; x.fillRect(0, 0, w / 4, h / 4); }
    const url = c.toDataURL('image/jpeg', .85); c.width = 0; return url.split(',')[1];
  }, [w, h, mark]).then(d => Buffer.from(d, 'base64'));
  const exif = jpeg => Buffer.concat([jpeg.subarray(0, 2), Buffer.from('ffe100224578696600004d4d002a000000080001011200030000000100060000000000 00'.replace(' ', ''), 'hex'), jpeg.subarray(2)]);
  const file = (n, buffer) => ({ name: n + '.jpg', mimeType: 'image/jpeg', buffer });
  for (const [n, buffer, ratio] of [['very tall', await make(1000, 6000), .5], ['very wide', await make(6000, 800), 2], ['turned by EXIF', exif(await make(1600, 1200, true)), .75], ['48 million pixels, turned by EXIF', exif(await make(8064, 6048, true)), .75], ['a wide panorama', await make(12000, 3000), 2]]) {
    await open(phone, file(n, buffer));
    const r = await phone.evaluate(() => { const o = document.querySelector('#original'), d = o.getContext('2d').getImageData(o.width * .9 | 0, o.height * .1 | 0, 1, 1).data; return { ratio: o.width / o.height, red: d[0] > 200 && d[1] < 60 }; });
    say(Math.abs(r.ratio - ratio) < .01 && (!n.includes('EXIF') || r.red), n, 'shape ' + r.ratio.toFixed(2));
  }
  await phone.setInputFiles('#file', file('not a picture', Buffer.from('hello')));
  await phone.waitForTimeout(400);
  say(await phone.evaluate(() => !document.querySelector('#dice').disabled), 'a file that is not a picture changes nothing');
  await phone.setInputFiles('#file', PHOTO); await phone.waitForTimeout(chrome ? 350 : 500); await open(phone, PHOTO); await phone.waitForTimeout(1300);
  say(await phone.evaluate(() => !document.querySelector('#original').matches('.on')), 'a second photo during the wait of the first');
  // the second one comes while the first fades in: its own cells must be seen
  await phone.evaluate(() => { const o = document.querySelector('#original'); new MutationObserver(() => { if (o.matches('.on')) window.fading = true; }).observe(o, { attributeFilter: ['class'] }); });
  await phone.setInputFiles('#file', PHOTO); await phone.waitForFunction('window.fading', null, { timeout: 9000 }); await phone.evaluate(() => { window.covered = null; new MutationObserver(() => { window.covered ??= document.querySelector('#original').matches('.on') && !!document.querySelector('#frame[aria-busy]'); }).observe(document.querySelector('#frame'), { attributeFilter: ['style'] }); });
  await phone.setInputFiles('#file', file('another', await make(1200, 1600))); await phone.waitForFunction('window.covered !== null', null, { timeout: 9000 }).catch(() => {});
  say(await phone.evaluate('window.covered') === false, 'a photo that comes during the fade shows its cells'); await playable(phone);
  await phone.context().close();
}

// fingers
const dotOf = phone => id => phone.evaluate(id => { const k = document.querySelector('#' + id).getBoundingClientRect(), b = document.querySelector(`#${id} b`).getBoundingClientRect(); return [b.x + b.width / 2 - k.x - k.width / 2, b.y + b.height / 2 - k.y - k.height / 2].map(v => v / k.width * 2); }, id);
async function fingers(browser, origin) {
    const phone = await playing(browser, origin), dot = dotOf(phone), box = async id => phone.locator('#' + id).boundingBox();
    const cdp = await phone.context().newCDPSession(phone), touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const [A, B, F] = [await box('style'), await box('colour'), await box('frame')], on = (k, x, y, id) => ({ x: k.x + k.width * (1 + x) / 2, y: k.y + k.height * (1 + y) / 2, id });
    await touch('touchStart', on(A, 0, 0, 1)); await touch('touchStart', on(A, 0, 0, 1), on(B, 0, 0, 2)); await phone.waitForTimeout(150);
    await phone.evaluate(() => { window.most = 0; window.watching = true; let last = draws; (function f() { most = Math.max(most, draws - last); last = draws; if (watching) requestAnimationFrame(f); })(); });
    for (let i = 0; i <= 30; i++) await touch('touchMove', on(A, .6 * Math.cos(i / 5), .6 * Math.sin(i / 5), 1), on(B, -.5 * Math.cos(i / 5), .5 * Math.sin(i / 5), 2));
    await touch('touchEnd'); await phone.waitForTimeout(100);
    const [a, b, most] = [await dot('style'), await dot('colour'), await phone.evaluate(() => { watching = false; return most; })];
    say(Math.hypot(a[0] - .6 * Math.cos(6), a[1] - .6 * Math.sin(6)) < .02 && Math.hypot(b[0] + .5 * Math.cos(6), b[1] - .5 * Math.sin(6)) < .02 && most === 1, 'two fingers on two knobs, one drawing a frame', { most });
    await touch('touchStart', on(A, -.7, 0, 1)); await touch('touchMove', on(A, .1, -.4, 1)); await touch('touchMove', on(A, 1.6, 0, 1)); await touch('touchEnd'); await phone.waitForTimeout(150);
    const flick = await dot('style'); say(Math.hypot(flick[0] - 1, flick[1]) < .02, 'a fast flick past the rim stops on the rim');
    await touch('touchStart', on(A, 0, 0, 1)); await touch('touchCancel'); await phone.waitForTimeout(100);
    say(await phone.evaluate(() => !document.querySelector('.held')), 'a cancelled touch lets go');
    const art = await seen(phone); await touch('touchStart', on(F, 0, 0, 1)); await phone.waitForTimeout(350); const photo = await seen(phone); await touch('touchEnd'); await phone.waitForTimeout(100); const again = await seen(phone);
    say(apart(art, photo) > 8 && apart(art, again) < .5, 'hold shows the photo, release the artwork', { hold: apart(art, photo).toFixed(1), after: apart(art, again).toFixed(1) });
    // a second finger while the first holds the picture
    await touch('touchStart', on(F, 0, 0, 1)); await phone.waitForTimeout(350); await phone.evaluate(() => { for (const type of ['pointerdown', 'pointerup', 'pointerleave']) document.querySelector('#frame').dispatchEvent(new PointerEvent(type, { pointerId: 99, bubbles: true, clientX: 200, clientY: 300 })); }); await phone.waitForTimeout(60); // the protocol cannot lift one finger of two
    const kept = await phone.evaluate(() => document.querySelector('#original').matches('.on')); await touch('touchEnd'); await phone.waitForTimeout(60);
    say(kept && !await phone.evaluate(() => document.querySelector('#original').matches('.on')), 'a second finger on the picture does not end the hold');
    await touch('touchStart', on(A, 0, 0, 1)); await touch('touchMove', on(A, .3, .3, 1)); await phone.waitForTimeout(100); const kept1 = await dot('style');
    await touch('touchStart', on(A, .3, .3, 1), on(A, -.6, -.6, 2)); await touch('touchMove', on(A, .3, .3, 1), on(A, -.8, 0, 2)); await phone.waitForTimeout(100); const kept2 = await dot('style'); await touch('touchEnd');
    say(Math.hypot(kept1[0] - kept2[0], kept1[1] - kept2[1]) < .02, 'a second finger on the same knob is ignored');
    // turned, or put in the background, under the finger
    const inside = () => dot('style').then(d => Math.hypot(...d) <= 1.02);
    await touch('touchStart', on(A, 0, 0, 1)); await touch('touchMove', on(A, .2, .5, 1)); await phone.waitForTimeout(100); const was = await dot('style');
    await phone.setViewportSize({ width: 844, height: 390 }); await phone.waitForTimeout(150); await touch('touchMove', on(A, .9, -.9, 1)); await phone.waitForTimeout(250); const now = await dot('style');
    say(await phone.evaluate(() => !document.querySelector('.held')) && Math.hypot(was[0] - now[0], was[1] - now[1]) < .02 && await inside(), 'turning the phone while dragging leaves the dot where it was');
    await touch('touchCancel').catch(() => {}); await phone.setViewportSize(PHONE.viewport); await phone.waitForTimeout(300);
    await touch('touchStart', on(A, 0, 0, 1)); await phone.waitForTimeout(60);
    await phone.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const free = await phone.evaluate(() => !document.querySelector('.held')); await phone.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); await touch('touchCancel').catch(() => {});
    say(free, 'going to the background lets go');
    await phone.context().close();
}
async function touches(browser, origin) {
  const phone = await playing(browser, origin), dot = dotOf(phone);
  let picker = 0; phone.on('filechooser', () => picker++); await phone.tap('#frame'); await phone.waitForTimeout(200); say(picker === 1, 'a short tap opens the picker');
  await phone.tap('#save'); await phone.waitForFunction('window.shared', null, { timeout: 8000 }).catch(() => {}); const shared = await phone.evaluate('window.shared'); say(shared?.[1] === 'image/png' && shared[2] > 1e5, 'save on a phone goes to the share sheet', shared);
  const before = await dot('style'); await phone.tap('#dice'); await phone.waitForTimeout(400); const rolled = await dot('style'); say(Math.hypot(before[0] - rolled[0], before[1] - rolled[1]) > .3, 'dice');
  await phone.context().close();
}
async function throws(browser, origin) { // making a shader stops the picture, so a throw must never set one off
  const page = await playing(browser, origin);
  await page.waitForFunction(() => performance.now() - madeAt > 4000, null, { timeout: 40000 });
  const before = await page.evaluate('made');
  for (let i = 0; i < 12; i++) { await page.tap('#dice'); await page.waitForTimeout(i % 3 ? 450 : 1100); }
  const after = await page.evaluate('made');
  say(before > 0 && after === before, 'the die never sets off a new shader', { before, after });
  await page.context().close();
}
async function sounds(browser, origin) { // the knobs sound, a throw of the die sounds once, the switch silences both, and that is remembered
  const context = await visitor(browser, { viewport: { width: 1280, height: 720 } }), page = await context.newPage();
  page.on('pageerror', e => say(false, 'page error', e.message));
  await page.addInitScript(() => {
    window.played = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (!this.loop) window.played++; return start.apply(this, a); };
  });
  await page.goto(origin); await page.waitForTimeout(900);
  await open(page, PHOTO); await page.waitForTimeout(1200); // the die needs a picture
  const spin = async () => {
    const b = await page.locator('#style').boundingBox(), at = i => [b.x + 64 + 45 * Math.cos(i / 6), b.y + 64 + 45 * Math.sin(i / 6)], from = await page.evaluate('played');
    await page.mouse.move(...at(0)); await page.mouse.down(); await page.waitForTimeout(200);
    for (let i = 1; i <= 30; i++) { await page.mouse.move(...at(i)); await page.waitForTimeout(8); }
    await page.mouse.up(); await page.waitForTimeout(60);
    return await page.evaluate('played') - from;
  };
  const roll = async () => { const from = await page.evaluate('played'); await page.click('#dice'); await page.waitForTimeout(500); return await page.evaluate('played') - from; };
  const loud = await spin(), thrown = await roll(), after = await spin();
  say(thrown === 1 && after > 20, 'a throw of the die is one sound, and a drag after it still makes many', { thrown, after });
  await page.click('#sound'); const quiet = await spin() + await roll(); await page.reload(); await page.waitForTimeout(900);
  const pressed = await page.getAttribute('#sound', 'aria-pressed'), later = await spin();
  say(loud > 20 && quiet === 0 && pressed === 'false' && later === 0, 'the knobs sound, and the switch is remembered', { loud, quiet, later });
  await context.close();
}
async function lost(browser, origin) {
  const phone = await playing(browser, origin);
  // the phone throws away the drawing memory: once giving it back, once never
  for (const returns of [true, false]) {
    const art = await seen(phone);
    await phone.evaluate(() => { window.killer = art.getExtension('WEBGL_lose_context'); killer.loseContext(); }); await phone.waitForTimeout(150);
    const during = await seen(phone);
    if (returns) await phone.evaluate('killer.restoreContext()'); else await phone.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await phone.waitForTimeout(returns ? 900 : 1600);
    const back = await seen(phone); say(apart(art, back) < .5 && apart(art, during) > 3, returns ? 'drawing memory lost and given back' : 'drawing memory lost for good', { back: apart(art, back).toFixed(2) });
  }
  await phone.context().close();
}

// a computer: file, keyboard, no animations
async function computer(browser, origin, name) {
  const desk = await start(browser, origin, { viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce', acceptDownloads: true });
  await open(desk, PHOTO); await desk.waitForTimeout(200);
  const spot = id => desk.evaluate(id => [...document.querySelectorAll(`#${id} input`)].map(i => +i.value), id);
  await desk.focus('#form input'); await desk.keyboard.press('ArrowRight'); await desk.keyboard.press('Shift+ArrowUp'); await desk.waitForTimeout(80); const keys = await spot('form');
  await desk.keyboard.press('Home'); await desk.waitForTimeout(80); say(keys[0] === 5 && keys[1] === 20 && (await spot('form')).every(v => v === 0), 'arrow keys and Home, without animations', keys);
  say(await desk.evaluate(() => getComputedStyle(document.querySelector('#form .dot b')).boxShadow !== 'none'), 'focus can be seen');
  const spin = await desk.locator('#colour').boundingBox(), at = i => [spin.x + 64 + 45 * Math.cos(i / 9), spin.y + 64 + 45 * Math.sin(i / 9)];
  await desk.mouse.move(...at(0)); await desk.mouse.down(); await desk.waitForTimeout(150);
  await desk.evaluate(() => {
    const b = document.querySelector('#colour b'), channel = new MessageChannel; let e = null, last = 0; window.lag = []; window.times = [];
    addEventListener('pointermove', m => { e = [m.clientX, m.clientY]; }, true);
    channel.port1.onmessage = () => { if (!e) return; const r = b.getBoundingClientRect(); lag.push(Math.hypot(r.x + r.width / 2 - e[0], r.y + r.height / 2 - e[1])); };
    (function f(t) { if (last) times.push(t - last); last = t; channel.port2.postMessage(0); if (!window.done) requestAnimationFrame(f); })(0);
  });
  for (let i = 1; i <= 90; i++) { await desk.mouse.move(...at(i)); if (name !== 'chrome') await desk.waitForTimeout(8); }
  const drag = await desk.evaluate(() => { done = true; return { lag, times }; }); await desk.mouse.up();
  say(middle(drag.lag) < .6 && middle(drag.times, .95) < 25, 'the dot stays under the pointer', { lagPx: +middle(drag.lag).toFixed(2), lagPx95: +middle(drag.lag, .95).toFixed(2), ms: +middle(drag.times).toFixed(1), ms95: +middle(drag.times, .95).toFixed(1) });
  const pic = await desk.locator('#frame').boundingBox(), art = await seen(desk); await desk.mouse.move(pic.x + 90, pic.y + 90); await desk.mouse.down(); await desk.waitForTimeout(350); const held = await seen(desk); await desk.mouse.up(); await desk.waitForTimeout(100);
  say(apart(art, held) > 8 && apart(art, await seen(desk)) < .5, 'hold with the mouse');
  const [saved] = await Promise.all([desk.waitForEvent('download'), desk.click('#save')]), png = fs.readFileSync(await saved.path());
  say(saved.suggestedFilename() === 'shhhard.png' && png.readUInt32BE(16) === 2400, 'save on a computer is a file', `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}, ${(png.length / 1e6).toFixed(1)} MB`);
  await desk.context().close();
}

// no drawing card; an engine that comes late; and, on a slow processor, what the page itself takes, without the engine
async function odd(browser, origin, name) {
  const context = await visitor(browser, PHONE), bare = await context.newPage();
  await bare.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return kind === 'webgl2' ? null : get.call(this, kind, ...more); }; });
  await bare.goto(origin); await bare.waitForTimeout(700); const empty = await seen(bare); await open(bare, PHOTO); await bare.waitForTimeout(300);
  say(await bare.evaluate(() => document.querySelector('#original').matches('.on')) && apart(empty, await seen(bare)) > 8, 'without WebGL the photo stays');
  const late = await context.newPage(); let let_go; const wait = new Promise(done => let_go = done);
  await late.route('**/engine-*.js', async route => { await wait; await route.continue(); });
  await late.goto(origin, { waitUntil: 'commit' }); await late.waitForTimeout(900);
  const drawn = await late.evaluate(() => document.querySelector('#start canvas').width > 300 && document.querySelector('#style canvas').width > 100);
  await late.setInputFiles('#file', PHOTO); await late.waitForTimeout(1500); const early = await late.evaluate(() => document.querySelector('#dice').disabled); let_go(); await playable(late); await late.waitForTimeout(1300);
  say(drawn && early && await late.evaluate(() => !document.querySelector('#original').matches('.on') && document.querySelector('#art').width === 716), 'the start does not wait for the engine, nor is a photo lost');
  const rates = [[16.67, 10], [16.67, 22], [16.67, 40], [16.67, 80], [33.33, 10], [8.33, 5], [8.33, 12], [8.33, 8]].map(([screen, cost]) => { // a pretend phone: ms between frames, and ms a full-size drawing takes
      const pace = createPace(); let t = 1000; for (let i = 0; i < 25; i++) pace.frame(t += screen, false); pace.rest(); pace.frame(t, false);
      for (let i = 0; i < 60; i++) { const ms = cost * (i % 2 ? .8 : 1.2) * pace.scale ** 2; pace.frame(t += Math.ceil(ms / screen) * screen, true); }
      return pace.scale;
    });
  say(rates.join() === '1,0.75,0.56,0.42,1,1,1,0.75', 'drawing size on screens of 60, 30 and 120 a second', rates);
  await context.close();
}
async function own(browser, origin) {
  const context = await visitor(browser, PHONE), page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.route('**/engine-*.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.Shhh = { create: c => { c.getContext("webgl2"); return { setPhoto() {}, draw() {} }; } }' }));
  await page.addInitScript(() => { window.long = []; new PerformanceObserver(l => l.getEntries().forEach(e => long.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); });
  await page.goto(origin); await page.waitForTimeout(1000); const load = await page.evaluate(() => long.splice(0)); await open(page, PHOTO); await page.waitForTimeout(400); const opening = await page.evaluate('long');
  say(!load.length && !opening.length, 'the page itself never holds a slow phone for 50 ms', { load, opening });
  await context.close();
}

/* ---------- a phone too slow for full size: every drawing is made to cost many times more ---------- */
async function slow(browser, origin) {
  const page = await start(browser, origin, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, () => {
    window.cost = 1;
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...a) { if (this.canvas.id !== 'art') return draw.apply(this, a); for (let i = 0; i < cost; i++) { draw.apply(this, a); this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, new Uint8Array(4)); } }; // reading back forces each one to happen
  });
  await open(page, PHOTO); await page.waitForTimeout(1300);
  const each = await page.evaluate(() => { // raise the cost until one full-size drawing takes 40 ms, clearly too slow: around 26 the result was luck
    const g = document.querySelector('#art').getContext('webgl2'), time = () => { const t = performance.now(); for (let i = 0; i < 5; i++) g.drawArrays(g.TRIANGLES, 0, 3); return (performance.now() - t) / 5; };
    let ms = time(); while (ms < 40 && cost < 400) { cost = Math.ceil(cost * Math.min(3, 42 / ms)); ms = time(); }
    return ms;
  });
  console.log('       made slow: one full-size drawing takes', each.toFixed(0), 'ms');
  const cdp = await page.context().newCDPSession(page), k = await page.locator('#form').boundingBox(), touch = (type, i) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: k.x + 50 + 30 * Math.cos(i / 12), y: k.y + 50 + 30 * Math.sin(i / 12) }] });
  const canvas = () => page.evaluate(() => { const a = document.querySelector('#art'), c = Object.assign(document.createElement('canvas'), { width: 358, height: 269 }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, 358, 269); return [a.width, [...x.getImageData(0, 0, 358, 269).data].filter((_, i) => i % 4 < 3)]; });
  await touch('touchStart', 0);
  await page.evaluate(() => { window.log = []; let l = 0; (function f(t) { if (l) log.push([document.querySelector('#art').width, t - l]); l = t; if (!window.done) requestAnimationFrame(f); })(0); });
  for (let i = 0; i < 180; i++) { touch('touchMove', i / 2); await page.waitForTimeout(10); } // a finger does not wait for the page
  const moving = await canvas(), log = await page.evaluate(() => { done = true; return log; });
  await touch('touchEnd'); await page.waitForTimeout(500);
  const rest = await canvas(), ms = {};
  for (const w of new Set(log.map(l => l[0]))) { const of = log.filter(l => l[0] === w).map(l => l[1]); ms[w + ' px wide'] = `${middle(of).toFixed(0)} ms a frame, ${of.length} frames`; }
  say(middle(log.slice(-25).map(l => l[1])) < 21 && moving[0] < rest[0] && rest[0] === 716, 'slow phone: smaller while moving, sharp at rest', { ...ms, moving: moving[0], atRest: rest[0], differenceOnRelease: apart(moving[1], rest[1]).toFixed(1) + ' of 255' });
  await page.context().close();
}

/* ---------- the finder and its wait, with the real models ---------- */
async function finder(browser, origin, name) {
  const errors = [], HORSES = PHOTO;
  const visit = async (options = {}, before) => {
    const context = await browser.newContext({ viewport: { width: 900, height: 820 }, ...options }), page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('crash', () => errors.push('the browser closed the page'));
    if (before) await before(context);
    await page.goto(origin); await page.waitForTimeout(500);
    return page;
  };
  const choose = async page => { await page.setInputFiles('#file', HORSES); await page.waitForSelector('#frame[aria-busy]', { timeout: 20000 }); };
  const finished = page => page.waitForFunction(() => !document.querySelector('#dice').disabled && !document.querySelector('#letters').matches('.on'), null, { timeout: 45000 });
  // letters on the picture, by ink: how many different figures the wait shows
  const inks = page => page.evaluate(() => { const c = document.querySelector('#letters'); if (c.width < 2) return []; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = {}; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) { const k = d.slice(i, i + 3).join(); n[k] = (n[k] || 0) + 1; } return Object.keys(n).filter(k => n[k] > 500); });
  const watchWait = async page => { let most = 0, longest = 0, begin = Date.now(); while (await page.evaluate(() => document.querySelector('#dice').disabled)) { most = Math.max(most, (await inks(page)).length); await page.waitForTimeout(120); if (Date.now() - begin > 45000) break; } longest = Date.now() - begin; await finished(page); return { inks: most, ms: longest }; };

  const page = await visit(); await choose(page); let seen = await watchWait(page);
  say(seen.inks >= 4, 'three horses, each found in its own ink', seen); // black, and one more for each figure
  await choose(page); seen = await watchWait(page); say(seen.inks >= 4, 'another photo', seen);
  await choose(page); await page.waitForTimeout(700); await choose(page); await page.setViewportSize({ width: 620, height: 760 }); await page.waitForTimeout(400); await page.setViewportSize({ width: 844, height: 390 }); await finished(page);
  say(await page.evaluate(() => !document.querySelector('#frame').hasAttribute('aria-busy') && !document.querySelector('#original').matches('.on')), 'a new photo and two resizes during the wait');
  await page.reload(); await page.waitForTimeout(300); const before = site.asked(/\.(bin|wasm)$/); await choose(page); await finished(page); const asked = site.asked(/\.(bin|wasm)$/) - before; if (name === 'chrome') say(asked === 0, 'the models are kept for the next visit', asked); // WebKit forgets them here because these are private windows
  await page.context().close();

  const still = await visit({ reducedMotion: 'reduce' }); await choose(still); let lit = 0; for (let i = 0; i < 8; i++) { lit += (await inks(still)).length; await still.waitForTimeout(150); } await finished(still); say(!lit, 'less motion: no letters'); await still.context().close();
  const without = await visit({}, context => context.route('**/finder/1/*.bin', route => route.abort())); await choose(without); await finished(without); say(true, 'without the models there is still an artwork'); await without.context().close();
  say(!errors.length, 'no errors', errors); // from here on there will be some
  const alone = await visit({}, context => context.route(/\/assets\/(reader|prepare-worker)/, route => route.fulfill({ status: 404, body: '' })));
  await alone.setInputFiles('#file', HORSES); const done = await alone.waitForFunction(() => !document.querySelector('#frame').hasAttribute('aria-busy') && !document.querySelector('#start'), null, { timeout: 30000 }).catch(() => null); say(done, 'helpers that do not load do not leave the photo waiting'); await alone.context().close();
}
