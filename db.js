// 크롬북 브라우저 안의 저장소(IndexedDB). 서버로 보내는 데이터는 없다.
import { cartSummary } from './logic.js';

const wrap = (req) => new Promise((ok, no) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});

let opening;
function open() {
  opening ??= new Promise((ok, no) => {
    const req = indexedDB.open('opo-kiosk', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('products', { keyPath: 'id', autoIncrement: true });
      req.result.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
      req.result.createObjectStore('sales', { keyPath: 'no', autoIncrement: true });
      req.result.createObjectStore('settings');
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
  return opening;
}

/** 한 묶음으로 저장한다. 중간에 실패하면 전부 되돌린다 */
async function tx(stores, mode, work) {
  const db = await open();
  const t = db.transaction(stores, mode);
  const done = new Promise((ok, no) => {
    t.oncomplete = () => ok();
    t.onabort = () => no(t.error ?? new Error('저장이 취소되었습니다'));
  });
  done.catch(() => {});
  let result;
  try {
    result = await work((name) => t.objectStore(name));
  } catch (e) {
    try { t.abort(); } catch { /* 이미 끝난 경우 */ }
    throw e;
  }
  await done;
  return result;
}

const ALL = ['products', 'categories', 'sales', 'settings'];

export async function loadAll() {
  return tx(ALL, 'readonly', async (s) => {
    const [products, categories, sales, keys, values] = await Promise.all([
      wrap(s('products').getAll()), wrap(s('categories').getAll()), wrap(s('sales').getAll()),
      wrap(s('settings').getAllKeys()), wrap(s('settings').getAll()),
    ]);
    categories.sort((a, b) => a.order - b.order);
    return { products, categories, sales, settings: Object.fromEntries(keys.map((k, i) => [k, values[i]])) };
  });
}

export const saveProduct = (p) => tx(['products'], 'readwrite', (s) => wrap(s('products').put(p)));
export const deleteProduct = (id) => tx(['products'], 'readwrite', (s) => wrap(s('products').delete(id)));
export const setSetting = (key, value) => tx(['settings'], 'readwrite', (s) => wrap(s('settings').put(value, key)));
export const saveCategories = (list) => tx(['categories'], 'readwrite', async (s) => {
  for (const c of list) await wrap(s('categories').put(c));
});

export const deleteCategory = (id) => tx(['categories', 'products'], 'readwrite', async (s) => {
  await wrap(s('categories').delete(id));
  for (const p of await wrap(s('products').getAll())) {
    if (p.category === id) await wrap(s('products').put({ ...p, category: null }));
  }
});

/** 같은 이름이 있으면 글자 정보만 고치고 사진은 그대로 둔다 */
export const importProducts = (items) => tx(['products', 'categories'], 'readwrite', async (s) => {
  const cats = await wrap(s('categories').getAll());
  const catIds = new Map(cats.map((c) => [c.name, c.id]));
  let order = Math.max(0, ...cats.map((c) => c.order));
  const byName = new Map((await wrap(s('products').getAll())).map((p) => [p.name, p]));
  for (const item of items) {
    if (item.category && !catIds.has(item.category)) {
      order += 1;
      catIds.set(item.category, await wrap(s('categories').add({ name: item.category, order })));
    }
    const { name, price, stock, desc } = item;
    const base = byName.get(name) ?? { photo: null };
    await wrap(s('products').put({ ...base, name, price, stock, desc, category: catIds.get(item.category) ?? null }));
  }
});

export class StockError extends Error {}

/** 판매 기록과 재고 차감을 함께 저장한다. expected와 금액이 다르면 저장하지 않는다 */
export const completeSale = ({ cart, method, received, expected }) => tx(['products', 'sales'], 'readwrite', async (s) => {
  const products = [];
  for (const [id, qty] of cart) {
    const p = await wrap(s('products').get(id));
    if (!p || p.stock < qty) throw new StockError(`${p?.name ?? '상품'} 재고가 부족합니다`);
    products.push(p);
  }
  const { lines, total } = cartSummary(cart, products);
  if (!lines.length || total !== expected) throw new StockError('상품 정보가 바뀌었습니다. 장바구니를 다시 확인해 주세요');
  for (const p of products) await wrap(s('products').put({ ...p, stock: p.stock - cart.get(p.id) }));
  const sale = { at: Date.now(), method, lines, total, received: received ?? null, canceledAt: null };
  sale.no = await wrap(s('sales').add(sale));
  return sale;
});

/** 기록은 남기고 재고를 되돌린다. 이미 취소된 주문은 다시 되돌리지 않는다 */
export const cancelSale = (no) => tx(['products', 'sales'], 'readwrite', async (s) => {
  const sale = await wrap(s('sales').get(no));
  if (!sale || sale.canceledAt) return { missing: [] };
  const missing = [];
  for (const l of sale.lines) {
    const p = await wrap(s('products').get(l.id));
    if (p) await wrap(s('products').put({ ...p, stock: p.stock + l.qty }));
    else missing.push(l.name);
  }
  await wrap(s('sales').put({ ...sale, canceledAt: Date.now() }));
  return { missing };
});

// ---- 백업 ----

const toDataUrl = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
const fromDataUrl = async (url) => {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(url)) throw new Error('사진 형식이 올바르지 않습니다');
  const [head, body] = url.split(',');
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head.slice(5, head.indexOf(';')) });
};

/** 비밀번호는 백업 파일에 넣지 않는다 */
export async function exportBackup() {
  const { products, categories, sales, settings } = await loadAll();
  const { pin, ...rest } = settings;
  if (rest.qr) rest.qr = await toDataUrl(rest.qr);
  const packed = [];
  for (const p of products) packed.push({ ...p, photo: p.photo ? await toDataUrl(p.photo) : null });
  return JSON.stringify({ app: 'opo-knit-kiosk', version: 1, at: Date.now(), products: packed, categories, sales, settings: rest });
}

const isCount = (n) => Number.isInteger(n) && n >= 0;

export async function readBackup(text) {
  const bad = () => new Error('이 앱에서 만든 백업 파일이 아니거나 파일이 손상되었습니다');
  let data;
  try { data = JSON.parse(text); } catch { throw bad(); }
  const ok = data?.app === 'opo-knit-kiosk' && data.version === 1
    && [data.products, data.categories, data.sales].every(Array.isArray)
    && data.products.every((p) => isCount(p.id) && typeof p.name === 'string' && isCount(p.price) && isCount(p.stock))
    && data.categories.every((c) => isCount(c.id) && typeof c.name === 'string')
    && data.sales.every((s) => isCount(s.no) && isCount(s.total) && ['transfer', 'cash'].includes(s.method) && Array.isArray(s.lines));
  if (!ok) throw bad();
  for (const p of data.products) p.photo = p.photo ? await fromDataUrl(p.photo) : null;
  data.settings = { ...data.settings };
  delete data.settings.pin;
  if (data.settings.qr) data.settings.qr = await fromDataUrl(data.settings.qr);
  return data;
}

/** 지금 데이터를 백업 내용으로 바꾼다. 비밀번호는 지금 것을 유지한다 */
export const restoreBackup = (data) => tx(ALL, 'readwrite', async (s) => {
  const pin = await wrap(s('settings').get('pin'));
  for (const name of ALL) await wrap(s(name).clear());
  for (const name of ['products', 'categories', 'sales']) {
    for (const row of data[name]) await wrap(s(name).put(row));
  }
  for (const [k, v] of Object.entries(data.settings)) await wrap(s('settings').put(v, k));
  if (pin) await wrap(s('settings').put(pin, 'pin'));
});

// ---- 비밀번호 ----

async function digest(pin, salt) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + pin));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function setPin(pin) {
  const salt = crypto.randomUUID();
  await setSetting('pin', { salt, hash: await digest(pin, salt) });
}
export const checkPin = async (pin, saved) => (await digest(pin, saved.salt)) === saved.hash;
