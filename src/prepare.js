// Gets a photo ready: upright, cropped to between 1:2 and 2:1, its long side 2400, a little sharper; and cut into cells for the wait.
// Runs in a worker (prepare-worker.js) and, where a worker cannot do it, on the page.

const LONG_SIDE = 2400, LARGE = 8e6, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const newCanvas = (w, h) => typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });

/** How createImageBitmap should read a file of this size: upright, and a large one already smaller, so that a phone never holds all of its pixels twice. */
export function howToRead(width, height) {
  const { w, h } = crop(width, height), scale = LONG_SIDE / Math.max(w, h), read = { imageOrientation: 'from-image' };
  return width * height < LARGE || scale >= 1 ? read : { ...read, resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale), resizeQuality: 'high' };
}

/** source: anything drawImage takes. Returns { photo: ImageBitmap, cells, small }. small: { data, width, height }, the plain pixels in which the figures are searched. */
export async function prepare(source, width, height) {
  const fitted = fit(source, width, height);
  source.close?.();
  const cells = split(fitted.canvas), small = reduce(fitted.canvas), sharp = sharpen(fitted.canvas, fitted.scale), photo = await createImageBitmap(sharp.canvas);
  sharp.free();
  fitted.canvas.width = fitted.canvas.height = 0;
  return { photo, cells, small };
}

const crop = (width, height) => { const ratio = clamp(width / height, .5, 2), w = Math.min(width, height * ratio); return { w, h: w / ratio }; };
const SEARCHED = 1024; // the long side
function reduce(picture) {
  const k = SEARCHED / Math.max(picture.width, picture.height), width = Math.max(1, Math.round(picture.width * k)), height = Math.max(1, Math.round(picture.height * k));
  const canvas = newCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}
function fit(source, width, height) {
  const { w, h } = crop(width, height), scale = Math.min(2, LONG_SIDE / Math.max(w, h));
  const canvas = newCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  return { canvas, scale };
}

// Contrast adaptive sharpening: strong on soft detail, almost nothing on hard edges and flat areas.
const VERTEX = `#version 300 es
void main(){gl_Position=vec4(vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.,0,1);}`;
const SHARPEN = `#version 300 es
precision highp float;
out vec4 O; uniform sampler2D P; uniform float K,H;
vec3 at(ivec2 p){return texelFetch(P,clamp(p,ivec2(0),textureSize(P,0)-1),0).rgb;}
void main(){
  ivec2 p=ivec2(gl_FragCoord.x,H-gl_FragCoord.y);
  vec3 e=at(p),b=at(p-ivec2(0,1)),h=at(p+ivec2(0,1)),d=at(p-ivec2(1,0)),f=at(p+ivec2(1,0));
  vec3 lo=min(e,min(min(b,h),min(d,f))),hi=max(e,max(max(b,h),max(d,f)));
  vec3 w=-sqrt(clamp(min(lo,1.-hi)/max(hi,vec3(1e-3)),0.,1.))/mix(8.,5.,K);
  vec3 s=clamp((e+(b+h+d+f)*w)/(1.+4.*w),0.,1.);
  float r=max(max(hi.r-lo.r,hi.g-lo.g),hi.b-lo.b);
  O=vec4(mix(e,s,smoothstep(.012,.05,r)),1);
}`;
function sharpen(picture, scale) {
  const canvas = newCanvas(picture.width, picture.height), gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { canvas: picture, free() {} };
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, SHARPEN]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.uniform1f(gl.getUniformLocation(program, 'K'), scale > 1.15 ? 1 : .35); // a small photo made bigger is soft: sharpen more
  gl.uniform1f(gl.getUniformLocation(program, 'H'), canvas.height);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return { canvas, free() { gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.width = canvas.height = 1; } };
}

// The wait: 8 cells across, then the most detailed cell splits in four, 2600 times.
// data holds x, y, size, order, r, g, b for each cell, in the order they appear.
const SPLITS = 2600, FIELDS = 7;
function split(picture) {
  const N = 256, ratio = picture.width / picture.height, w = ratio >= 1 ? N : Math.round(N * ratio), h = ratio >= 1 ? Math.round(N / ratio) : N;
  const small = newCanvas(w, h), ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(picture, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, data = [], heap = [];
  const add = (X, Y, S, order) => {
    if (X >= w || Y >= h) return;
    let n = 0, r = 0, g = 0, b = 0, squares = 0;
    const step = S > 16 ? 2 : 1;
    for (let y = Y; y < Math.min(h, Y + S); y += step) for (let x = X; x < Math.min(w, X + S); x += step) {
      const i = (y * w + x) * 4, l = (px[i] + px[i + 1] + px[i + 2]) / 3;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; squares += l * l; n++;
    }
    const mean = (r + g + b) / 3 / n;
    data.push(X, Y, S, order, r / n | 0, g / n | 0, b / n | 0);
    push(heap, { X, Y, S, detail: Math.sqrt(Math.max(0, squares / n - mean * mean)) * S ** .9 });
  };
  for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) add(x, y, 32, 0);
  let n = 0;
  while (n < SPLITS && heap.length) {
    const { X, Y, S } = pop(heap), H = S / 2;
    if (S <= 2) continue;
    n++;
    add(X, Y, H, n); add(X + H, Y, H, n); add(X, Y + H, H, n); add(X + H, Y + H, H, n);
  }
  return { data: Int16Array.from(data), fields: FIELDS, splits: n, w, h };
}
function push(heap, cell) { // a binary heap, most detail on top
  let i = heap.length;
  for (; i > 0; i = i - 1 >> 1) { const up = heap[i - 1 >> 1]; if (up.detail >= cell.detail) break; heap[i] = up; }
  heap[i] = cell;
}
function pop(heap) {
  const top = heap[0], cell = heap.pop(), n = heap.length;
  if (!n) return top;
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= n) break;
    if (c + 1 < n && heap[c + 1].detail > heap[c].detail) c++;
    if (heap[c].detail <= cell.detail) break;
    heap[i] = heap[c]; i = c;
  }
  heap[i] = cell;
  return top;
}
