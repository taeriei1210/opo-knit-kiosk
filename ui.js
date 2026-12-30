// 화면 조각을 만드는 작은 도구들. 글자는 항상 텍스트로만 넣는다.
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const button = (label, onclick, cls = 'btn', props = {}) =>
  h(`button.${cls.split(' ').join('.')}`, { type: 'button', onclick, ...props }, label);

const YARN = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><circle cx="31" cy="29" r="21"/><path d="M12 22c12-6 26-5 38 1M10 31c13-6 28-5 41 2M15 41c10-4 21-3 31 1M23 10c8 9 12 24 9 40M36 9c8 9 11 20 9 34M31 50c12 1 14 9 25 5"/></svg>';

const urls = new Map();
export function blobUrl(blob) {
  if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
  return urls.get(blob);
}
export function dropUrls() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
}

export function picture(photo) {
  const box = h('span.pic');
  if (photo) box.append(h('img', { src: blobUrl(photo), alt: '', draggable: false }));
  else box.innerHTML = YARN;
  return box;
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  // 열려 있는 창 위에도 보이도록 맨 위 층으로 올린다
  if (el.showPopover) {
    el.popover = 'manual';
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  }
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('on');
    if (el.hidePopover && el.matches(':popover-open')) el.hidePopover();
  }, 2600);
}

export function openDialog(cls, content, { onclose, locked = false } = {}) {
  const d = h(cls ? `dialog.${cls}` : 'dialog');
  d.append(...[content].flat());
  d.addEventListener('cancel', (e) => { if (locked) e.preventDefault(); });
  d.addEventListener('close', () => { d.remove(); onclose?.(); });
  document.body.append(d);
  d.showModal();
  return d;
}

export function ask(message, detail, okLabel, danger = false) {
  return new Promise((ok) => {
    let answer = false;
    const d = openDialog('', [
      h('h2', {}, message),
      detail && h('p.sub', {}, detail),
      h('div.btns', {},
        button('돌아가기', () => d.close()),
        button(okLabel, () => { answer = true; d.close(); }, danger ? 'btn danger' : 'btn main')),
    ].filter(Boolean), { onclose: () => ok(answer) });
  });
}

export function keypad(onkey, { left = '전체 지움' } = {}) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];
  return h('div.pad', {}, keys.map((k) => button(
    k === 'clear' ? left : k === 'back' ? '지움' : k,
    () => onkey(k),
    k.length > 1 ? 'small' : 'key',
  )));
}

/** 키보드로 누른 숫자도 화면 숫자판과 똑같이 처리한다 */
export function listenKeys(onkey) {
  return (e) => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); onkey(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); onkey('back'); }
  };
}

/** 비밀번호 네 자리를 받는 화면 조각. submit이 문장을 돌려주면 그 문장을 보여주고 다시 받는다 */
export function pinEntry(title, submit) {
  let pin = '';
  let busy = false;
  const dots = h('div.dots', { role: 'status' });
  const message = h('p.error', { role: 'alert' });
  const draw = () => {
    dots.setAttribute('aria-label', `${pin.length}자리 입력함`);
    dots.replaceChildren(...[0, 1, 2, 3].map((i) => h(i < pin.length ? 'i.on' : 'i')));
  };
  const onkey = async (k) => {
    if (busy) return;
    message.textContent = '';
    if (k === 'clear') pin = '';
    else if (k === 'back') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length < 4) return;
    busy = true;
    const error = await submit(pin);
    pin = '';
    busy = false;
    draw();
    if (error) message.textContent = error;
  };
  draw();
  return { node: [h('h2', {}, title), dots, message, keypad(onkey)], onkeydown: listenKeys(onkey) };
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function pickFile(accept) {
  return new Promise((ok) => {
    const input = h('input', { type: 'file', accept });
    input.onchange = () => ok(input.files[0] ?? null);
    input.oncancel = () => ok(null);
    input.click();
  });
}
