// shhhard palette knob. palette(x,y): x,y in 0..1, centre .5,.5, clamped to the disc, y down.
// Centre = the photo's own colours, neutral inks. Rim = six inks, neighbours in hue. Angle picks the ink, radius how much of it.
// Interpolation: along the rim in OKLCH (keeps chroma), from centre to rim in OKLab, each with a plateau round the anchors.
// ink, deep, loud, second, paper: always rising in lightness, so they are also the 5-stop tone ramp.
// fig: colour of the main figure, 0 = loud, 1 = paper. grade: see colour.md
//   lo, hi = lightness of the photo's black and white; key = where its median tone lands between them; sat = chroma gain; warm = OKLab b shift;
//   duo = share of the photo replaced by the ramp; top = how far up the ramp the photo's white reaches (.5 = loud)
const CENTRE = { name: 'own',      c: ['#121113', '#433d23', '#cdb386', '#e6dabf', '#fff6d8'], fig: 1, grade: { lo: .25, hi: .95, key: .5, sat: 1.15, warm: .012, duo: 0, top: 1 } };
const RIM = [ // clockwise from the top, 60 degrees apart
  { name: 'red',      c: ['#121113', '#5a0d10', '#fe1012', '#fdb4b5', '#fdf3d4'], fig: 1, grade: { lo: .20, hi: .90, key: .8, sat: .3, warm: .01, duo: .95, top: .52 } },
  { name: 'pink',     c: ['#121113', '#59162f', '#fe136a', '#ffb454', '#fff8d9'], fig: 0, grade: { lo: .21, hi: .84, key: .45, sat: 1.1, warm: .02, duo: 0, top: .42 } },
  { name: 'cobalt',   c: ['#111114', '#142a63', '#0157ed', '#6fa0ff', '#fef2d3'], fig: 1, grade: { lo: .20, hi: .90, key: .75, sat: .3, warm: 0, duo: .95, top: .52 } },
  { name: 'silver',   c: ['#121113', '#3a3936', '#a4a99c', '#d3d4c6', '#fbf4e0'], fig: 1, grade: { lo: .19, hi: .93, key: .5, sat: .06, warm: .012, duo: 0, top: .45 } },
  { name: 'lime',     c: ['#111311', '#0f4350', '#b2ea3a', '#def285', '#f8f5d8'], fig: 0, grade: { lo: .20, hi: .78, key: .4, sat: .3, warm: 0, duo: .7, top: .33 } },
  { name: 'marigold', c: ['#131112', '#4a1f45', '#ff9d12', '#ffe07a', '#fff5d6'], fig: 0, grade: { lo: .21, hi: .80, key: .4, sat: .4, warm: .01, duo: .7, top: .33 } },
];
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055;
const lab = h => { const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(h.substr(i, 2), 16) / 255)),
  l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
const rgb = ([L, a, b]) => { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; };
const hex = c => { let k = 1, v = rgb(c); while (k > 0 && v.some(u => u < -.002 || u > 1.002)) { k -= .02; v = rgb([c[0], c[1] * k, c[2] * k]); } // out of gamut: lose chroma, keep hue
  return '#' + v.map(u => Math.round(255 * gam(Math.min(1, Math.max(0, u)))).toString(16).padStart(2, '0')).join(''); };
const mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const flat = (t, p) => { t = Math.min(1, Math.max(0, (t - p) / (1 - 2 * p))); return t * t * (3 - 2 * t); }; // smoothstep with a flat share p at both ends
const arc = (a, b, t) => { const C = Math.hypot(a[1], a[2]), D = Math.hypot(b[1], b[2]), h = Math.atan2(a[2], a[1]), d = Math.atan2(b[2], b[1]) - h,
  H = h + t * (d - 2 * Math.PI * Math.round(d / (2 * Math.PI))), K = mix(C, D, t), k = mix(a[0], b[0], t);
  return [k, K * Math.cos(H), K * Math.sin(H)]; };
const prep = q => ({ ...q, lab: q.c.map(lab) }), O = prep(CENTRE), R = RIM.map(prep);
const nums = (a, b, t) => ({ fig: mix(a.fig, b.fig, t), grade: Object.fromEntries(Object.keys(a.grade).map(k => [k, mix(a.grade[k], b.grade[k], t)])) });
export function palette(x, y) {
  const u = 2 * x - 1, v = 2 * y - 1, r = Math.min(1, Math.hypot(u, v)), n = R.length, p = ((Math.atan2(u, -v) / (2 * Math.PI) + 1) % 1) * n,
    A = R[Math.floor(p) % n], B = R[(Math.floor(p) + 1) % n], t = flat(p % 1, .15), w = flat(r, .16),
    e = nums(O, nums(A, B, t), w), c = O.lab.map((o, i) => mix3(o, arc(A.lab[i], B.lab[i], t), w)), ramp = c.map(hex);
  e.fig = 1 - (1 - e.fig) ** 2.5; // the figure stays paper until the ground has settled, then takes the ink
  const tint = 4 * e.fig * (1 - e.fig); e.grade.hi -= .08 * tint; e.grade.top *= 1 - .18 * tint; // figure halfway loud/paper is a tint: darken the ground under it
  return { ink: ramp[0], deep: ramp[1], loud: ramp[2], second: ramp[3], paper: ramp[4], figure: hex(mix3(c[2], c[4], e.fig)), ramp, grade: e.grade };
}
