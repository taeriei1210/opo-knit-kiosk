// 배경 지우기는 오래 걸리므로 화면과 분리해서 돌린다. 모델과 사진 모두 크롬북 안에서만 쓴다.
importScripts('vendor/ort.wasm.min.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('vendor/', self.location.href).href;

const SIZE = 320;
let session;

async function mask(bitmap) {
  session ??= ort.InferenceSession.create(new URL('models/u2netp.onnx', self.location.href).href, { executionProviders: ['wasm'] });
  const model = await session;
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  let max = 1;
  for (let i = 0; i < data.length; i += 4) max = Math.max(max, data[i], data[i + 1], data[i + 2]);
  const n = SIZE * SIZE;
  const input = new Float32Array(n * 3);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < 3; c += 1) input[c * n + i] = (data[i * 4 + c] / max - mean[c]) / std[c];
  }
  const out = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
  const pred = out[model.outputNames[0]].data;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of pred) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const image = new ImageData(SIZE, SIZE);
  const box = { x0: SIZE, y0: SIZE, x1: -1, y1: -1 };
  for (let i = 0; i < n; i += 1) {
    const v = (pred[i] - lo) / (hi - lo || 1);
    const t = Math.min(1, Math.max(0, (v - 0.15) / 0.7));
    const a = t * t * (3 - 2 * t);
    image.data[i * 4 + 3] = a * 255;
    if (a > 0.3) {
      const x = i % SIZE;
      const y = (i / SIZE) | 0;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
    }
  }
  return { image, box, confident: hi > 0.3 };
}

/** 배경을 지우고, 물건을 정사각형 가운데에 같은 여백으로 놓는다 */
async function cutout(bitmap, outSize) {
  const { image, box, confident } = await mask(bitmap);
  if (!confident || box.x1 - box.x0 < 8 || box.y1 - box.y0 < 8) throw new Error('물건을 찾지 못했습니다');
  const m = new OffscreenCanvas(SIZE, SIZE);
  m.getContext('2d').putImageData(image, 0, 0);
  const { width: w, height: h } = bitmap;
  const full = new OffscreenCanvas(w, h);
  const f = full.getContext('2d');
  f.drawImage(bitmap, 0, 0);
  f.globalCompositeOperation = 'destination-in';
  f.imageSmoothingQuality = 'high';
  f.drawImage(m, 0, 0, w, h);
  const sx = Math.max(0, ((box.x0 - 2) / SIZE) * w);
  const sy = Math.max(0, ((box.y0 - 2) / SIZE) * h);
  const sw = Math.min(w - sx, ((box.x1 - box.x0 + 5) / SIZE) * w);
  const sh = Math.min(h - sy, ((box.y1 - box.y0 + 5) / SIZE) * h);
  const scale = (outSize * 0.8) / Math.max(sw, sh);
  const out = new OffscreenCanvas(outSize, outSize);
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(full, sx, sy, sw, sh, (outSize - sw * scale) / 2, (outSize - sh * scale) / 2, sw * scale, sh * scale);
  return out.convertToBlob({ type: 'image/webp', quality: 0.88 });
}

self.onmessage = async ({ data: { id, bitmap, outSize } }) => {
  try {
    self.postMessage({ id, blob: await cutout(bitmap, outSize) });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message ?? e) });
  } finally {
    bitmap.close();
  }
};
