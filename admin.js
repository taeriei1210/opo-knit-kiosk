import { won, parseNumber, productErrors, readProductTable, salesReport, salesCsv, toCsv, formatTime, stockLabel, METHOD_NAMES, TABLE_COLUMNS } from './logic.js';
import * as db from './db.js';
import { makeOriginal, makeCutout, makeQr } from './photo.js';
import { h, button, picture, blobUrl, toast, openDialog, ask, download, pickFile, pinEntry } from './ui.js';

const TABS = [['products', '상품'], ['bulk', '한꺼번에 등록'], ['categories', '카테고리'], ['sales', '판매 내역'], ['settings', '설정']];

export function renderAdmin(app, { reload, leave, data }) {
  let tab = 'products';
  const main = h('main');
  const header = h('header');
  app.replaceChildren(h('div.manage', {}, header, main));

  const draw = () => {
    header.replaceChildren(
      ...TABS.map(([id, name]) => button(name, () => { tab = id; draw(); main.scrollTop = 0; }, 'tab', { 'aria-pressed': String(tab === id) })),
      button('가게 화면으로', leave, 'back'),
    );
    const top = main.scrollTop;
    main.replaceChildren(...[views[tab]()].flat());
    main.scrollTop = top;
  };

  /** 저장하고 화면을 새로 그린다. 실패하면 알리고 false를 돌려준다 */
  const save = async (work, message) => {
    try {
      await work();
      data = await reload();
    } catch (e) {
      console.error(e);
      toast(e?.name === 'QuotaExceededError' ? '크롬북 저장 공간이 부족해요' : '저장하지 못했어요. 다시 시도해 주세요');
      return false;
    }
    draw();
    if (message) toast(message);
    return true;
  };

  const today = () => formatTime(Date.now()).slice(0, 16).replace(' ', '-').replace(':', '');
  const categoryName = (id) => data.categories.find((c) => c.id === id)?.name ?? '';

  // ---- 상품 ----
  function products() {
    const list = [...data.products].sort((a, b) => a.id - b.id);
    return h('section', {},
      h('div.head', {}, h('h2', {}, `상품 ${list.length}종`), button('상품 추가', () => productForm(null), 'btn main')),
      list.length ? h('div.scroll', {}, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '사진'), h('th', {}, '이름'), h('th', {}, '카테고리'), h('th.num', {}, '가격'), h('th.num', {}, '재고'), h('th'))),
        h('tbody', {}, list.map((p) => h('tr', {},
          h('td', {}, picture(p.photo)), h('td', {}, h('b', {}, p.name)), h('td', {}, categoryName(p.category)),
          h('td.num', {}, won(p.price)), h('td.num', {}, p.stock ? `${p.stock}개` : stockLabel(0)),
          h('td.act', {}, button('고치기', () => productForm(p)), button('지우기', async () => {
            if (await ask(`'${p.name}'을(를) 지울까요?`, '판매 기록은 그대로 남아요.', '지우기', true)) await save(() => db.deleteProduct(p.id), '지웠어요');
          }, 'btn danger'))))))) : h('p.sub', {}, '아직 상품이 없어요. 하나씩 추가하거나, 표로 한꺼번에 등록할 수 있어요.'));
  }

  function productForm(product) {
    let photo = product?.photo ?? null;
    let job = 0; // 사진을 바꾸면 앞서 하던 누끼 작업의 결과는 버린다
    const name = h('input', { id: 'p-name', value: product?.name ?? '', maxLength: 40, autocomplete: 'off' });
    const price = h('input', { id: 'p-price', value: product ? String(product.price) : '', inputMode: 'numeric', autocomplete: 'off' });
    const stock = h('input', { id: 'p-stock', value: String(product?.stock ?? 1), inputMode: 'numeric', autocomplete: 'off' });
    const category = h('select', { id: 'p-cat' }, h('option', { value: '' }, '없음'), data.categories.map((c) => h('option', { value: String(c.id), selected: c.id === product?.category }, c.name)));
    const desc = h('textarea', { id: 'p-desc', value: product?.desc ?? '', maxLength: 300 });
    const photoBox = h('div');
    const error = h('p.error', { role: 'alert' });

    const drawPhoto = () => photoBox.replaceChildren(
      photo ? h('div', { style: 'width:180px;margin-top:10px' }, picture(photo)) : h('p.sub', {}, '아직 사진이 없어요'),
      photo ? button('사진 빼기', () => { job += 1; photo = null; drawPhoto(); }, 'btn danger') : '',
    );

    const usePhoto = async (source) => {
      if (!source) return;
      job += 1;
      const mine = job;
      submit.disabled = true;
      photoBox.replaceChildren(h('p.sub', { role: 'status' }, '배경을 지우는 중이에요. 잠시 기다려 주세요…'));
      let original;
      let cut = null;
      try {
        original = await makeOriginal(source);
        cut = await makeCutout(source).catch((e) => { console.warn(e); return null; });
      } catch (e) {
        if (mine === job) { toast(e.message); submit.disabled = false; drawPhoto(); }
        return;
      }
      if (mine !== job) return;
      submit.disabled = false;
      photo = cut ?? original;
      const drawChoices = () => photoBox.replaceChildren(
        h('div.choices', {}, [[cut, '누끼 사진'], [original, '원본 사진']].filter(([b]) => b).map(([b, label]) =>
          h('button.choice', { type: 'button', 'aria-pressed': String(photo === b), onclick: () => { photo = b; drawChoices(); } }, picture(b), label))),
        h('p.sub', {}, cut ? '마음에 드는 사진을 눌러 고르세요' : '배경을 지우지 못해서 원본을 넣었어요'),
      );
      drawChoices();
    };

    const submit = button('저장', async () => {
      const item = { name: name.value.trim(), price: parseNumber(price.value), stock: parseNumber(stock.value), desc: desc.value.trim(), category: category.value ? Number(category.value) : null, photo };
      const errors = productErrors(item);
      if (data.products.some((p) => p.name === item.name && p.id !== product?.id)) errors.push('같은 이름의 상품이 이미 있어요');
      if (errors.length) { error.textContent = errors.join('. '); return; }
      submit.disabled = true;
      if (await save(() => db.saveProduct(product ? { ...product, ...item } : item), '저장했어요')) d.close();
      else submit.disabled = false;
    }, 'btn main');

    drawPhoto();
    const d = openDialog('', [
      h('h2', {}, product ? '상품 고치기' : '상품 추가'),
      h('label.field', {}, '이름', name),
      h('div.two', {}, h('label.field', {}, '가격(원)', price), h('label.field', {}, '재고(개)', stock)),
      h('label.field', {}, '카테고리', category),
      h('label.field', {}, '설명', desc),
      h('div.photo', {}, h('b', {}, '사진'), photoBox,
        h('div.btns', {}, button('파일에서 고르기', async () => usePhoto(await pickFile('image/*'))), button('카메라로 찍기', async () => usePhoto(await takePhoto())))),
      error,
      h('div.btns', {}, button('취소', () => d.close()), submit),
    ], { onclose: () => { job += 1; } });
  }

  // ---- 한꺼번에 등록 ----
  let bulkText = '';
  function bulk() {
    const preview = h('div');
    const area = h('textarea', { id: 'bulk', value: bulkText, style: 'min-height:180px', placeholder: TABLE_COLUMNS.join('\t') });
    const drawPreview = () => {
      bulkText = area.value;
      const items = readProductTable(bulkText, data.products.map((p) => p.name));
      if (!items.length) { preview.replaceChildren(); return; }
      const bad = items.filter((i) => i.errors.length).length;
      preview.replaceChildren(
        h('div.head', { style: 'margin-top:24px' },
          h('p', { className: bad ? 'error' : '' }, bad ? `${bad}줄을 고쳐야 등록할 수 있어요` : `${items.length}종을 등록할 준비가 됐어요`),
          button(`${items.length}종 등록하기`, async () => {
            const saved = bulkText;
            bulkText = '';
            if (await save(() => db.importProducts(items), `${items.length}종을 등록했어요`)) { tab = 'products'; draw(); } else bulkText = saved;
          }, 'btn main', { disabled: bad > 0 })),
        h('div.scroll', {}, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, '줄'), TABLE_COLUMNS.map((c) => h('th', {}, c)), h('th', {}, '확인'))),
          h('tbody', {}, items.map((i) => h('tr', {}, h('td', {}, String(i.row)), h('td', {}, i.name), h('td', {}, i.price === null ? '' : won(i.price)), h('td', {}, i.stock === null ? '' : String(i.stock)), h('td', {}, i.category), h('td', {}, i.desc),
            h('td', {}, i.errors.length ? h('span.error', {}, i.errors.join('. ')) : i.isUpdate ? '이미 있는 상품을 고쳐요' : '새 상품')))))),
      );
    };
    area.addEventListener('input', drawPreview);
    if (bulkText) drawPreview();
    return h('section', {},
      h('h2', {}, '표로 한꺼번에 등록'),
      h('p.sub', { style: 'margin:8px 0 14px' }, `엑셀이나 구글 시트에 ${TABLE_COLUMNS.join(', ')} 순서로 정리한 뒤, 복사해서 아래에 붙여넣으세요. 같은 이름의 상품이 있으면 사진은 두고 나머지만 고쳐요.`),
      area,
      h('div.actions', {},
        button('CSV 파일 불러오기', async () => {
          const file = await pickFile('.csv,.tsv,.txt');
          if (!file) return;
          const bytes = await file.arrayBuffer();
          // 한글 엑셀에서 저장한 CSV는 EUC-KR일 수 있다
          try { area.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { area.value = new TextDecoder('euc-kr').decode(bytes); }
          drawPreview();
        }),
        button('빈 양식 받기', () => download('상품양식.csv', toCsv([TABLE_COLUMNS]), 'text/csv'))),
      preview);
  }

  // ---- 카테고리 ----
  function categories() {
    const cats = data.categories;
    const input = h('input', { id: 'new-cat', maxLength: 12, placeholder: '새 카테고리 이름', 'aria-label': '새 카테고리 이름', autocomplete: 'off' });
    const taken = (name, id) => !name || cats.some((c) => c.name === name && c.id !== id);
    const add = () => {
      const name = input.value.trim();
      if (taken(name)) { toast(name ? '이미 있는 이름이에요' : '이름을 입력해 주세요'); return; }
      save(() => db.saveCategories([{ name, order: Math.max(0, ...cats.map((c) => c.order)) + 1 }]), '추가했어요');
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) add(); });
    const swap = (i, j) => save(() => db.saveCategories([{ ...cats[i], order: cats[j].order }, { ...cats[j], order: cats[i].order }]));
    return h('section', {},
      h('h2', {}, '카테고리'),
      cats.map((c, i) => {
        const field = h('input', { id: `cat-${c.id}`, value: c.name, maxLength: 12, 'aria-label': '카테고리 이름', autocomplete: 'off' });
        field.addEventListener('change', () => {
          const name = field.value.trim();
          if (taken(name, c.id)) { toast(name ? '이미 있는 이름이에요' : '이름을 입력해 주세요'); field.value = c.name; return; }
          save(() => db.saveCategories([{ ...c, name }]), '이름을 바꿨어요');
        });
        return h('div.catrow', {}, field,
          button('위로', () => swap(i, i - 1), 'btn', { disabled: i === 0 }),
          button('아래로', () => swap(i, i + 1), 'btn', { disabled: i === cats.length - 1 }),
          button('지우기', async () => {
            const n = data.products.filter((p) => p.category === c.id).length;
            if (await ask(`'${c.name}' 카테고리를 지울까요?`, n ? `상품 ${n}종은 지워지지 않고 '전체'에서만 보여요.` : null, '지우기', true)) await save(() => db.deleteCategory(c.id), '지웠어요');
          }, 'btn danger'));
      }),
      h('div.catrow', { style: 'margin-top:20px' }, input, button('추가', add, 'btn main')));
  }

  // ---- 판매 내역 ----
  function sales() {
    const r = salesReport(data.sales);
    const figure = (label, value) => h('div', {}, label, h('strong', {}, value));
    return [
      h('section', {},
        h('div.head', {}, h('h2', {}, '매출'), button('엑셀용 파일로 저장', () => download(`판매내역-${today()}.csv`, salesCsv(data.sales), 'text/csv'), 'btn', { disabled: !data.sales.length })),
        h('div.figures', {}, figure('총매출', won(r.total)), figure('계좌이체', won(r.transfer)), figure('현금', won(r.cash)), figure('판매', `${r.orders}건`), figure('취소', `${r.canceled}건`)),
        r.products.length > 0 && h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, '상품'), h('th.num', {}, '판매 수량'), h('th.num', {}, '금액'))),
          h('tbody', {}, r.products.map((p) => h('tr', {}, h('td', {}, p.name), h('td.num', {}, `${p.qty}개`), h('td.num', {}, won(p.amount))))))),
      h('section', {}, h('h2', {}, '주문'),
        data.sales.length ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '시각'), h('th', {}, '상품'), h('th', {}, '결제'), h('th.num', {}, '금액'), h('th'))),
          h('tbody', {}, [...data.sales].reverse().map((s) => h(s.canceledAt ? 'tr.off' : 'tr', {},
            h('td', {}, String(s.no)), h('td', {}, formatTime(s.at).slice(5)), h('td', {}, s.lines.map((l) => `${l.name} ${l.qty}개`).join(', ')), h('td', {}, METHOD_NAMES[s.method]), h('td.num', {}, won(s.total)),
            h('td.act', {}, s.canceledAt ? '취소됨' : button('판매 취소', async () => {
              if (!(await ask(`${s.no}번 주문을 취소할까요?`, `재고와 매출을 되돌려요. ${won(s.total)}은 손님에게 직접 돌려주세요.`, '판매 취소', true))) return;
              let missing = [];
              const ok = await save(async () => { ({ missing } = await db.cancelSale(s.no)); }, '취소했어요');
              if (ok && missing.length) toast(`지워진 상품이라 재고를 되돌리지 못했어요: ${missing.join(', ')}`);
            }, 'btn danger')))))) : h('p.sub', { style: 'margin-top:10px' }, '아직 판매가 없어요')),
    ];
  }

  // ---- 설정 ----
  function settings() {
    const s = data.settings;
    const account = s.account ?? { bank: '', number: '', holder: '' };
    const field = (id, label, value) => { const i = h('input', { id, value, maxLength: 40, autocomplete: 'off' }); return [i, h('label.field', {}, label, i)]; };
    const [bank, bankL] = field('bank', '은행', account.bank);
    const [number, numberL] = field('acc-no', '계좌번호', account.number);
    const [holder, holderL] = field('holder', '예금주', account.holder);
    const mode = s.addMode ?? 'direct';
    const option = (value, title, detail) => h('label.option', {},
      h('input', { type: 'radio', name: 'mode', value, checked: mode === value, onchange: () => save(() => db.setSetting('addMode', value), '바꿨어요') }),
      h('span', {}, h('b', {}, title), h('span.sub', {}, detail)));
    const status = h('p.sub', {}, '확인하는 중이에요');
    deviceStatus().then((lines) => status.replaceChildren(...lines.flatMap((l) => [l, h('br')])));
    return [
      h('section', {}, h('h2', {}, '계좌이체 안내'),
        h('div.two', {}, bankL, holderL), numberL,
        h('div.actions', {}, button('계좌 저장', () => {
          const next = { bank: bank.value.trim(), number: number.value.trim(), holder: holder.value.trim() };
          if (next.number && (!next.bank || !next.holder)) { toast('은행과 예금주도 입력해 주세요'); return; }
          save(() => db.setSetting('account', next), '계좌를 저장했어요');
        }, 'btn main')),
        h('p', { style: 'margin-top:22px;font-weight:700' }, '송금 QR'),
        s.qr ? h('img.qr', { src: blobUrl(s.qr), alt: '등록한 송금 QR' }) : h('p.sub', {}, '아직 없어요'),
        h('div.actions', {}, button(s.qr ? 'QR 바꾸기' : 'QR 사진 고르기', async () => {
          const file = await pickFile('image/*');
          if (!file) return;
          let qr;
          try { qr = await makeQr(file); } catch (e) { toast(e.message); return; }
          save(() => db.setSetting('qr', qr), 'QR을 저장했어요. 휴대폰으로 찍어 확인해 보세요');
        }), s.qr && button('QR 빼기', () => save(() => db.setSetting('qr', null), 'QR을 뺐어요'), 'btn danger'))),
      h('section', {}, h('h2', {}, '담는 방법'),
        option('direct', '누르면 바로 담기', '설명은 사진 위의 설명 버튼으로 봐요'),
        option('detail', '큰 사진과 설명을 먼저 보기', '상품을 누르면 창이 열리고, 거기서 담아요')),
      h('section', {}, h('h2', {}, '비밀번호'), h('div.actions', {}, button('비밀번호 바꾸기', changePin))),
      h('section', {}, h('h2', {}, '백업'),
        h('p.sub', { style: 'margin-top:8px' }, '상품, 사진, 판매 기록, 계좌 정보를 파일 하나로 저장해요. 계좌번호가 들어 있으니 다른 사람에게 보내지 마세요. 비밀번호는 들어가지 않아요.'),
        h('div.actions', {},
          button('백업 파일 저장', async () => download(`뜨개부백업-${today()}.json`, await db.exportBackup(), 'application/json'), 'btn main'),
          button('백업 불러오기', async () => {
            const file = await pickFile('.json');
            if (!file) return;
            let backup;
            try { backup = await db.readBackup(await file.text()); } catch (e) { toast(e.message); return; }
            const ok = await ask('백업 내용으로 바꿀까요?', `${formatTime(backup.at)} 백업: 상품 ${backup.products.length}종, 주문 ${backup.sales.length}건. 지금 크롬북에 있는 상품 ${data.products.length}종과 주문 ${data.sales.length}건은 사라져요.`, '바꾸기', true);
            if (ok) await save(() => db.restoreBackup(backup), '백업을 불러왔어요');
          }))),
      h('section', {}, h('h2', {}, '크롬북 상태'), status, h('p', {}, h('a', { href: 'test.html' }, '크롬북 시험 페이지 열기'))),
    ];
  }

  function changePin() {
    let first = null;
    const box = h('div', { style: 'display:grid;gap:18px;justify-items:center;text-align:center' });
    let onkeydown;
    const d = openDialog('', box);
    d.addEventListener('keydown', (e) => onkeydown(e));
    const step = (title) => {
      const entry = pinEntry(title, async (pin) => {
        if (first === null) { first = pin; step('한 번 더 눌러 주세요'); return ''; }
        if (pin !== first) { first = null; step('두 번호가 달라요. 다시 정해 주세요'); return ''; }
        if (await save(() => db.setPin(pin), '비밀번호를 바꿨어요')) d.close();
        return '';
      });
      onkeydown = entry.onkeydown;
      box.replaceChildren(...entry.node, button('취소', () => d.close()));
    };
    step('새 비밀번호 네 자리');
  }

  const views = { products, bulk, categories, sales, settings };
  draw();
}

export async function deviceStatus() {
  const lines = [];
  const reg = await navigator.serviceWorker?.getRegistration();
  lines.push(reg?.active ? '인터넷 없이 열 준비: 됐어요' : '인터넷 없이 열 준비: 아직이에요. 인터넷에 연결한 채 1분쯤 뒤에 다시 확인해 주세요');
  const kept = await navigator.storage?.persisted?.();
  lines.push(kept ? '저장 공간 보호: 켜짐' : '저장 공간 보호: 꺼짐. 백업 파일을 자주 저장해 주세요');
  return lines;
}

/** 카메라 창을 열고 찍은 사진(Blob)을 돌려준다. 닫으면 null */
export async function takePhoto() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } });
  } catch {
    toast('카메라를 쓸 수 없어요. 카메라 권한을 확인하거나 파일에서 골라 주세요');
    return null;
  }
  return new Promise((ok) => {
    let shot = null;
    const video = h('video', { autoplay: true, muted: true, playsInline: true, srcObject: stream });
    const d = openDialog('wide', [h('h2', {}, '물건을 가운데에 놓고 찍어 주세요'), video,
      h('div.btns', {}, button('닫기', () => d.close()), button('찍기', async () => {
        if (!video.videoWidth) return;
        const c = new OffscreenCanvas(video.videoWidth, video.videoHeight);
        c.getContext('2d').drawImage(video, 0, 0);
        shot = await c.convertToBlob({ type: 'image/png' });
        d.close();
      }, 'btn main'))], { onclose: () => { for (const t of stream.getTracks()) t.stop(); ok(shot); } });
  });
}
