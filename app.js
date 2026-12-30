import { won, visibleProducts, stockLabel, changeQty, reconcileCart, cartSummary } from './logic.js';
import { loadAll, setPin, checkPin } from './db.js';
import { h, button, picture, dropUrls, toast, openDialog, pinEntry } from './ui.js';
import { startCheckout } from './checkout.js';
import { renderAdmin } from './admin.js';

const ASK_AFTER = 110_000; // 이 시간 동안 조작이 없으면 물어본다
const CLEAR_AFTER = 120_000; // 10초 더 반응이 없으면 비운다

const app = document.getElementById('app');
let data;
let cart = new Map();
let category = null;
let screen = 'shop'; // shop, method, guide, pin, received, done, admin
let cartPanel;

async function reload() {
  data = await loadAll();
  dropUrls();
  cart = reconcileCart(cart, data.products);
  if (!data.categories.some((c) => c.id === category)) category = null;
}

const productById = (id) => data.products.find((p) => p.id === id);

function add(product, delta) {
  const next = changeQty(cart, product, delta);
  if (delta > 0 && (next.get(product.id) ?? 0) === (cart.get(product.id) ?? 0)) toast('재고가 더 없어요');
  cart = next;
  drawCart();
}

function showDetail(p) {
  const d = openDialog('wide', [
    h('div.detail', {}, picture(p.photo),
      h('div.text', {},
        h('h2', {}, p.name),
        h('strong', { style: 'font-size:26px' }, won(p.price)),
        h('span.stock', {}, stockLabel(p.stock)),
        p.desc && h('p.desc', {}, p.desc))),
    h('div.btns', {},
      button('닫기', () => d.close(), 'btn big'),
      button(p.stock ? '담기' : '품절', () => { add(p, 1); d.close(); }, 'btn main big', { disabled: !p.stock })),
  ]);
}

function card(p) {
  const direct = data.settings.addMode !== 'detail';
  const soldout = p.stock === 0;
  return h(soldout ? 'div.item.soldout' : 'div.item', {},
    h('button.add', {
      type: 'button',
      disabled: direct && soldout,
      onclick: () => (direct ? add(p, 1) : showDetail(p)),
    },
    picture(p.photo),
    h('span.name', {}, p.name),
    h('span.meta', {}, h('span.price', {}, won(p.price)), h(p.stock === 1 ? 'span.stock.last' : 'span.stock', {}, stockLabel(p.stock)))),
    direct && p.desc && button('설명', () => showDetail(p), 'info', { 'aria-label': `${p.name} 설명 보기` }));
}

function drawShop() {
  screen = 'shop';
  const items = visibleProducts(data.products, category);
  const pick = (id) => { category = id; drawShop(); };
  const cat = (id, name) => button(name, () => pick(id), 'cat', { 'aria-pressed': String(category === id) });
  cartPanel = h('section.cart', { 'aria-label': '장바구니' });
  app.replaceChildren(h('div.shop', {},
    h('aside.side', {},
      h('h1', {}, '오포중학교', h('br'), ' 뜨개부'),
      h('nav.cats', { 'aria-label': '카테고리' }, cat(null, '전체'), data.categories.map((c) => cat(c.id, c.name))),
      button('관리자', openAdmin, 'admin')),
    h('main.items', {}, items.length ? items.map(card)
      : h('p.empty', {}, data.products.length ? '이 카테고리에는 상품이 없어요' : '아직 등록된 상품이 없어요. 왼쪽 아래 관리자에서 등록해 주세요.')),
    cartPanel));
  drawCart();
}

function drawCart() {
  const top = cartPanel.querySelector('ul')?.scrollTop ?? 0;
  const { lines, count, total } = cartSummary(cart, data.products);
  cartPanel.replaceChildren(
    h('header', {}, h('h2', {}, '장바구니'), count > 0 && button('전체 취소', () => { cart = new Map(); drawCart(); }, 'clear')),
    count ? h('ul', {}, lines.map((l) => {
      const p = productById(l.id);
      return h('li', {}, picture(p.photo), h('div.body', {},
        h('div.name', {}, l.name),
        h('div.row', {}, h('b', {}, won(l.price * l.qty)),
          h('span.step', {},
            button('−', () => add(p, -1), 'minus', { 'aria-label': `${l.name} 하나 빼기` }),
            h('span', {}, String(l.qty)),
            button('+', () => add(p, 1), 'plus', { 'aria-label': `${l.name} 하나 더` })))));
    })) : h('p.none', {}, '상품을 눌러 담아 주세요'),
    h('div.sum', {}, `총 ${count}개`, h('strong', {}, won(total))),
    button(count ? `${won(total)} 결제하기` : '결제하기', pay, 'btn main big wide', { disabled: !count }),
  );
  const list = cartPanel.querySelector('ul');
  if (list) list.scrollTop = top;
}

function pay() {
  startCheckout({
    cart: new Map(cart),
    summary: cartSummary(cart, data.products),
    settings: data.settings,
    onStep: (step) => { screen = step; },
    onSold: async () => { cart = new Map(); category = null; await reload(); drawShop(); },
    onClose: async () => { await reload(); drawShop(); },
  });
}

function openAdmin() {
  let passed = false;
  const entry = pinEntry('관리자 비밀번호를 눌러 주세요', async (pin) => {
    if (!(await checkPin(pin, data.settings.pin))) return '비밀번호가 맞지 않아요';
    passed = true;
    d.close();
    return '';
  });
  const d = openDialog('', h('div.center', { style: 'display:grid;gap:18px;justify-items:center;text-align:center' }, entry.node, button('닫기', () => d.close())), {
    onclose: () => {
      if (!passed) return;
      screen = 'admin';
      renderAdmin(app, { reload: async () => { await reload(); return data; }, leave: drawShop, data });
    },
  });
  d.addEventListener('keydown', entry.onkeydown);
}

// ---- 자동 초기화 ----
let lastTouch = Date.now();
let idleDialog = null;
// 창이 떠 있을 때는 누르는 순간이 아니라 뗀 뒤(click)에 닫아야 뒤에 있는 상품이 눌리지 않는다
const touched = () => { if (!idleDialog) lastTouch = Date.now(); };
for (const type of ['pointerdown', 'keydown', 'wheel', 'scroll', 'input']) addEventListener(type, touched, { capture: true, passive: true });

function resetForNextGuest() {
  cart = new Map();
  category = null;
  const open = [...document.querySelectorAll('dialog[open]')].reverse();
  for (const d of open) d.close();
  drawShop();
  app.querySelector('.items').scrollTop = 0;
  lastTouch = Date.now();
}

setInterval(() => {
  if (!data || !['shop', 'method', 'done'].includes(screen)) return;
  const quiet = Date.now() - lastTouch;
  if (quiet >= CLEAR_AFTER) resetForNextGuest();
  else if (quiet >= ASK_AFTER && screen !== 'done' && cart.size) {
    const left = `${Math.ceil((CLEAR_AFTER - quiet) / 1000)}초 뒤에 장바구니를 비워요`;
    if (idleDialog) idleDialog.querySelector('p').textContent = left;
    else {
      idleDialog = openDialog('', [h('h2', {}, '계속하시겠어요?'), h('p.sub', {}, left), h('div.btns', {}, button('계속하기', () => {}, 'btn main big'))], { onclose: () => { idleDialog = null; lastTouch = Date.now(); } });
      idleDialog.addEventListener('click', () => idleDialog?.close());
    }
  }
}, 500);

// ---- 시작 ----
function firstRun() {
  screen = 'admin';
  let first = null;
  const step = (title) => {
    const entry = pinEntry(title, async (pin) => {
      if (first === null) { first = pin; step('한 번 더 눌러 주세요'); return ''; }
      if (pin !== first) { first = null; step('두 번호가 달라요. 처음부터 다시 정해 주세요'); return ''; }
      await setPin(pin);
      removeEventListener('keydown', keys);
      await reload();
      drawShop();
      return '';
    });
    current = entry.onkeydown;
    app.replaceChildren(h('div.pay', {}, h('div.center', {}, entry.node, h('p.sub', {}, '결제 확인과 관리자 화면에 쓰는 번호예요. 이 크롬북에만 저장되니 잊지 마세요.'))));
  };
  let current;
  const keys = (e) => current(e);
  addEventListener('keydown', keys);
  step('비밀번호 네 자리를 정해 주세요');
}

async function setupOffline() {
  navigator.storage?.persist?.();
  if (!('serviceWorker' in navigator)) return;
  const had = navigator.serviceWorker.controller;
  const reg = await navigator.serviceWorker.register('sw.js');
  // 새 버전은 앱을 여는 순간에만 바꿔서, 판매 도중에 화면이 새로 열리지 않게 한다
  if (reg.waiting && had) {
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!cart.size && screen === 'shop' && !document.querySelector('dialog[open]')) location.reload(); }, { once: true });
    reg.waiting.postMessage('skip');
  }
}

try {
  await reload();
  if (data.settings.pin) drawShop();
  else firstRun();
} catch (e) {
  console.error(e);
  app.replaceChildren(h('p.boot', {}, '이 브라우저에서 저장 공간을 열지 못했어요. 시크릿 창이나 게스트 모드가 아닌지 확인하고 다시 열어 주세요.'));
}
setupOffline().catch(console.error);
