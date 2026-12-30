// 사진 줄이기와 자동 누끼
const OUT = 640;
let worker;
let seq = 0;
const waiting = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('cutout-worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) job?.no(new Error(data.error));
    else job?.ok(data.blob);
  };
  worker.onerror = () => {
    for (const job of waiting.values()) job.no(new Error('누끼 기능을 불러오지 못했습니다'));
    waiting.clear();
    worker.terminate();
    worker = null;
  };
  return worker;
}

async function shrink(source, max) {
  let image;
  try { image = await createImageBitmap(source); } catch { throw new Error('이 사진 파일은 열 수 없습니다. JPG나 PNG 파일을 써 주세요'); }
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
}

/** 원본 사진의 가운데를 정사각형으로 자른다 */
export async function makeOriginal(source) {
  const c = await shrink(source, 1400);
  const side = Math.min(c.width, c.height);
  const out = new OffscreenCanvas(OUT, OUT);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, (c.width - side) / 2, (c.height - side) / 2, side, side, 0, 0, OUT, OUT);
  return out.convertToBlob({ type: 'image/webp', quality: 0.85 });
}

export async function makeCutout(source) {
  const bitmap = (await shrink(source, 1400)).transferToImageBitmap();
  return new Promise((ok, no) => {
    seq += 1;
    waiting.set(seq, { ok, no });
    getWorker().postMessage({ id: seq, bitmap, outSize: OUT }, [bitmap]);
  });
}

/** QR은 자르거나 흐리게 만들면 읽히지 않으므로 크기만 줄이고 PNG로 둔다 */
export async function makeQr(source) {
  return (await shrink(source, 1000)).convertToBlob({ type: 'image/png' });
}
