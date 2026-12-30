// 결제: 방법 고르기 → 안내 → 부원 비밀번호 → (현금이면 받은 돈) → 완료
import { won } from './logic.js';
import { completeSale, checkPin, StockError } from './db.js';
import { h, button, blobUrl, openDialog, keypad, listenKeys, pinEntry, toast } from './ui.js';

export function startCheckout({ cart, summary, settings, onSold, onClose, onStep }) {
  const page = h('div.pay', { tabIndex: -1 });
  let onkeydown = null;
  const dialog = openDialog('full', page, { onclose: onClose, locked: true });
  dialog.addEventListener('keydown', (e) => onkeydown?.(e));

  const show = (step, back, body, keys = null) => {
    onkeydown = keys;
    onStep(step);
    page.replaceChildren(
      h('header', {}, back ? button('이전으로', back) : h('span'), h('strong', {}, step === 'done' ? '' : won(summary.total))),
      h('div.center', {}, body),
    );
    page.focus({ preventScroll: true });
  };

  const chooseMethod = () => show('method', () => dialog.close(), [
    h('h2', {}, '어떻게 결제할까요?'),
    h('div.methods', {}, button('계좌이체', transferGuide, 'method'), button('현금', cashGuide, 'method')),
  ]);

  const confirmButton = (method) => button('부원이 확인하기', () => askPin(method), 'btn main big');

  function transferGuide() {
    const { account, qr } = settings;
    const ready = account?.number || qr;
    show('guide', chooseMethod, ready ? [
      h('h2', {}, `${won(summary.total)}을 보내 주세요`),
      h('div.guide', {},
        qr && h('img', { src: blobUrl(qr), alt: '송금 QR 코드' }),
        account?.number && h('div', {},
          h('p.bank', {}, account.bank),
          h('p.number', {}, account.number),
          h('p.bank', {}, `예금주 ${account.holder}`))),
      h('p.sub', {}, '보낸 뒤 송금 완료 화면을 부원에게 보여 주세요'),
      confirmButton('transfer'),
    ] : [
      h('h2', {}, '계좌 정보가 아직 없어요'),
      h('p.sub', {}, '부원에게 말해 주세요. 관리자 화면의 설정에서 계좌를 입력할 수 있어요.'),
    ]);
  }

  function cashGuide() {
    show('guide', chooseMethod, [
      h('h2', {}, '부원에게 현금을 내 주세요'),
      h('p.big', {}, won(summary.total)),
      confirmButton('cash'),
    ]);
  }

  function askPin(method) {
    const entry = pinEntry('부원 비밀번호를 눌러 주세요', async (pin) => {
      if (!(await checkPin(pin, settings.pin))) return '비밀번호가 맞지 않아요';
      if (method === 'cash') askReceived();
      else await finish('transfer', null);
      return '';
    });
    show('pin', method === 'cash' ? cashGuide : transferGuide, entry.node, entry.onkeydown);
  }

  function askReceived() {
    let text = '';
    const paid = h('dd');
    const change = h('dd.change');
    const ok = button('판매 완료', () => finish('cash', Number(text)), 'btn main big');
    const draw = () => {
      const n = Number(text || 0);
      paid.textContent = won(n);
      change.textContent = n >= summary.total ? won(n - summary.total) : '-';
      ok.disabled = n < summary.total;
    };
    const set = (n) => { text = String(n); draw(); };
    const onkey = (k) => {
      if (k === 'clear') text = '';
      else if (k === 'back') text = text.slice(0, -1);
      else if (text.length < 8) text = String(Number(text + k));
      draw();
    };
    draw();
    show('received', cashGuide, [
      h('h2', {}, '받은 돈을 입력해 주세요'),
      h('div.received', {},
        h('div', {},
          h('dl', {}, h('dt', {}, '낼 돈'), h('dd', {}, won(summary.total)), h('dt', {}, '받은 돈'), paid, h('dt', {}, '거스름돈'), change),
          h('div.quick', {}, button('딱 맞게', () => set(summary.total)), [10000, 50000].map((n) => button(won(n), () => set(n))))),
        keypad(onkey)),
      ok,
    ], listenKeys(onkey));
  }

  let saving = false;
  async function finish(method, received) {
    if (saving) return;
    saving = true;
    let sale;
    try {
      sale = await completeSale({ cart, method, received, expected: summary.total });
    } catch (e) {
      saving = false;
      toast(e instanceof StockError ? e.message : '저장하지 못했어요. 다시 시도해 주세요');
      if (e instanceof StockError) dialog.close();
      return;
    }
    await onSold();
    const change = method === 'cash' ? received - sale.total : 0;
    show('done', null, [
      h('h2', {}, '결제가 끝났어요. 고맙습니다!'),
      change > 0 && h('p.big', {}, `거스름돈 ${won(change)}`),
      h('p.sub', {}, `주문번호 ${sale.no}`),
      button('처음으로', () => dialog.close(), 'btn main big'),
    ]);
  }

  chooseMethod();
  return dialog;
}
