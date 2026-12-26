import { prepare } from './prepare.js';
onmessage = async ({ data: { file, read } }) => {
  try {
    const bitmap = await createImageBitmap(file, read), ready = await prepare(bitmap, bitmap.width, bitmap.height);
    postMessage(ready, [ready.photo, ready.cells.data.buffer, ready.small.data.buffer]);
  } catch (error) { postMessage({ error: String(error) }); }
};
