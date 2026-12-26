// Joins the two models: the cut-out gives the soft outline, the detector says how many figures there are, whose each pixel is,
// and mends the cut-out where it left a figure out or took ground in.
// merge({ cut: Uint8Array n*n, n, inst: [{ score, mask: 96*96 logits }], rgb: ImageData-like at w x h, w, h }) -> { mask: Uint8Array w*h, figures: null | { width, height, count, data } }
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, ss = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
function scale(src, sw, sh, w, h, get = v => v) {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const v = clamp((y + .5) * sh / h - .5, 0, sh - 1.001), j = v | 0, g = v - j;
    for (let x = 0; x < w; x++) { const u = clamp((x + .5) * sw / w - .5, 0, sw - 1.001), i = u | 0, f = u - i, k = j * sw + i; o[y * w + x] = get((src[k] * (1 - f) + src[k + 1] * f) * (1 - g) + (src[k + sw] * (1 - f) + src[k + sw + 1] * f) * g); } }
  return o;
}
function blur(a, w, h, r) { // box, running sums
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = -r; x < w; x++) { if (x + r < w) { s += a[y * w + x + r]; n++; } if (x - r - 1 >= 0) { s -= a[y * w + x - r - 1]; n--; } if (x >= 0) t[y * w + x] = s / n; } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = -r; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; n--; } if (y >= 0) o[y * w + x] = s / n; } }
  return o;
}
function guided(p, I, w, h, r, eps) { // the coarse mask p takes the edges of the photo I
  const mul = (a, b) => a.map((v, i) => v * b[i]), mI = blur(I, w, h, r), mp = blur(p, w, h, r), cv = blur(mul(I, p), w, h, r), vr = blur(mul(I, I), w, h, r), a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) { a[i] = (cv[i] - mI[i] * mp[i]) / (vr[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const A = blur(a, w, h, r), B = blur(b, w, h, r); return I.map((v, i) => clamp(A[i] * v + B[i]));
}
function parts(on, w, h) { const lab = new Int32Array(w * h), area = [0], q = new Int32Array(w * h); for (let s = 0; s < lab.length; s++) if (on[s] && !lab[s]) { const id = area.length; let a = 0, e = 0; q[e++] = s; lab[s] = id; while (a < e) { const k = q[a++], x = k % w; for (const z of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (z >= 0 && z < lab.length && on[z] && !lab[z]) { lab[z] = id; q[e++] = z; } } area.push(e); } return { lab, area }; }

export function merge({ cut, n, inst, rgb, w, h }) {
  const N = w * h, C = scale(cut, n, n, w, h, v => v / 255), I = new Float32Array(N); for (let i = 0; i < N; i++) I[i] = (rgb[i * 4] * .3 + rgb[i * 4 + 1] * .59 + rgb[i * 4 + 2] * .11) / 255;
  let cutArea = 0; for (const v of C) cutArea += v > .5;
  // the detector's figures: sure ones, not twice the same
  let F = inst.filter(q => q.score >= .22).sort((a, b) => b.score - a.score).map(q => { const l = scale(q.mask, 96, 96, w, h); let a = 0, inC = 0; for (let i = 0; i < N; i++) if (l[i] > 0) { a++; inC += C[i] > .5; } return { score: q.score, cls: q.cls, l, a, inC }; }).filter(f => f.a > N * .004);
  // one shape round several: the several win. An unsure one counts only inside the cut-out
  const both = (f, g) => { let k = 0; for (let i = 0; i < N; i += 2) k += f.l[i] > 0 && g.l[i] > 0; return k * 2; }, loose = F;
  F = F.filter(f => { const in_ = []; for (const g of F) if (g !== f && g.cls === f.cls && g.score > .3 && g.a < f.a * .62 && both(f, g) > g.a * .8 && in_.every(q => both(q, g) < Math.min(q.a, g.a) * .3)) in_.push(g); return !(in_.length > 1 && in_.reduce((t, g) => t + g.a, 0) > f.a * .7); });
  F = F.filter(f => f.score >= .4 || f.inC > f.a * .7 && (f.score > .3 || F.some(g => g.cls === f.cls && g.score > .4)));
  const keep = []; for (const f of F) { if (keep.every(g => { let k = 0; for (let i = 0; i < N; i += 2) k += f.l[i] > 0 && g.l[i] > 0; k *= 2; return k / Math.min(f.a, g.a) < .6 || k / (f.a + g.a - k) < .2 && f.a < g.a * .1; })) keep.push(f); }
  // what counts: mostly inside the cut-out, or sure and of a size with the others
  const big = Math.max(0, ...keep.filter(f => f.inC > f.a * .5).map(f => f.a)), M = Float32Array.from(C);
  F = keep.filter(f => f.inC > f.a * .5 ? f.a > big * .1 : f.score > .5 && (big ? f.a > big * .3 && keep.some(g => g !== f && g.cls === f.cls && g.inC > g.a * .5) : f.a > N * .02 && cutArea < N * .01) || f.score > .8 && f.inC > f.a * .15);
  let reach = null;
  if (F.length) {
    const U = new Float32Array(N); for (const f of [...F, ...loose]) for (let i = 0; i < N; i++) if (f.l[i] > 0) U[i] = 1;
    // left out or half there: its own shape, with the edges of the photo
    for (const f of F) if (f.inC < f.a * .82) { const g = guided(f.l.map(v => 1 / (1 + Math.exp(-v))), I, w, h, Math.round(w * .012), 1e-3); for (let i = 0; i < N; i++) M[i] = Math.max(M[i], ss(.3, .7, g[i])); }
    // ground taken in: far from every figure, if the figures explain most of the cut-out
    let inside = 0, all = 0, sum = 0; reach = blur(U, w, h, Math.round(w * .022)); for (let i = 0; i < N; i++) if (C[i] > .5) { all++; inside += U[i]; }
    const sure = F.some(f => f.score > .6 && f.a > N * .008); if (inside > all * .6 || sure) for (let i = 0; i < N; i++) M[i] *= ss(0, .12, reach[i]);
  }
  for (let i = 0; i < N; i++) M[i] = ss(.12, .88, M[i]);
  // crumbs go; each separate piece that no figure claims is a figure of its own if it is large enough
  const on = M.map(v => v > .5 ? 1 : 0), P = parts(on, w, h), top = Math.max(...P.area); for (let i = 0; i < N; i++) if (P.lab[i] && P.area[P.lab[i]] < top * .02) M[i] = 0;
  const own = new Float32Array(P.area.length); for (const f of F) for (let i = 0; i < N; i++) if (f.l[i] > 0 && P.lab[i]) own[P.lab[i]]++;
  const free = P.area.map((a, i) => [a, i]).filter(([a, i]) => i && a > top * .16 && own[i] < a * .25).map(p => p[1]);
  const all = [...F.map(f => ({ f })), ...free.map(id => ({ id }))], who = new Int8Array(N).fill(-1), q = new Int32Array(N); let e = 0; if (!all.length) return { mask: M, count: 0, who };
  for (let i = 0; i < N; i++) if (M[i] > .1) { let b = -1, v = 0; all.forEach((g, k) => { const z = g.f ? g.f.l[i] : P.lab[i] === g.id ? 50 : 0; if (z > v) { v = z; b = k; } }); if (b >= 0) { who[i] = b; q[e++] = i; } }
  for (let a = 0; a < e; a++) { const k = q[a], x = k % w; for (const z of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (z >= 0 && z < N && who[z] < 0 && M[z] > .02) { who[z] = who[k]; q[e++] = z; } }
  const size = all.map((g, k) => { let s = 0; for (let i = 0; i < N; i++) s += who[i] === k && M[i] > .5; return s; }), order = size.map((s, k) => [s, k]).filter(s => s[0] > Math.max(...size) * .08).sort((a, b) => b[0] - a[0]), rank = new Int8Array(all.length).fill(-1); order.slice(0, 4).forEach(([, k], i) => rank[k] = i);
  // more than four, or too small: they go with the nearest one kept
  const at = all.map((g, k) => { let x = 0, y = 0, s = 0; for (let i = 0; i < N; i++) if (who[i] === k) { x += i % w; y += i / w | 0; s++; } return [x / (s || 1), y / (s || 1)]; }); rank.forEach((r, k) => { if (r < 0) { let d = 1e9; order.slice(0, 4).forEach(([, j], i) => { const t = Math.hypot(at[j][0] - at[k][0], at[j][1] - at[k][1]); if (t < d) { d = t; rank[k] = i; } }); } });
  for (let i = 0; i < N; i++) who[i] = who[i] < 0 ? (M[i] > .02 ? 0 : -1) : rank[who[i]];
  return { mask: M, count: Math.min(4, order.length), who };
}
