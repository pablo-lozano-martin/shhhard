// What the engine needs to know about a photo, worked out away from the page: tones, distances, the current round the subject, the places, the twins.
// Loaded by engine.js as a worker; where there are no workers, as a plain script on the page (root.shhhardRead).
//   const photo = readPhoto(picture)                     all that does not depend on the subject, so it can start before the subject is known
//   const { maps, facts } = readSubject(photo, mask, figures)      nearly everything
//   const { maps, facts } = readCurrent(picture, mask)             the bands. It needs nothing from the others, so it can go on at the same time
// picture, mask: { w, h, big, W, H, small }, RGBA bytes 1000 and 512 wide. The page makes them: a canvas in a worker scales with another filter, and the artwork would not be the same.
// The arithmetic is part of the artwork: the order of the operations and what is kept in 32 bits decide the last digit of every map.
(function (root) {
  const COLS = 180, CV = 1 / COLS / .55, TC = 15, TR = 8; // upright cells, .55% wide; a tile is 15 x 8 cells
  const HEAT = .42; // thermal: how much of the slow light across the subject is taken away
  const { min, max, abs, sqrt, round, floor, fround } = Math;
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
  const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;

  // large arrays go round: new ones cost more than the sums done in them. What take gives still holds old numbers
  const spare = new Map(), take = n => spare.get(n)?.pop() || new Float32Array(n), give = (...all) => { for (const a of all) if (spare.has(a.length)) spare.get(a.length).push(a); else spare.set(a.length, [a]); };

  // the k-th smallest of the first n numbers of a, which are left in another order
  function nth(a, n, k) { let l = 0, r = n - 1; while (l < r) { const p = a[(l + r) >> 1]; let i = l, j = r; while (i <= j) { while (a[i] < p) i++; while (p < a[j]) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; } } if (k <= j) r = j; else if (k >= i) l = i; else break; } return a[k]; }

  // box blur, n times. share: the last division is a product with 1 / count, or a true division
  function blur(a, w, h, r, n = 2, share = true) {
    let s = a; const t = take(w * h), u = take(w * h), col = new Float32Array(w), full = 2 * r + 1, x0 = min(r + 1, w), x1 = max(x0, w - r);
    for (let k = 0; k < n; k++) {
      for (let y = 0; y < h; y++) { const o = y * w; let c = 0; for (let x = 0, e = min(r, w); x < e; x++) c += s[o + x];
        let x = 0; for (; x < x0; x++) { if (x + r < w) c += s[o + x + r]; t[o + x] = c / (min(w - 1, x + r) + 1); }
        for (; x < x1; x++) { c += s[o + x + r]; c -= s[o + x - r - 1]; t[o + x] = c / full; }
        for (; x < w; x++) { if (x + r < w) c += s[o + x + r]; if (x - r - 1 >= 0) c -= s[o + x - r - 1]; t[o + x] = c / (w - max(0, x - r)); } }
      col.fill(0);
      for (let y = -r; y < h; y++) { const p = (y + r) * w, q = (y - r - 1) * w, o = y * w, m = min(h - 1, y + r) - max(0, y - r) + 1, d = 1 / m, add = y + r < h, sub = y - r - 1 >= 0;
        if (y < 0) { if (add) for (let x = 0; x < w; x++) col[x] += t[p + x]; continue; }
        if (add && sub) { if (share) for (let x = 0; x < w; x++) { const c = fround(fround(col[x] + t[p + x]) - t[q + x]); col[x] = c; u[o + x] = c * d; } else for (let x = 0; x < w; x++) { const c = fround(fround(col[x] + t[p + x]) - t[q + x]); col[x] = c; u[o + x] = c / m; } }
        else { if (add) for (let x = 0; x < w; x++) col[x] += t[p + x]; if (sub) for (let x = 0; x < w; x++) col[x] -= t[q + x]; if (share) for (let x = 0; x < w; x++) u[o + x] = col[x] * d; else for (let x = 0; x < w; x++) u[o + x] = col[x] / m; } }
      s = u; }
    give(t); return u; }
  // a wide blur does not need every pixel: halved, blurred, brought back
  function wide(a, w, h, r) { const W = w >> 1, H = h >> 1, u = take(w * h), s = halved(a, w, h), b = blur(s, W, H, max(1, round(r / 2)));
    const xi = new Int32Array(w), xf = new Float64Array(w); for (let x = 0; x < w; x++) { let t = (x - .5) / 2; t = t < 0 ? 0 : t > W - 1.001 ? W - 1.001 : t; xi[x] = t | 0; xf[x] = t - xi[x]; }
    for (let y = 0; y < h; y++) { const v = clamp((y - .5) / 2, 0, H - 1.001), j = v | 0, g = v - j, g1 = 1 - g, q = j * W, n = y * w; for (let x = 0; x < w; x++) { const k = q + xi[x], f = xf[x], f1 = 1 - f; u[n + x] = (b[k] * f1 + b[k + 1] * f) * g1 + (b[k + W] * f1 + b[k + W + 1] * f) * g; } } give(s, b); return u; }
  function halved(a, w, h) { const W = w >> 1, H = h >> 1, o = take(W * H); for (let y = 0; y < H; y++) for (let x = 0, k = y * 2 * w, q = y * W; x < W; x++, k += 2) o[q + x] = (a[k] + a[k + 1] + a[k + w] + a[k + w + 1]) / 4; return o; }

  // half stretched, half equalised over the weighted pixels, so every subject owns every tone. In place
  function normalise(L, M, k, least = 0) { const H = new Float64Array(512), N = L.length; let S = 0; for (let i = 0; i < N; i += 2) { const b = L[i] * 511 | 0; H[b < 0 ? 0 : b > 511 ? 511 : b] += M[i]; S += M[i]; }
    const C = new Float32Array(512); let c = 0, lo = 0, hi = 511; for (let i = 0; i < 512; i++) { c += H[i]; C[i] = c / (S || 1); if (C[i] < .02) lo = i; if (C[i] < .98) hi = i; }
    const e = max(0, least * 511 - (hi - lo)) / 2; lo -= e; hi += e; k *= 1 - e / (least * 255.5 || 1); const span = hi - lo || 1, k1 = 1 - k;
    for (let i = 0; i < N; i++) { const b = min(511, max(0, L[i] * 511)); L[i] = k1 * min(1, max(0, (b - lo) / span)) + k * C[b | 0]; } return L; }
  // the ground's tone for the shade: smoothed first, so it falls into large patches
  function groundTone(L, M, w, h) { const N = w * h, Gm = take(N), x = take(N); for (let i = 0; i < N; i++) { Gm[i] = 1 - M[i]; x[i] = L[i] * Gm[i]; }
    const b = wide(Gm, w, h, 7), v = wide(x, w, h, 7); for (let i = 0; i < N; i++) v[i] = v[i] / max(b[i], .02);
    const a = b; let n = 0; for (let i = 0; i < N; i += 37) if (Gm[i] > .5) a[n++] = v[i];
    const flat = n ? 1 - ss(.12, .42, nth(a, n, n * .95 | 0) - nth(a, n, n * .05 | 0)) : NaN; for (let i = 0; i < N; i++) x[i] = clamp(v[i] * .8 + L[i] * .2);
    normalise(x, Gm, .55 * (1 - flat), .7); const up = .4 * flat; for (let i = 0; i < N; i++) x[i] = min(1, max(0, x[i] + up)); give(Gm, b, v); return x; } // an even backdrop stays even
  // connected areas. lab: whose is every place, 1.. ; out: how large each is, and how much of it touches the border
  function pieces(on, w, h) { const n = w * h, lab = new Int32Array(n), out = [], st = new Int32Array(n); for (let i = 0; i < n; i++) if (on[i] && !lab[i]) { const id = out.length + 1; let a = 0, e = 0, p = 1; st[0] = i; lab[i] = id;
    while (p) { const k = st[--p], x = k % w; a++; if (!x || x == w - 1 || k < w || k >= n - w) e++; if (x && on[k - 1] && !lab[k - 1]) { lab[k - 1] = id; st[p++] = k - 1; } if (x < w - 1 && on[k + 1] && !lab[k + 1]) { lab[k + 1] = id; st[p++] = k + 1; } if (k >= w && on[k - w] && !lab[k - w]) { lab[k - w] = id; st[p++] = k - w; } if (k < n - w && on[k + w] && !lab[k + w]) { lab[k + w] = id; st[p++] = k + w; } } out.push({ a, e }); } return { lab, out }; }

  // squared distance to the nearest place where (m > .5) == inside
  function far2(m, inside, w, h) { const n = w * h, f = take(n), v = new Int32Array(w), z = new Float32Array(w + 1), g = new Float32Array(w);
    // down and up the columns, whole rows at a time: how many steps to the nearest one
    for (let i = 0; i < w; i++) f[i] = m[i] > .5 == inside ? 0 : 1e6; for (let i = w; i < n; i++) f[i] = m[i] > .5 == inside ? 0 : f[i - w] + 1; for (let i = n - w - 1; i >= 0; i--) { const d = f[i + w] + 1; if (d < f[i]) f[i] = d; }
    for (let y = 0; y < h; y++) { const o = y * w; let any = false; for (let i = 0; i < w; i++) { const d = f[o + i]; if (d < 1e6) { any = true; g[i] = d * d; } else g[i] = 1e9; } if (!any) { f.fill(1e9, o, o + w); continue; }
      let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20; for (let i = 1; i < w; i++) { const gi = g[i]; if (gi == 1e9) continue; let a; for (; ;) { const j = v[k]; a = (gi + i * i - g[j] - j * j) / (2 * (i - j)); if (a <= z[k] && k > 0) k--; else break; } k++; v[k] = i; z[k] = a; z[k + 1] = 1e20; }
      k = 0; for (let i = 0; i < w; i++) { while (z[k + 1] < i) k++; const j = v[k], d = i - j; f[o + i] = d * d + g[j]; } } return f; }
  // signed distance to the contour in widths, > 0 inside; within a pixel of it the mask's own softness decides. Smoothed once
  function contourOf(m, w, h) { const a = far2(m, true, w, h), b = far2(m, false, w, h), n = w * h; for (let i = 0; i < n; i++) { let s = sqrt(b[i]) - sqrt(a[i]); if (abs(s) <= 1.01) s = (m[i] - .5) * 2; a[i] = s / w; } const o = blur(a, w, h, 1, 1); give(a, b); return o; }

  // no subject: the largest calm mass of one tone (a sky, water) becomes the figure
  function figure(L, w, h) { const n = w * h, B = blur(L, w, h, 8), f = 5, sw = w / f | 0, sh = h / f | 0, sn = sw * sh, s = new Float32Array(sn); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) s[y * sw + x] = B[y * f * w + x * f];
    const rough = new Float32Array(n); for (let i = 0; i < n; i++) rough[i] = abs(L[i] - B[i]); const E = blur(rough, w, h, 10, 1), srt = Float32Array.from(s).sort(), on = new Uint8Array(sn); let best = null;
    for (const q of [.2, .28, .36, .44, .56, .64, .72, .8]) { const g = q > .5 ? 1 : -1, th = srt[q * sn | 0]; for (let i = 0; i < sn; i++) on[i] = (s[i] - th) * g > 0 ? 1 : 0; const P = pieces(on, sw, sh);
      P.out.forEach((c, k) => { const f0 = c.a / sn; if (f0 < .06) return; let m = 0; for (let i = 0; i < sn; i++) if (P.lab[i] == k + 1) m += E[(i / sw | 0) * f * w + i % sw * f]; const sc = -abs(f0 - .28) * 2.2 - m / c.a * 9 + (g > 0 ? .12 : 0); if (!best || sc > best.sc) best = { sc, th, g, lab: P.lab, k: k + 1 }; }); }
    const M = new Float32Array(n); if (!best) return M; const { th, g } = best, keep = blur(Float32Array.from(best.lab, v => v == best.k ? 1 : 0), sw, sh, 2, 1); const soft = Float64Array.from(keep, v => ss(.1, .3, v));
    for (let y = 0; y < h; y++) { const q = min(sh - 1, y / f | 0) * sw; for (let x = 0; x < w; x++) { const i = y * w + x, k = soft[q + min(sw - 1, x / f | 0)]; if (k > 0) { let t = ((B[i] - th) * g + .02) / .04; t = t < 0 ? 0 : t > 1 ? 1 : t; M[i] = t * t * (3 - 2 * t) * k; } } }
    return M; }

  // the ghosts: one vector, repeated. S, S+d, S+2d. Never larger than the subject.
  function compose(M, w, h, asp) { const n = 72, m = round(n * asp), nm = n * m, g = new Uint8Array(nm), cut = { l: 0, r: 0, t: 0, b: 0 }; let x0 = n, x1 = 0, y0 = m, y1 = 0, A = 0;
    for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) if (M[min(h - 1, (y + .5) / n * w | 0) * w + ((x + .5) / n * w | 0)] > .5) { g[y * n + x] = 1; A++; x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); if (!x) cut.l++; if (x == n - 1) cut.r++; if (!y) cut.t++; if (y == m - 1) cut.b++; }
    if (!A) return null; const bw = x1 - x0 + 1, bh = y1 - y0 + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; for (const k in cut) cut[k] = cut[k] / (k == 'l' || k == 'r' ? m : n);
    const X = new Int32Array(n), O1 = new Uint8Array(nm), O2 = new Uint8Array(nm); // the subject moved by dx, dy and made s times as large
    const ras = (o, dx, dy, s) => { let tot = 0; for (let x = 0; x < n; x++) { const v = round(cx + (x - cx - dx) / s); X[x] = v >= x0 && v <= x1 ? v : -1; } o.fill(0); for (let y = 0; y < m; y++) { const Y = round(cy + (y - cy - dy) / s); if (Y < y0 || Y > y1) continue; for (let x = 0, q = y * n, p = Y * n; x < n; x++) if (X[x] >= 0 && g[p + X[x]]) { o[q + x] = 1; tot++; } } return tot; };
    let best = null; for (const r of [1, .86, .74]) for (let a = 0; a < 16; a++) for (const k of [.14, .2, .28, .36, .46, .58]) { const th = a / 8 * Math.PI, dx = Math.cos(th) * bw * k, dy = Math.sin(th) * bh * k, t1 = ras(O1, dx, dy, r), t2 = ras(O2, 2 * dx, 2 * dy, r * r); let u = 0, v1 = 0, v2 = 0, sx = 0, sy = 0;
      for (let y = 0, i = 0; y < m; y++) for (let x = 0; x < n; x++, i++) { const s = g[i], b = O1[i], c = O2[i]; if (s | b | c) { u++; sx += x; sy += y; if (!s) { if (b) v1++; else v2++; } } }
      let cv = 0; // a straight cut must not show: count the ghost's cells that stop at the photo's old border and are not hidden
      const E = (o, s, side) => side == 'l' ? cx + dx * o - cx * s : side == 'r' ? cx + dx * o + (n - 1 - cx) * s : side == 't' ? cy + dy * o - cy * s : cy + dy * o + (m - 1 - cy) * s;
      for (const [o, s, R] of [[1, r, O1], [2, r * r, O2]]) for (const side in cut) if (cut[side] > .04) { const v = side == 'l' || side == 'r', e = round(E(o, s, side)) + (side == 'l' || side == 't' ? 1 : -1), q = v ? m : n; if (e < 2 || e > (v ? n : m) - 3) continue; let c = 0; for (let i = 0; i < q; i++) { const k = v ? i * n + e : e * n + i; if (R[k] && !g[k]) c++; } cv += c / q; }
      const U = u / nm, F = A / nm, t = clamp(F * 2.1, .3, .58), in1 = t1 / (A * r * r), in2 = t2 / (A * r ** 4);
      const sc = -abs(U - t) * 2.4 - Math.hypot(sx / u / n - .5, sy / u / n - m / n / 2) * 2 - max(0, .5 - v1 / max(1, t1)) * 2.4 - max(0, .45 - v2 / max(1, t2)) * 1.6 - max(0, .9 - in1) * 1.6 - max(0, .75 - in2) * 1.1 - cv * 9 + abs(Math.sin(2 * th)) * .16 - (1 - r) * .45 - max(0, k - .4) * .8;
      if (!best || sc > best.sc) best = { sc, dx: dx / n, dy: dy / n, r, U }; }
    return best; }

  // TILES: clusters of places that open from the subject outwards. The heart stays closed, neighbours differ in material.
  function patch(D, L, M, w, h, oy, rows, has) { const nx = COLS / TC, ny = floor(rows / TR), ty = (rows - ny * TR) >> 1, tl = [], N = w * h; let mc = [0, 0, 0]; for (let i = 0; i < N; i += 7) for (let c = 0; c < 3; c++) mc[c] += D[i * 4 + c] / 255; mc = mc.map(v => v / Math.ceil(N / 7));
    const buf = new Float32Array(4096 + (w / nx | 0) * (TR * CV * w | 0)), rg = mc[0] - mc[1], bg = mc[2] - mc[1];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const X0 = round(i * w / nx), X1 = round((i + 1) * w / nx) - 3, Y0 = max(0, round((oy + (ty + j * TR) * CV) * w)), Y1 = min(h - 3, round((oy + (ty + (j + 1) * TR) * CV) * w)); let c = 0, n = 0, gr = 0, ra = 0;
      for (let y = Y0; y < Y1; y += 2) for (let x = X0; x < X1; x += 2) { const k = y * w + x, g = D[k * 4 + 1], l = L[k], p = (D[k * 4] - g) / 255 - rg, q = (D[k * 4 + 2] - g) / 255 - bg; buf[n++] = l; c += M[k]; gr += abs(l - L[k + 2]) + abs(l - L[k + 2 * w]); ra += sqrt(p * p + q * q); }
      const lo = n ? nth(buf, n, n * .04 | 0) : NaN, hi = nth(buf, n, n * .96 | 0); tl.push({ i, j, c: c / n, gr: gr / n, con: hi - lo, rare: ra / n }); }
    const at = (i, j) => i < 0 || j < 0 || i >= nx || j >= ny ? null : tl[j * nx + i], N4 = t => [at(t.i - 1, t.j), at(t.i + 1, t.j), at(t.i, t.j - 1), at(t.i, t.j + 1)], ND = t => [at(t.i - 1, t.j - 1), at(t.i + 1, t.j - 1), at(t.i - 1, t.j + 1), at(t.i + 1, t.j + 1)];
    for (const k of ['gr', 'con', 'rare']) { const a = tl.map(t => t[k]).sort((a, b) => a - b), q = a[a.length * .92 | 0] || 1; tl.forEach(t => t['n' + k] = clamp(t[k] / q)); } { const a = tl.map(t => t.rare).sort((a, b) => a - b), q0 = a[a.length >> 1], q1 = a[a.length * .97 | 0]; tl.forEach(t => t.rare2 = clamp((t.rare - q0) / (q1 - q0 + .02))); }
    for (const t of tl) { t.e = has ? 4 * t.c * (1 - t.c) : 0; const brd = !t.i || !t.j || t.i == nx - 1 || t.j == ny - 1; t.S = (has ? .55 * min(1, t.e * 1.6) + .25 * t.c + (t.c > .02 ? .2 * t.ngr + .12 * t.ncon : .1 * t.ngr + .12 * max(...N4(t).map(n => n ? min(1, n.c * 2) : 0))) : .3 * t.ncon + .7 * t.rare2) - (brd ? .3 : 0); }
    if (!has) { let f = tl[0], b = -1; for (const t of tl) { let v = 0; for (const o of tl) v += o.S * Math.exp(-((o.i - t.i) ** 2 + (o.j - t.j) ** 2) / 1.5); if (v > b) { b = v; f = t; } } for (const t of tl) t.S += .35 - .17 * Math.hypot((t.i - f.i) * .8, t.j - f.j); }
    { const v = t => has ? (t.c > .6 ? t.nrare + .7 * t.ncon + .5 * t.ngr : 0) : t.S + t.rare2, a = tl.filter(t => v(t) > 0).sort((p, q) => v(q) - v(p)); a.slice(0, has ? round(a.length * .16) : 2).forEach(t => t.rest = t.heart = 1); }
    // about a third of the places change, in clusters: the big ones on the contour of the subject, smaller and smaller away from it. Between them the photo stays whole
    const sd0 = round(mc[0] * 997) + round(mc[2] * 331), rn = t => { const v = Math.sin(t.i * 12.9 + t.j * 78.2 + sd0) * 43758.5; return v - floor(v); }, on = tl.filter(t => has ? t.c > .3 : t.heart);
    for (const t of tl) { t.far = min(...on.map(o => Math.hypot(o.i - t.i, o.j - t.j)), 20); t.can = !t.rest && (t.c < .8 || rn({ i: t.j + 2, j: t.i }) < .22); }
    const groups = [], heads = [], near = (t, k) => [...N4(t), ...ND(t)].some(n => n && n.k != null && n.k != k), left = tl.length * .33;
    [.40, .27, .16, .09, .05, .03].forEach((part, k) => { const want = [.8, .9, 1.2, 2, 3, 4][k], val = t => -abs(t.far - want) + 1.3 * rn({ i: t.i + k * 7, j: t.j }) - (!t.i || !t.j || t.i == nx - 1 || t.j == ny - 1 ? 1 : 0) - max(0, 5 - min(9, ...heads.map(o => Math.hypot(o.i - t.i, o.j - t.j)))) * .5;      // clusters keep apart
      const seed = tl.filter(t => t.can && t.k == null && !near(t, k)).sort((a, b) => val(b) - val(a))[0]; if (!seed) return; heads.push(seed); const mine = [seed]; seed.k = k;
      while (mine.length < round(left * part)) { const edge = new Set(mine.flatMap(N4).filter(t => t && t.can && t.k == null && !near(t, k))), pull = t => 1.1 * rn({ i: t.j + k, j: t.i + 3 }) - .45 * Math.hypot(t.i - seed.i, t.j - seed.j) - .25 * t.far + .4 * N4(t).filter(n => n && n.k == k).length; const t = [...edge].sort((a, b) => pull(b) - pull(a))[0]; if (!t) break; t.k = k; mine.push(t); }
      // some neighbours join: 2 x 2, 2 x 1, 1 x 2
      for (const t of mine) { if (t.g) continue; let size = [1, 1]; for (const [a, b, p] of [[2, 2, .6], [2, 1, .4], [1, 2, .3]]) { let ok = rn({ i: t.i + 11 * a, j: t.j + 5 * b }) < p; for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) { const o = at(t.i + x, t.j + y); ok = ok && o && o.k == k && !o.g; } if (ok) { size = [a, b]; break; } }
        const g = { i: t.i, j: t.j, a: size[0], b: size[1], t: [] }; for (let y = 0; y < g.b; y++) for (let x = 0; x < g.a; x++) { const o = at(t.i + x, t.j + y); o.g = g; g.t.push(o); } groups.push(g); } });
    // what a group shows: its own place, or a piece of the subject when there is nothing to see there. flat: how much of it would fall in one tone
    const px = (i, j) => clamp((oy + (ty + j * TR) * CV) * w | 0, 0, h - 1) * w + clamp(i / nx * w | 0, 0, w - 1), small = new Float32Array(256);
    const view = (g, ci, cj, z) => { let n = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const u = (x + .5) / 16 - .5, w1 = (y + .5) / 16 - .5; if (g.front && M[px(g.i + g.a / 2 + u * g.a, g.j + g.b / 2 + w1 * g.b)] > .5) continue; small[n++] = L[px(ci + u * g.a * z, cj + w1 * g.b * z)]; }
      if (n < 20) return null; const v = small.subarray(0, n).sort(), lo = v[n * .04 | 0], hi = v[n * .96 | 0], rg = max(hi - lo, .16), l0 = clamp((lo + hi) / 2 - rg / 2), gam = clamp(Math.log(.5) / Math.log(clamp((v[n >> 1] - l0) / rg, .1, .9)), .6, 1.7), bin = [0, 0, 0]; for (const q of v) { const t = clamp((q - l0) / rg) ** gam; bin[t < .38 ? 0 : t < .64 ? 1 : 2]++; }
      return { ci, cj, z, lo: l0, hi: l0 + rg, gam, mean: v[n >> 1], flat: max(...bin) / n }; };
    const busy = tl.filter(t => has ? t.c > .35 : 1).sort((a, b) => b.con + b.ngr - a.con - a.ngr).slice(0, 9), used = {}; groups.sort((p, q) => min(...p.t.map(t => t.far)) - min(...q.t.map(t => t.far)));
    groups.forEach((g, n) => { const c = g.t.reduce((a, t) => a + t.c, 0) / g.t.length, ci = g.i + g.a / 2, cj = g.j + g.b / 2, far = g.t[0].far; g.front = c > .02 && c < .8; g.see = null;
      const tries = [[ci, cj, 1], [ci, cj, .7], ...[0, 1, 2, 3, 4].map(k => busy[(n * 2 + k + sd0) % busy.length]).filter(Boolean).map((q, k) => { const z = (.55 + .3 * rn({ i: g.i + k, j: g.j })) * (g.a * g.b > 1 ? .8 : 1); return [clamp(q.i + .5, g.a * z / 2, nx - g.a * z / 2), clamp(q.j + .5, g.b * z / 2, ny - g.b * z / 2), z]; })];
      for (const q of tries) { const v = view(g, ...q); if (v && (!g.see || v.flat < g.see.flat)) g.see = v; if (g.see && g.see.flat < .62) break; } if (!g.see) return;
      const s = g.see, beside = new Set(g.t.flatMap(t => [...N4(t), ...ND(t)]).filter(t => t && t.g && t.g != g && t.g.m != null).map(t => t.g.m)); let bs = -1e9;
      for (let m = 0; m < 8; m++) { let v = [.75, .5, .5, .55 + .3 * s.mean, .85, .5 + .3 * (1 - s.mean), .6, .65][m] + .35 * rn({ i: g.i + m * 3, j: g.j }) - (beside.has(m) ? 4 : 0) - .22 * (used[m] || 0) + (far < 1.2 && (m == 0 || m == 4) ? .35 : 0); if (m != 0 && m != 3) v -= 6 * max(0, s.flat - .66); if (m == 2) v -= 5 * max(0, s.flat - .48) + (g.a * g.b > 3 ? .5 : 0); if (v > bs) { bs = v; g.m = m; } }
      used[g.m] = (used[g.m] || 0) + 1; g.rank = n / groups.length; g.dir = rn({ i: g.i, j: g.j + 9 }) * 4 | 0; });
    const X = new Float32Array(nx * ny * 3 * 4), hot = tl.reduce((a, t) => { const v = has ? (t.c > .6 ? t.nrare + .7 * t.ncon + .5 * t.ngr : t.c * .5) : t.S; return v > a.v ? { v, t } : a; }, { v: -9 }).t, put = (x, y, v) => X.set(v, (y * nx + x) * 4);
    // PATCHWORK: one of six materials for every place, never the same as the ones above and on the left
    const pt = []; for (const t of tl) { let k = rn({ i: t.i * 2, j: t.j + 4 }) * 6 | 0; const L = t.i ? pt[t.j * nx + t.i - 1] : -1, U = t.j ? pt[(t.j - 1) * nx + t.i] : -1; if (rn({ i: t.j, j: t.i * 3 }) < .3 && L >= 0 && L != U) k = L; else while (k == L || k == U) k = (k + 1) % 6; pt.push(k); }
    // three rows of numbers per place: when it opens, material, subject in front, wipe + 4 x sides joined to a neighbour | tones, zoom | where it looks, patchwork
    tl.forEach(t => { const g = t.g && t.g.see ? t.g : null, v = g && g.see, x = g && t.i - g.i, y = g && t.j - g.j; put(t.i, t.j, g ? [.02 + g.rank * .88, g.m, g.front ? 1 : 0, g.dir + 4 * ((x > 0) + 2 * (x < g.a - 1) + 4 * (y > 0) + 8 * (y < g.b - 1))] : [9, 0, 0, 0]); put(t.i, ny + t.j, g ? [v.lo, v.hi, v.gam, v.z] : [0, 1, 1, 1]);
      put(t.i, 2 * ny + t.j, [g ? v.ci - .5 + (x + .5 - g.a / 2) * v.z : t.i, g ? v.cj - .5 + (y + .5 - g.b / 2) * v.z : t.j, t.heart ? 6 : pt[t.j * nx + t.i], rn({ i: t.i + 3, j: t.j * 2 })]); });
    return { nx, ny, ty, X, hot }; }

  const half = (() => { const f = new Float32Array(1), i = new Uint32Array(f.buffer); return v => { f[0] = v; const x = i[0] + 0x1000, s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | ((x >> 13) & 1023); }; })(); // a number in 16 bits, rounded
  // from one grid to another: which two cells of k, and how much of the second, for each of N
  const between = (N, k, last) => { const i = new Int32Array(N), f = new Float64Array(N); for (let q = 0; q < N; q++) { const v = min(k - 1, max(0, (q + .5) * k / N - .5)); i[q] = min(last, v | 0); f[q] = v - i[q]; } return [i, f]; };
  function resize(A, w, h, W, H) { const o = new Float32Array(W * H), [xi, xf] = between(W, w, w - 2), [yi, yf] = between(H, h, h - 2); for (let j = 0; j < H; j++) { const f = yf[j], f1 = 1 - f, a = yi[j] * w, p = j * W; for (let i = 0; i < W; i++) { const g = xf[i], g1 = 1 - g, k = a + xi[i]; o[p + i] = (A[k] * g1 + A[k + 1] * g) * f1 + (A[k + w] * g1 + A[k + w + 1] * g) * f; } } return o; }
  // both fields settle together: black cells, then red ones. runs: the free stretches of every row
  function relax(U, V, fix, w, h, times) { const runs = [], from = new Int32Array(h + 1); for (let j = 0; j < h; j++) { from[j] = runs.length; for (let i = 0, o = j * w; i < w; i++) if (!fix[o + i]) { const a = i; while (!fix[o + i]) i++; runs.push(o + a, o + i); } } from[h] = runs.length; const R = Int32Array.from(runs);
    for (let k = 0; k < times; k++) for (let c = 0; c < 2; c++) for (let j = 1; j < h - 1; j++) { const odd = (j * w + 1 + ((j + c) & 1)) & 1; for (let r = from[j], e = from[j + 1]; r < e; r += 2) for (let q = R[r] + ((R[r] ^ odd) & 1), z = R[r + 1]; q < z; q += 2) { const u = U[q], v = V[q]; U[q] = u + 1.85 * ((U[q - 1] + U[q + 1] + U[q - w] + U[q + w]) / 4 - u); V[q] = v + 1.85 * ((V[q - 1] + V[q + 1] + V[q - w] + V[q + w]) / 4 - v); } } }
  // the bands: a current that goes round the subject. S: distance to it. flow: how far the current moves every place, down and across
  function readCurrent({ W, H, small: d }, mask) { const n = W * H; let M = new Float32Array(n), has = 0;
    if (mask) { const q = mask.small; let s = 0; for (let i = 0; i < n; i++) { M[i] = q[i * 4] / 255; s += M[i]; } has = s / n > .015 && s / n < .9 ? 1 : 0; }
    if (!has) { const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = (.3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2]) / 255; const l = blur(L, W, H, 12, 2, false); L.set(l); const t = nth(L, n, n * .66 | 0); for (let i = 0; i < n; i++) M[i] = min(1, max(0, (l[i] - t) * 30 + .5)); } // the light mass of the photo when there is no subject
    const a = far2(M, false, W, H), b = far2(M, true, W, H); for (let i = 0; i < n; i++) a[i] = max(-2, min(2, (fround(sqrt(a[i])) - fround(sqrt(b[i]))) / W)); const S = blur(a, W, H, 1, 2, false);
    let far = 0; const ins = new Uint8Array(n); for (let i = 0; i < n; i++) { if (S[i] > 0) ins[i] = 1; if (-S[i] > far) far = -S[i]; }
    let x0 = W, x1 = 0, mx = 0, my = 0, m = 0, xx = 0, yy = 0, xy = 0; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (M[j * W + i] > .5) { if (i < x0) x0 = i; if (i > x1) x1 = i; mx += i; my += j; m++; xx += i * i; yy += j * j; xy += i * j; }
    mx /= m; my /= m; xx = xx / m - mx * mx; yy = yy / m - my * my; xy = xy / m - mx * my; const side = x0 / W > 1 - x1 / W ? -1 : 1, ax = .5 * Math.atan2(2 * xy, xx - yy), an = Math.hypot(xx - yy, 2 * xy) / (xx + yy || 1);
    // the lines run along a long subject; past a round one they stand up, leaning to the free side
    const dir = !has ? -.5 : an > .45 ? ax + .2 : -side * 1.15;
    // the pieces of the subject, and the centre of each
    const { lab, out } = pieces(ins, W, H), cs = out.map(o => [o.a, 0, 0]); for (let j = 0, k = 0; j < H; j++) for (let i = 0; i < W; i++, k++) if (lab[k]) { const c = cs[lab[k] - 1]; c[1] += i; c[2] += j; } for (const c of cs) { c[1] /= c[0]; c[2] /= c[0]; }
    // stream functions on a padded domain: constant on every piece of the subject. x and y are harmonic, so their displacements are too
    const P = .3 * W; let X = null, Y = null, pw, ph, sq; for (const [g, times] of [[8, 120], [4, 50], [2, 24]]) { const w = round((W + 2 * P) / g), h = round((H + 2 * P) / g), f = new Uint8Array(w * h), U = X ? resize(X, pw, ph, w, h) : new Float32Array(w * h), V = Y ? resize(Y, pw, ph, w, h) : new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = j * w + i, u = (i + .5) * g - P, v = (j + .5) * g - P; if (!i || !j || i == w - 1 || j == h - 1) { f[o] = 1; U[o] = 0; V[o] = 0; } else if (u >= 0 && v >= 0 && u < W && v < H) { const l = lab[(v | 0) * W + (u | 0)]; if (l && cs[l - 1][0] > n * .0008) { f[o] = 1; U[o] = cs[l - 1][1] - u; V[o] = cs[l - 1][2] - v; } } }
      relax(U, V, f, w, h, times); X = U; Y = V; pw = w; ph = h; sq = g; }
    const axis = N => { const i = new Int32Array(N), f = new Float64Array(N); for (let q = 0; q < N; q++) { const u = (q + .5 + P) / sq - .5; i[q] = u; f[q] = u - i[q]; } return [i, f]; }, [xi, xf] = axis(W), [yi, yf] = axis(H), flow = new Uint16Array(n * 4);
    for (let j = 0; j < H; j++) { const g = yf[j], g1 = 1 - g, p = yi[j] * pw; for (let i = 0; i < W; i++) { const f = xf[i], f1 = 1 - f, k = p + xi[i], q = k + pw, o = (j * W + i) * 4; flow[o] = half(((Y[k] * f1 + Y[k + 1] * f) * g1 + (Y[q] * f1 + Y[q + 1] * f) * g) / W); flow[o + 1] = half(((X[k] * f1 + X[k + 1] * f) * g1 + (X[q] * f1 + X[q + 1] * f) * g) / W); flow[o + 2] = half(S[j * W + i]); } }
    let big = [0, mx, my]; for (const c of cs) if (c[0] > big[0]) big = c; // the main piece anchors the lines
    return { maps: { flow: [W, H, flow] }, facts: { far, kN: [-Math.sin(dir), Math.cos(dir)], kP: [big[2] / W, big[1] / W] } }; }

  // the photo's own accent colour
  function accent(D, M, N) { const H = new Float64Array(36); for (let i = 0; i < N; i += 5) { const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2], mx = max(r, g, b), d = mx - min(r, g, b); if (d < 12) continue;
      const h = floor(((mx == r ? (g - b) / d : mx == g ? 2 + (b - r) / d : 4 + (r - g) / d) * 6 + 36) % 36), v = (d / 255) ** 2 * (M[i] > .5 ? 3 : 1); for (let k = -2; k < 3; k++) H[(h + k + 36) % 36] += v * (3 - abs(k)); }
    let b = 0; for (let i = 0; i < 36; i++) if (H[i] > H[b]) b = i; const h = (b + .5) / 6, f = n => { const k = (n + h) % 6; return 1 - max(0, min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)].map((v, i) => mix(.10, [.98, .72, .92][i], v)); }

  // ================= TONE INK and CONTOUR: worked out on a quarter of the size (250 wide) =================
  // ink starts at the seeds and always takes the next cheapest neighbour, so it is a few connected areas at any amount; the answer is each place's turn, 0..1
  function pour(cost, ok, w, h, seeds) { const n = w * h, r = new Float32Array(n).fill(-1), on = new Uint8Array(n), next = new Int32Array(n), H = new Int32Array(257).fill(-1), E = new Int32Array(257); let tot = 0, c = 0; for (let i = 0; i < n; i++) tot += ok[i];
    const put = (k, lo) => { let l = cost[k] * 256 | 0; l = l < lo ? lo : l > 256 ? 256 : l; on[k] = 1; next[k] = -1; if (H[l] < 0) H[l] = k; else next[E[l]] = k; E[l] = k; }; for (const k of seeds) put(k, 0);
    for (let l = 0; l < 257; l++) for (let k = H[l]; k >= 0; k = next[k]) { const x = k % w; r[k] = c++ / tot; if (x && ok[k - 1] && !on[k - 1]) put(k - 1, l); if (x < w - 1 && ok[k + 1] && !on[k + 1]) put(k + 1, l); if (k >= w && ok[k - w] && !on[k - w]) put(k - w, l); if (k + w < n && ok[k + w] && !on[k + w]) put(k + w, l); }
    // what lies outside takes its neighbour's turn, so that the edge of the subject is not an edge of the ink
    for (let i = 0; i < n; i++) if (ok[i] && r[i] < 0) r[i] = 1; for (let t = 0; t < 4; t++) { const v = []; for (let k = w; k < n - w; k++) if (r[k] < 0) { let s = 0, m = 0; if (r[k - 1] >= 0) { s += r[k - 1]; m++; } if (r[k + 1] >= 0) { s += r[k + 1]; m++; } if (r[k - w] >= 0) { s += r[k - w]; m++; } if (r[k + w] >= 0) { s += r[k + w]; m++; } if (m) v.push(k, s / m); } for (let j = 0; j < v.length; j += 2) r[v[j]] = v[j + 1]; }
    for (let i = 0; i < n; i++) if (r[i] < 0) r[i] = 1; return r; }
  // islands and tendrils smaller than r go, large shapes keep their edges
  function tidy(a, w, h, r) { const pass = (a, sg) => { for (const [n, m, d, e] of [[w, h, 1, w], [h, w, w, 1]]) { const o = new Float32Array(w * h); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let v = -9; const q = j * e, k1 = i + r < n ? i + r : n - 1; for (let k = i > r ? i - r : 0; k <= k1; k++) { const u = sg * a[q + k * d]; if (u > v) v = u; } o[q + i * d] = sg * v; } a = o; } return a; }; return pass(pass(pass(pass(a, -1), 1), 1), -1); }
  // quiet.data: the turn in which the ink reaches each place, and the distance to the subject without its small holes
  function inkAndLine(M, T, L, D, sd, w2, h2, w, h, hp, has, W3, H3) { const W1 = w >> 2, H1 = h >> 2, n = W1 * H1, m = new Float32Array(n), tm = new Float32Array(n), l = new Float32Array(n), inn = new Uint8Array(n);
    for (let y = 0; y < H1; y++) for (let x = 0; x < W1; x++) { let a = 0, b = 0, c = 0; const o = y * W1 + x; for (let j = 0; j < 4; j++) for (let k = (y * 4 + j) * w + x * 4 + (j & 1), e = k + 4; k < e; k += 2) { a += M[k]; b += T[k] * M[k]; c += L[k]; } m[o] = a / 8; tm[o] = b / 8; l[o] = c / 8; inn[o] = a > 4 ? 1 : 0; }
    // TONE: the subject is dipped in ink. It rises from the lower outline, leaning to the shaded side, and its edge follows light and dark. One pool, two at most, without holes. A photo without a subject: its foreground
    const ok = new Uint8Array(n), S = new Float32Array(n).fill(1), nb = blur(has ? m : m.map(() => 1), W1, H1, 6), t = blur(has ? tm : l, W1, H1, 6); for (let i = 0; i < n; i++) t[i] /= max(.05, nb[i]);
    const P = has ? pieces(inn, W1, H1) : { lab: new Int32Array(n).fill(1), out: [{ a: n }] }; { const all = P.out.reduce((s, o) => s + o.a, 0), big = P.out.map((o, i) => [o.a, i + 1]).sort((p, q) => q[0] - p[0]).filter((o, i) => i < 4 && (!i || o[0] > all * .10)), cost = new Float32Array(n), up = new Float32Array(n), seeds = [], top = [];
      for (const [a, id] of big) { let c = 0, dx = 0, e = 0, bx = 0; for (let i = 0; i < n; i++) if (P.lab[i] == id) { const x = i % W1, d = max(0, 1 - t[i]) ** 2, b = max(0, t[i]) ** 2; c += d; dx += x * d; e += b; bx += x * b; }
        const vx = has ? clamp((dx / c - bx / e) / sqrt(a) * 2, -.5, .5) || 0 : 0, q = Math.hypot(vx, 1), at = i => ((i % W1) * vx + (i / W1 | 0)) / q; let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) if (P.lab[i] == id) { ok[i] = 1; const u = at(i); if (u < lo) lo = u; if (u > hi) hi = u; } const H = new Float32Array(129); for (let i = 0; i < n; i++) if (P.lab[i] == id) H[min(127, (at(i) - lo) / (hi - lo || 1) * 128 | 0)] += 1 / a; for (let k = 127; k >= 0; k--) H[k] += H[k + 1];
        let b = -1; for (let i = 0; i < n; i++) if (P.lab[i] == id) { const z = (at(i) - lo) / (hi - lo || 1) * 128, k = min(127, z | 0); up[i] = mix(H[k], H[k + 1], z - k); cost[i] = clamp(up[i] * .78 + t[i] * (has ? .19 : .22)); if (b < 0 || cost[i] < cost[b]) b = i; if (up[i] > .72) top.push(i); } seeds.push(b); }
      // a second foot of the same body, far enough from the first
      if (has && big.length == 1) { let b = -1; for (let i = 0; i < n; i++) if (ok[i] && abs(i % W1 - seeds[0] % W1) > W1 * .14 && up[i] < .16 && (b < 0 || cost[i] < cost[b])) b = i; if (b >= 0) seeds.push(b); }
      for (let go = 0; go < 2; go++) { const r = pour(cost, ok, W1, H1, seeds); if (go || seeds.length < 2 || pieces(r.map((v, i) => ok[i] && v < .36 ? 1 : 0), W1, H1).out.every(o => o.a <= 20 || o.a > all * .04)) { // holes: what the ink has gone round belongs to it
          for (let i = 0; i < n; i++) r[i] = 1 - r[i]; const f = new Float32Array(n).fill(-1), H = Array.from({ length: 257 }, () => []); for (const k of top) { f[k] = 1 - r[k]; H[min(256, r[k] * 256 | 0)].push(k); } for (let l = 0; l < 257; l++) { const b = H[l]; for (let j = 0; j < b.length; j++) { const k = b[j], x = k % W1; for (let e = 0; e < 4; e++) { const z = e == 0 ? (x ? k - 1 : -1) : e == 1 ? (x < W1 - 1 ? k + 1 : -1) : e == 2 ? k - W1 : k + W1; if (z < 0 || z >= n || !ok[z] || f[z] >= 0) continue; f[z] = min(f[k], 1 - r[z]); H[max(l, min(256, r[z] * 256 | 0))].push(z); } } }
          for (let i = 0; i < n; i++) S[i] = ok[i] ? (f[i] < 0 ? 1 - r[i] : f[i]) : 1 - r[i]; break; } seeds.pop(); } }
    const S1 = blur(tidy(S, W1, H1, 2), W1, H1, 1);
    // how much of it: a third, less of a very large subject. Where the heart sits high in the body it is a face: the ink stays well under it
    let dip = .20; if (has) { let a = 0; for (let i = 0; i < n; i++) a += inn[i]; const k = min(H1 - 1, hp[1] * W1 | 0) * W1 + min(W1 - 1, hp[0] * W1 | 0); dip = clamp(min(.35, ok[k] ? (S1[k] < .385 ? .33 : max(.20, S1[k] - .26)) : 1, .13 * n / a), .16, .35); }
    // its pace: equal turns of the knob, equal area
    { const B = 400, c = new Float32Array(B + 2); for (let i = 0; i < n; i++) if (ok[i] && S1[i] < dip) c[(S1[i] / dip * B | 0) + 1]++; for (let i = 1; i <= B; i++) c[i] += c[i - 1]; const z = c[B] || 1; for (let i = 0; i < n; i++) { const u = S1[i] / dip * B, k = u | 0; if (k < B) S1[i] = dip * (.15 * u / B + .85 * mix(c[k], c[k + 1], u - k) / z); } }
    // the contour does not go round small holes, nor into those that open through a thin gap: there the distance says inside
    const deep = new Uint8Array(n); for (let y = 0; y < H1; y++) for (let x = 0; x < W1; x++) deep[y * W1 + x] = sd[y * 2 * w2 + x * 2] < -.0042 ? 1 : 0; const hl = pieces(deep, W1, H1), hole = new Uint8Array(n); for (let y = 2; y < H1 - 2; y++) for (let x = 2; x < W1 - 2; x++) { const k = y * W1 + x, p = hl.lab[k] && hl.out[hl.lab[k] - 1]; if (p && !p.e && p.a < n * .006) for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) hole[k + j * W1 + i] = 1; }
    const F = new Uint16Array(W3 * H3 * 2), ax = (N, k) => { const i = new Int32Array(N), f = new Float32Array(N); for (let q = 0; q < N; q++) { const v = clamp((q + .5) * k / N - .5, 0, k - 1.001); i[q] = v; f[q] = v - i[q]; } return [i, f]; }, [xi, xf] = ax(W3, W1), [yi, yf] = ax(H3, H1), [Xi, Xf] = ax(W3, w2), [Yi, Yf] = ax(H3, h2);
    const get = (A, k, W, f, g) => (A[k] * (1 - f) + A[k + 1] * f) * (1 - g) + (A[k + W] * (1 - f) + A[k + W + 1] * f) * g; for (let y = 0; y < H3; y++) for (let x = 0; x < W3; x++) { const o = (y * W3 + x) * 2, k = yi[y] * W1 + xi[x], d = get(sd, Yi[y] * w2 + Xi[x], w2, Xf[x], Yf[y]); F[o] = half(get(S1, k, W1, xf[x], yf[y])); F[o + 1] = half(hole[k] && d < .012 ? .012 : d); }
    // mean colours, straight from the photo: the ground beside the subject, the subject, its shadows
    const sum = [[0, 0, 0, 1e-6], [0, 0, 0, 1e-6], [0, 0, 0, 1e-6]]; for (let i = 0; i < w * h; i += 61) { const s = M[i] < .5 ? sum[0] : T[i] > .4 ? sum[1] : T[i] < .35 ? sum[2] : null; if (!s) continue; for (let c = 0; c < 3; c++) s[c] += D[i * 4 + c] / 255; s[3]++; }
    const [ground, her, dark] = sum.map(s => s.slice(0, 3).map(v => v / s[3])); let across = 1; if (has) { const a = new Int32Array(P.out.length + 1).fill(W1), b = new Int32Array(P.out.length + 1).fill(-1); for (let i = 0; i < n; i++) { const p = P.lab[i], x = i % W1; if (p) { if (x < a[p]) a[p] = x; if (x > b[p]) b[p] = x; } } let s = 0, z = 0; P.out.forEach((o, i) => { s += o.a * (b[i + 1] - a[i + 1]) / W1; z += o.a; }); across = s / (z || 1); }      // how wide the subject's pieces are, on average
    return { data: F, wide: across, cols: { ground, her, dark }, dip }; }

  // the engine's noise: 256 x 256 bytes
  const noise = () => { const o = new Uint8Array(65536); let s = 12345; for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; o[i] = s >>> 24; } return o; };
  // PRINT: the ink spreads by the shader's own noise. Its levels are counted here, so that the same amount is the same share of any photo's ground
  function spread(G, M, w, asp, seed, area, gh) { const N = noise(), t = (x, y) => N[(y & 255) * 256 + (x & 255)] / 255, sm = v => v * v * (3 - 2 * v), vn = (x, y) => { let i = floor(x), j = floor(y); const X = i + sm(x - i) + seed * 256, Y = j + sm(y - j) + seed * 256; i = floor(X); j = floor(Y); const f = X - i, g = Y - j; return mix(mix(t(i, j), t(i + 1, j), f), mix(t(i, j + 1), t(i + 1, j + 1), f), g); };
    const a = seed * 40.7, lean = [Math.cos(a), Math.sin(a)], v = []; for (let j = 0; j < 40; j++) for (let i = 0; i < 48; i++) { const x = (i + .5) / 48, y = (j + .5) / 40 * asp, k = (y * w | 0) * w + (x * w | 0); if (M[k] > .5) continue; const n = .66 * vn(x * 2.3 + 11, y * 2.3 + 11) + .22 * vn(x * 5.7 + 5, y * 5.7 + 5) + .12 * vn(x * 21 + 2, y * 21 + 2); v.push(.2 * (G[k] - .5) - (n - .5) * 2.1 + 1.15 * ((x - .5) * lean[0] + (y / asp - .5) * lean[1])); }
    return { lean, levels: Float64Array.from(v).sort().reverse(), most: clamp(.44 / max(.3, 1 - area - .5 * max(0, (gh ? gh.U : area) - area)), .40, .66) }; }

  function readPhoto(photo) {
    const { w, h, asp, big: D } = photo, N = w * h, L = new Float32Array(N); let sum = 0;
    for (let i = 0, k = 0; i < N; i++, k += 4) L[i] = (.299 * D[k] + .587 * D[k + 1] + .114 * D[k + 2]) / 255; for (let i = 0; i < N; i += 7) sum = (sum * 31 + D[i * 4]) % 99991;
    // half size: light and its edges
    const w2 = w >> 1, h2 = h >> 1, n2 = w2 * h2, l2 = halved(L, w, h), l1 = blur(l2, w2, h2, 1), edges = new Float32Array(n2); for (let j = 1; j < h2 - 1; j++) for (let i = 1; i < w2 - 1; i++) { const k = j * w2 + i, a = l1[k + 1] - l1[k - 1], b = l1[k + w2] - l1[k - w2]; edges[k] = a * a + b * b; }
    const lq = v => nth(l2, n2, n2 * v | 0), l01 = lq(.01), l50 = lq(.5), l99 = lq(.99);
    // exposure: OKLab lightness of one pixel in 71
    const bright = new Float64Array(Math.ceil(N / 71)), of = new Float64Array(256).map((_, i) => lin(i / 255)); for (let i = 0, q = 0; i < N; i += 71, q++) { const r = of[D[i * 4]], g = of[D[i * 4 + 1]], b = of[D[i * 4 + 2]]; bright[q] = .2105 * Math.cbrt(.4122 * r + .5363 * g + .0514 * b) + .7936 * Math.cbrt(.2119 * r + .6807 * g + .1074 * b) - .0041 * Math.cbrt(.0883 * r + .2817 * g + .63 * b); }
    return { photo, D, L, w, h, asp, sum, edges, bright, gr: [l01, l99, clamp((l50 - l01) / (l99 - l01 || 1), .2, .8)] };
  }

  // tones: absolute tone steered by local contrast
  function subjectTone(L, M, w, h, area) { const N = w * h, T = take(N), r = round(w * .03 * sqrt(area / .25) + 6); for (let i = 0; i < N; i++) T[i] = L[i] * M[i];
    const mb = wide(M, w, h, r), s2 = wide(T, w, h, r); for (let i = 0; i < N; i++) s2[i] = .5 + L[i] - s2[i] / max(mb[i], .02); T.set(L); normalise(T, M, 0); normalise(s2, M, 0); for (let i = 0; i < N; i++) T[i] = min(1, max(0, (T[i] + .5 * (s2[i] - .5) + .4) / 1.8)); give(mb, s2); return normalise(T, M, .6); }
  // several figures: whose is every pixel
  function whose({ data: d, width: fw, height: fh }, nf, w, h) { const who = new Uint8Array(w * h), xs = new Int32Array(w).map((_, x) => (x + .5) / w * fw | 0); for (let y = 0, i = 0; y < h; y++) { const q = ((y + .5) / h * fh | 0) * fw; for (let x = 0; x < w; x++, i++) { const k = (q + xs[x]) * 4; let b = 0; for (let f = 1; f < nf; f++) if (d[k + f] > d[k + b]) b = f; who[i] = b; } } return who; }
  // and each one's own tones, so that a dark horse beside a white one also has its lights: stretched, a little equalised, as for the whole subject
  function ownTones(T, M, who, nf) { const N = T.length, H = Array.from({ length: nf }, () => new Float64Array(512)); for (let i = 0; i < N; i += 2) H[who[i]][T[i] * 511 | 0] += M[i];
    const map = H.map(h => { const sum = h.reduce((a, b) => a + b, 0) || 1; let c = 0, lo = 0, hi = 511; const C = h.map((v, i) => { c += v / sum; if (c < .02) lo = i; if (c < .98) hi = i; return c; }); return C.map((c, i) => mix(i / 511, .7 * clamp((i - lo) / (hi - lo || 1)) + .3 * c, .75)); });
    for (let i = 0; i < N; i++) if (M[i] > 0) T[i] = map[who[i]][T[i] * 511 | 0]; }
  function packed(G, M, T, L) { const N = M.length, o = new Uint8Array(N * 4); for (let i = 0, k = 0; i < N; i++, k += 4) { const m = M[i]; o[k] = G[i] * (1 - m) * 255; o[k + 1] = m * 255; o[k + 2] = T[i] * m * 255; o[k + 3] = L[i] * 255; } return o; }
  // the subject's box and centre
  function middle(m, w, h) { let x0 = 1, y0 = 1, x1 = 0, y1 = 0, cx = 0, cy = 0, A = 0; for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (m[y * w + x] > .5) { const u = x / w, v = y / h; if (u < x0) x0 = u; if (v < y0) y0 = v; if (u > x1) x1 = u; if (v > y1) y1 = v; cx += u; cy += v; A++; } return A ? { bw: x1 - x0, bh: y1 - y0, cx: cx / A, cy: cy / A } : { bw: .7 - .3, bh: .7 - .3, cx: .5, cy: .5 }; }
  // where the eye goes: the most drawing in one place
  function busiest(edges, m, w, h, has) { const n = w * h, a = take(n); for (let i = 0; i < n; i++) a[i] = sqrt(edges[i]) * (has ? .12 + m[i] : 1); const d = blur(a, w, h, w / 24 | 0); let b = 0; for (let i = 0; i < n; i++) if (d[i] > d[b]) b = i; give(a, d); return [b % w / w, (b / w | 0) / h]; }
  // how deep inside each figure
  function depths({ data: d, width: fw, height: fh }, nf, w, h) { const n = w * h, third = (N, k) => new Int32Array(N * 3).map((_, i) => ((i / 3 | 0) + (i % 3 + .5) / 3) / N * k | 0), xs = third(w, fw), ys = third(h, fh), sums = Array.from({ length: 4 }, () => new Float32Array(n)), [s0, s1, s2, s3] = sums, o = new Float32Array(n * 4).fill(-2);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let v0 = 0, v1 = 0, v2 = 0, v3 = 0; for (let b = 0; b < 3; b++) { const q = ys[y * 3 + b] * fw; for (let c = 0; c < 3; c++) { const k = (q + xs[x * 3 + c]) * 4; v0 += d[k]; v1 += d[k + 1]; v2 += d[k + 2]; v3 += d[k + 3]; } } s0[i] = v0 / 2295; s1[i] = v1 / 2295; s2[i] = v2 / 2295; s3[i] = v3 / 2295; }
    for (let f = 0; f < nf; f++) { const q = contourOf(sums[f], w, h); for (let i = 0; i < n; i++) o[i * 4 + f] = q[i]; give(q); } return o; }
  // THERMAL: the levels are counted on the subject, so that every photo gets its darks, its warm middle and its cold lights
  function warmth(M, T, who, nf, w, h) { const w4 = w >> 2, h4 = h >> 2, n4 = w4 * h4, m4 = new Float32Array(n4), t4 = new Float32Array(n4); for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const q = y * w4 + x; for (let e = 0; e < 4; e++) { const i = (y * 4 + 1 + (e & 2)) * w + x * 4 + 1 + (e & 1) * 2; m4[q] += M[i] / 4; t4[q] += T[i] * M[i] / 4; } }
    const ta = blur(t4, w4, h4, 2), ma = blur(m4, w4, h4, 2), tb = blur(t4, w4, h4, 15), mb = blur(m4, w4, h4, 15), v = new Float64Array(n4);
    const levels = f => { let n = 0; for (let i = 0; i < n4; i += nf > 1 ? 1 : 3) if (m4[i] > .5 && (nf < 2 || who[(((i / w4 | 0) * 4 + 1) * w) + (i % w4) * 4 + 1] == f)) v[n++] = ta[i] / max(.1, ma[i]) - HEAT * (tb[i] / max(.05, mb[i]) - .5); const u = [.12, .40, .72, .97].map(k => n ? nth(v, n, (n - 1) * k | 0) : k); for (let i = 1; i < 4; i++) u[i] = max(u[i], u[i - 1] + .02); return u; }, own = Array.from({ length: nf }, (_, f) => levels(f)); return [0, 1, 2, 3].flatMap(f => own[f < nf ? f : 0]); }
  // how much of the picture each figure takes: the side of its square
  function sizes(M, who, nf, area) { if (nf < 2) return [1]; const N = M.length, c = [0, 0, 0, 0]; for (let i = 0; i < N; i += 7) if (M[i] > .5) c[who[i]] += 7; return c.slice(0, nf).map(a => sqrt(a / N / area)); }
  function maskOf(d) { const M = new Float32Array(d.length / 4); let a = 0; for (let i = 0; i < M.length; i++) a += M[i] = d[i * 4] / 255; return [M, a / M.length]; }
  const lowest = a => { let v = 0; for (let i = 0; i < a.length; i++) if (a[i] < v) v = a[i]; return v; };
  // exposure: OKLab percentiles, and the median of the ground
  function exposure(bright, M) { const n = bright.length, g = new Float64Array(n), a = bright.slice(); let k = 0; for (let q = 0; q < n; q++) if (M[q * 71] < .5) g[k++] = bright[q]; const lo = mix(nth(a, n, n * .005 | 0), .12, .3), hi = mix(nth(a, n, n * .995 | 0), .97, .3); return { lohi: [lo, hi], med: clamp(((k ? nth(g, k, k >> 1) : NaN) - lo) / (hi - lo), .08, .92) }; }
  const share = M => { let a = 0; for (let i = 0; i < M.length; i++) a += M[i]; return a / M.length; };

  function readSubject(P, mask, figs) {
    const { D, L, w, h, asp, sum, edges, bright } = P, w2 = w >> 1, h2 = h >> 1; let [M, area] = mask ? maskOf(mask.big) : [null, 0]; const has = area > .004; if (!has) { M = figure(L, w, h); area = share(M); }
    const T = subjectTone(L, M, w, h, area), G = groundTone(L, M, w, h), nf = has && figs && figs.count > 1 ? min(4, figs.count) : 1, who = nf > 1 ? whose(figs, nf, w, h) : null; if (who) ownTones(T, M, who, nf);
    const m2 = halved(M, w, h), sd = contourOf(m2, w2, h2), rows = Math.ceil(asp / CV), oy = (asp - rows * CV) / 2, pt = patch(D, L, M, w, h, oy, rows, has), gh = compose(M, w, h, asp), { bw, bh, cx, cy } = middle(m2, w2, h2);
    // its heart
    const hot = busiest(edges, m2, w2, h2, has), H = pt.hot, hx = mix((H.i + .5) / pt.nx, hot[0], .5), hyT = oy + (pt.ty + (H.j + .5) * TR) * CV, near = Math.hypot((H.i + .5) / pt.nx - hot[0], hyT - hot[1] * asp) < .22, hp = near ? [hx, mix(hyT, hot[1] * asp, .5)] : [(H.i + .5) / pt.nx, hyT], hr = clamp(min(bw, bh * asp) * .3, .06, .15);
    const { W, H: H3 } = P.photo, quiet = inkAndLine(M, T, L, D, sd, w2, h2, w, h, hp, has, W, H3), seed = sum % 997 / 997, read = {
      maps: { tones: [w, h, packed(G, M, T, L)], places: [pt.nx, pt.ny * 3, pt.X], contour: [w2, h2, sd], quiet: [W, H3, quiet.data], each: who ? [w2, h2, depths(figs, nf, w2, h2)] : [1, 1, new Float32Array(4)] },
      facts: { asp, oy, seed, has, area, nf, size: sizes(M, who, nf, area), ...exposure(bright, M), hp, hr, cx, cy, deepest: lowest(sd), ty: pt.ty, tiles: [pt.nx, pt.ny], gh: gh && { dx: gh.dx, dy: gh.dy, r: gh.r }, heat: warmth(M, T, who, nf, w, h), print: spread(G, M, w, asp, seed, area, gh), acc: accent(D, M, M.length), gr: P.gr, wide: quiet.wide, cols: quiet.cols, dip: quiet.dip },
    };
    spare.clear(); return read;
  }

  // the letters: their distance to the edge, so that they stay sharp at any size. d: white on black, w x h
  function lettersOf(d, w, h) { const m = new Float32Array(w * h), o = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4] / 255; const a = far2(m, true, w, h), b = far2(m, false, w, h); for (let i = 0; i < o.length; i++) { let s = sqrt(b[i]) - sqrt(a[i]); if (abs(s) <= 1.01) s = (m[i] - .5) * 2; o[i] = clamp(.5 + fround(s / w) * w / 20) * 255; } return o; }

  // A small made-up picture, read while nobody waits: the browser compiles this file as it runs, and the first photo then finds it compiled
  function rehearse(part) { const asp = .75, w = 400, h = 300, W = 512, H = 384, make = (w, h, f) => { const o = new Uint8ClampedArray(w * h * 4); for (let i = 0, k = 0; i < w * h; i++) for (let c = 0; c < 4; c++) o[k++] = c > 2 ? 255 : f(i % w / w, (i / w | 0) / h, c); return o; }, round = (x, y, a) => 255 * ((.2 - Math.hypot(x - a, y - .55)) * 40 + .5);
    const light = (x, y, c) => 120 + 60 * Math.sin(x * 9 + c) * Math.cos(y * 7) + 50 * Math.sin(x * 90 * y), body = (x, y) => max(round(x, y, .3), round(x, y, .72)), photo = { w, h, big: make(w, h, light), W, H, small: make(W, H, light), asp }, mask = { big: make(w, h, body), small: make(W, H, body) };
    if (part == 'current') { readCurrent(photo, mask); return; } const P = readPhoto(photo); readSubject(P, mask, { width: w, height: h, count: 2, data: make(w, h, (x, y, c) => c > 1 ? 0 : round(x, y, c ? .72 : .3)) }); readSubject(P, mask, null); }

  if (typeof document !== 'undefined') { root.shhhardRead = { readPhoto, readSubject, readCurrent, lettersOf, rehearse }; return; }
  // As a worker. { letters: [bytes, w, h] } is answered with { letters }; { photo } starts early, without an answer; { mask, figures } is answered with { maps, facts }; { current: [picture, mask] } too; { rehearse } has no answer
  let photo = null;
  const answer = r => postMessage(r, Object.values(r.maps).map(m => m[2].buffer));
  onmessage = ({ data }) => {
    try {
      if (data.letters) { const o = lettersOf(...data.letters); postMessage({ letters: o }, [o.buffer]); }
      if (data.rehearse) rehearse(data.rehearse);
      if (data.photo) photo = readPhoto(data.photo);
      if (data.current) answer(readCurrent(...data.current));
      if ('mask' in data) answer(readSubject(photo, data.mask, data.figures));
    } catch (error) { postMessage({ error: String(error) }); }
  };
})(self);
