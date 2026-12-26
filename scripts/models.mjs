// Puts what the finder needs in public/finder/1: the two models, in parts of 16 MB because Cloudflare takes files of up to 25, and the runtime.
// Downloads only what is missing and checks every byte.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';

const HOME = new URL('../public/finder/1/', import.meta.url), RUNTIME = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url), PART = 16 * 1024 * 1024;
const MODELS = {
  ormbg: { url: 'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/034e2d884afbab897e10e78fc5bb566b29533fd6/onnx/model_quantized.onnx', sha256: 'ffbcae62a7b675d616e64cb392ee028786c4cf74f83596590fba13733ef00171' },
  rfdetr: { url: 'https://huggingface.co/Younicorn/rf-detr-seg-small-ONNX/resolve/c28f5b0f1fd33bc7781bea7b00efc0d1b4e8d961/onnx/model_q8.onnx', sha256: 'a5fda2ef52d3b1ed4515ada03da4530dc78230f39444af723386f3e23551f835' },
};
const sha256 = data => createHash('sha256').update(data).digest('hex');
async function whole(name) { // the parts already here, together
  const parts = [];
  for (let i = 0; ; i++) try { parts.push(await readFile(new URL(`${name}.${i}.bin`, HOME))); } catch { return Buffer.concat(parts); }
}
await mkdir(HOME, { recursive: true });
for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) await copyFile(new URL(file, RUNTIME), new URL(file, HOME));
for (const [name, { url, sha256: expected }] of Object.entries(MODELS)) {
  if (sha256(await whole(name)) === expected) continue;
  console.log('downloading', url);
  const reply = await fetch(url), data = Buffer.from(await reply.arrayBuffer());
  if (!reply.ok || sha256(data) !== expected) throw new Error(`${name}: not the file expected (${reply.status})`);
  for (let i = 0; i * PART < data.length; i++) await writeFile(new URL(`${name}.${i}.bin`, HOME), data.subarray(i * PART, (i + 1) * PART));
}
