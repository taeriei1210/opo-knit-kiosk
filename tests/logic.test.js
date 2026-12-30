import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const P = [
  { id: 1, name: '곰', price: 12000, stock: 1, category: 1 },
  { id: 2, name: '가방', price: 20000, stock: 0, category: 2 },
  { id: 3, name: '키링', price: 4000, stock: 6, category: 1 },
];

test('숫자 입력을 읽는다', () => {
  assert.equal(L.parseNumber('12,000원'), 12000);
  assert.equal(L.parseNumber('3개'), 3);
  for (const bad of ['', '-1', '1.5', 'abc', null]) assert.equal(L.parseNumber(bad), null);
});
test('품절은 맨 뒤로 간다', () => {
  assert.deepEqual(L.visibleProducts(P).map((p) => p.id), [1, 3, 2]);
  assert.deepEqual(L.visibleProducts(P, 1).map((p) => p.id), [1, 3]);
});
test('재고보다 많이 담을 수 없다', () => {
  let c = L.changeQty(new Map(), P[0], 1);
  c = L.changeQty(c, P[0], 1);
  assert.equal(c.get(1), 1);
  assert.equal(L.changeQty(new Map(), P[1], 1).size, 0);
  assert.equal(L.changeQty(c, P[0], -1).size, 0);
});
test('장바구니 합계', () => {
  const s = L.cartSummary(new Map([[3, 2], [1, 1]]), P);
  assert.equal(s.total, 20000);
  assert.equal(s.count, 3);
  assert.deepEqual(s.lines.map((l) => l.id), [3, 1]);
});
test('재고가 줄거나 상품이 지워지면 장바구니를 맞춘다', () => {
  const c = L.reconcileCart(new Map([[3, 9], [2, 1], [99, 1]]), P);
  assert.deepEqual([...c], [[3, 6]]);
});
const sales = [
  { no: 1, at: 0, method: 'cash', total: 12000, canceledAt: null, lines: [{ id: 1, name: '곰', price: 12000, qty: 1 }] },
  { no: 2, at: 0, method: 'transfer', total: 8000, canceledAt: null, lines: [{ id: 3, name: '키링', price: 4000, qty: 2 }] },
  { no: 3, at: 0, method: 'cash', total: 4000, canceledAt: 5, lines: [{ id: 3, name: '키링', price: 4000, qty: 1 }] },
];
test('취소된 판매는 매출에서 빠진다', () => {
  const r = L.salesReport(sales);
  assert.deepEqual([r.total, r.cash, r.transfer, r.orders, r.canceled], [20000, 12000, 8000, 2, 1]);
  assert.deepEqual(r.products[0], { name: '키링', qty: 2, amount: 8000 });
});
test('시트에서 붙여넣은 표와 CSV를 읽는다', () => {
  const a = L.readProductTable('이름\t가격\t재고\t카테고리\t설명\n곰\t12,000\t1\t인형\t작은 곰', ['곰']);
  assert.equal(a[0].price, 12000);
  assert.equal(a[0].isUpdate, true);
  assert.deepEqual(a[0].errors, []);
  const b = L.readProductTable('\uFEFF가격,이름,재고\r\n"4,000","키링, 큰 것",2\r\n,이름만,\r\n');
  assert.equal(b[0].name, '키링, 큰 것');
  assert.equal(b[1].row, 3);
  assert.equal(b[1].errors.length, 2);
  assert.equal(L.readProductTable('곰,1,1\n곰,1,1')[1].errors.length, 1);
});
test('CSV는 BOM이 붙고 수식이 실행되지 않는다', () => {
  assert.equal(L.toCsv([['=1+1', 'a,b', -5]]), '\uFEFF\'=1+1,"a,b",-5\r\n');
  assert.match(L.salesCsv(sales), /3,.*취소됨,키링/);
  assert.match(L.salesCsv(sales), /합계\(취소 제외\),20000/);
});
