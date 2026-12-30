// 화면과 저장소에 의존하지 않는 계산만 모은 파일

export const won = (n) => Number(n).toLocaleString('ko-KR') + '원';

export const MAX_PRICE = 10_000_000;
export const MAX_STOCK = 9_999;

/** "12,000원" 같은 입력을 정수로 바꾼다. 숫자가 아니면 null */
export function parseNumber(value) {
  const text = String(value ?? '').replace(/[,\s]/g, '').replace(/(원|개)$/, '');
  return /^\d+$/.test(text) ? Number(text) : null;
}

/** 상품 입력값의 문제를 한국어 문장 목록으로 돌려준다 */
export function productErrors({ name, price, stock }) {
  const errors = [];
  if (!String(name ?? '').trim()) errors.push('이름을 입력해 주세요');
  if (price === null || price > MAX_PRICE) errors.push('가격은 0원부터 1,000만 원까지 숫자로 입력해 주세요');
  if (stock === null || stock > MAX_STOCK) errors.push('재고는 0부터 9,999까지 숫자로 입력해 주세요');
  return errors;
}

/** 품절 상품을 뒤로 보내고, 나머지는 등록한 순서를 지킨다 */
export function visibleProducts(products, categoryId = null) {
  return products
    .filter((p) => categoryId === null || p.category === categoryId)
    .sort((a, b) => (a.stock === 0) - (b.stock === 0) || a.id - b.id);
}

export const stockLabel = (n) => (n === 0 ? '품절' : n === 1 ? '마지막 1개' : `${n}개 남음`);

/** cart는 Map(상품 id → 수량). 재고 안에서만 수량을 바꾼 새 Map을 돌려준다 */
export function changeQty(cart, product, delta) {
  const next = new Map(cart);
  const qty = Math.min((next.get(product.id) ?? 0) + delta, product.stock);
  if (qty > 0) next.set(product.id, qty);
  else next.delete(product.id);
  return next;
}

/** 관리자가 재고를 고치거나 상품을 지운 뒤 장바구니를 맞춘다 */
export function reconcileCart(cart, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const next = new Map();
  for (const [id, qty] of cart) {
    const allowed = Math.min(qty, byId.get(id)?.stock ?? 0);
    if (allowed > 0) next.set(id, allowed);
  }
  return next;
}

export function cartSummary(cart, products) {
  const lines = products
    .filter((p) => cart.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, price: p.price, qty: cart.get(p.id) }));
  const order = [...cart.keys()];
  lines.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return {
    lines,
    count: lines.reduce((sum, l) => sum + l.qty, 0),
    total: lines.reduce((sum, l) => sum + l.price * l.qty, 0),
  };
}

/** 취소된 판매는 빼고 합계를 낸다 */
export function salesReport(sales) {
  const report = { total: 0, orders: 0, transfer: 0, cash: 0, canceled: 0, products: [] };
  const byProduct = new Map();
  for (const sale of sales) {
    if (sale.canceledAt) {
      report.canceled += 1;
      continue;
    }
    report.orders += 1;
    report.total += sale.total;
    report[sale.method] += sale.total;
    for (const line of sale.lines) {
      const row = byProduct.get(line.id) ?? { name: line.name, qty: 0, amount: 0 };
      row.name = line.name;
      row.qty += line.qty;
      row.amount += line.qty * line.price;
      byProduct.set(line.id, row);
    }
  }
  report.products = [...byProduct.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount);
  return report;
}

// ---- 표 읽기와 쓰기 ----

/** 엑셀·구글 시트에서 복사한 표(탭)와 CSV(쉼표)를 모두 읽는다 */
export function parseTable(text) {
  const src = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const sep = src.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some((v) => v !== ''));
}

export const TABLE_COLUMNS = ['이름', '가격', '재고', '카테고리', '설명'];

/** 표를 등록할 상품 목록으로 바꾼다. 첫 줄에 '이름'과 '가격'이 있으면 제목 줄로 본다 */
export function readProductTable(text, existingNames = []) {
  const rows = parseTable(text);
  if (!rows.length) return [];
  let columns = TABLE_COLUMNS;
  const hasHeader = rows[0].includes('이름') && rows[0].includes('가격');
  if (hasHeader) columns = rows.shift();
  const existing = new Set(existingNames);
  const seen = new Set();
  return rows.map((cells, i) => {
    const get = (name) => cells[columns.indexOf(name)] ?? '';
    const item = {
      row: i + (hasHeader ? 2 : 1),
      name: get('이름'),
      price: parseNumber(get('가격')),
      stock: parseNumber(get('재고')),
      category: get('카테고리'),
      desc: get('설명'),
    };
    item.errors = productErrors(item);
    if (item.name && seen.has(item.name)) item.errors.push('표 안에 같은 이름이 있어요');
    seen.add(item.name);
    item.isUpdate = existing.has(item.name);
    return item;
  });
}

/** 엑셀에서 한글이 깨지지 않도록 BOM을 붙인다. 수식으로 시작하는 글자는 글자로만 읽히게 한다 */
export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (typeof v !== 'number' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const two = (n) => String(n).padStart(2, '0');
export function formatTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const METHOD_NAMES = { transfer: '계좌이체', cash: '현금' };

export function salesCsv(sales) {
  const rows = [['주문번호', '시각', '결제', '상태', '상품', '단가', '수량', '금액']];
  for (const s of sales) {
    for (const l of s.lines) {
      rows.push([s.no, formatTime(s.at), METHOD_NAMES[s.method], s.canceledAt ? '취소됨' : '완료', l.name, l.price, l.qty, l.price * l.qty]);
    }
  }
  const r = salesReport(sales);
  rows.push([], ['합계(취소 제외)', r.total], ['계좌이체', r.transfer], ['현금', r.cash], [], ['상품별', '수량', '금액']);
  for (const p of r.products) rows.push([p.name, p.qty, p.amount]);
  return toCsv(rows);
}
