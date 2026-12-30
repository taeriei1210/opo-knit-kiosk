import { formatTime } from './logic.js';
import { h, picture, pickFile } from './ui.js';
import { makeOriginal, makeCutout } from './photo.js';
import { takePhoto } from './admin.js';

const $ = (id) => document.getElementById(id);

// 가게와 같은 방식(IndexedDB)으로, 이름이 다른 저장소에 시각을 적어 둔다
const open = indexedDB.open('opo-kiosk-test', 1);
open.onupgradeneeded = () => open.result.createObjectStore('t');
open.onerror = () => { $('kept').textContent = '이 브라우저에서는 저장할 수 없어요. 게스트 모드나 시크릿 창인지 확인해 주세요.'; };
open.onsuccess = () => {
  const store = open.result.transaction('t', 'readwrite').objectStore('t');
  const get = store.get('visits');
  get.onsuccess = () => {
    const visits = get.result ?? { first: Date.now(), count: 0 };
    visits.count += 1;
    store.put(visits, 'visits');
    $('kept').textContent = visits.count === 1 ? `지금 처음 열었어요. 시각: ${formatTime(visits.first)}` : `처음 연 시각: ${formatTime(visits.first)} (이번이 ${visits.count}번째)`;
  };
};
navigator.storage?.persist?.();

const conn = () => (navigator.onLine ? '' : ' 지금 인터넷이 끊긴 상태예요.');
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
    .then(() => { $('offline').textContent = `준비가 끝났어요.${conn()}`; })
    .catch(() => { $('offline').textContent = `준비하지 못했어요. 인터넷에 연결하고 새로고침해 주세요.${conn()}`; });
} else $('offline').textContent = '이 브라우저는 인터넷 없이 열기를 지원하지 않아요.';

async function run(source) {
  if (!source) return;
  $('file').disabled = true;
  $('camera').disabled = true;
  $('time').textContent = '배경을 지우는 중이에요…';
  $('result').replaceChildren();
  try {
    const original = await makeOriginal(source);
    const start = performance.now();
    const cut = await makeCutout(source);
    $('time').textContent = `${((performance.now() - start) / 1000).toFixed(1)}초 걸렸어요. 처음 한 번은 준비 때문에 더 걸려요.`;
    $('result').append(...[[cut, '누끼'], [original, '원본']].map(([b, t]) => h('div', {}, picture(b), h('p', {}, t))));
  } catch (e) {
    $('time').textContent = `실패했어요: ${e.message}`;
  }
  $('file').disabled = false;
  $('camera').disabled = false;
}
$('file').onclick = async () => run(await pickFile('image/*'));
$('camera').onclick = async () => run(await takePhoto());
