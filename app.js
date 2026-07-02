'use strict';

/* ============ IndexedDB ============ */
const DB_NAME = 'gachacolle';
let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      d.createObjectStore('series', { keyPath: 'id', autoIncrement: true });
      const items = d.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
      items.createIndex('seriesId', 'seriesId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const getAllRecs = store => reqP(db.transaction(store).objectStore(store).getAll());
const putRec = (store, val) => reqP(db.transaction(store, 'readwrite').objectStore(store).put(val));
const delRec = (store, key) => reqP(db.transaction(store, 'readwrite').objectStore(store).delete(key));
const clearStore = store => reqP(db.transaction(store, 'readwrite').objectStore(store).clear());

async function deleteSeriesDeep(seriesId) {
  const its = allItems.filter(i => i.seriesId === seriesId);
  for (const it of its) await delRec('items', it.id);
  await delRec('series', seriesId);
}

/* ============ State ============ */
let allSeries = [];
let allItems = [];
let currentSeriesId = null;   // null = home
let filterWork = '';
let sortKey = 'newest';
let detailFilter = 'all';     // all | missing | dupe
let searchQuery = '';
let editingSeriesId = null;
let pendingImageFile = null;
const imgUrls = new Map();

async function loadData() {
  allSeries = await getAllRecs('series');
  allItems = await getAllRecs('items');
}

/* ============ Helpers ============ */
const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const itemsOf = id => allItems.filter(i => i.seriesId === id);
const ownedKinds = id => itemsOf(id).filter(i => i.count > 0).length;
const seriesById = id => allSeries.find(s => s.id === id);

function imgUrl(s) {
  if (!s.image) return null;
  if (!imgUrls.has(s.id)) imgUrls.set(s.id, URL.createObjectURL(s.image));
  return imgUrls.get(s.id);
}

function dropImgUrl(id) {
  if (imgUrls.has(id)) {
    URL.revokeObjectURL(imgUrls.get(id));
    imgUrls.delete(id);
  }
}

function compBadge(s) {
  const owned = ownedKinds(s.id);
  if (s.total) {
    if (owned >= s.total) return '<span class="badge complete">✨ コンプ！</span>';
    return `<span class="badge">${owned}/${s.total}種</span>`;
  }
  return `<span class="badge">${owned}種所持</span>`;
}

function compRatio(s) {
  if (!s.total) return -1;
  return ownedKinds(s.id) / s.total;
}

/* ============ Rendering ============ */
const view = document.getElementById('view');

function render() {
  if (searchQuery.trim()) renderSearch();
  else if (currentSeriesId !== null) renderDetail();
  else renderHome();
}

function cardHTML(s) {
  const url = imgUrl(s);
  const img = url
    ? `<img class="card-img" src="${url}" alt="">`
    : `<div class="card-img placeholder">🎁</div>`;
  return `
    <button class="series-card" data-action="open" data-id="${s.id}">
      ${img}
      <div class="card-body">
        <p class="card-title">${esc(s.name)}</p>
        ${s.work ? `<span class="work-chip">${esc(s.work)}</span><br>` : ''}
        ${compBadge(s)}
      </div>
    </button>`;
}

function renderHome() {
  const works = [...new Set(allSeries.map(s => s.work).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));

  let list = allSeries.slice();
  if (filterWork) list = list.filter(s => s.work === filterWork);
  const sorters = {
    newest: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    name: (a, b) => a.name.localeCompare(b.name, 'ja'),
    comp: (a, b) => compRatio(b) - compRatio(a),
  };
  list.sort(sorters[sortKey]);

  let body;
  if (allSeries.length === 0) {
    body = `
      <div class="empty">
        <div class="big">🎰</div>
        <p>まだシリーズがありません。<br>「＋ シリーズ追加」から最初のガチャを登録しよう！</p>
      </div>`;
  } else if (list.length === 0) {
    body = `<div class="empty"><div class="big">🔍</div><p>この作品のシリーズはまだありません</p></div>`;
  } else {
    body = `<div class="series-grid">${list.map(cardHTML).join('')}</div>`;
  }

  view.innerHTML = `
    <div class="toolbar">
      <select id="work-filter" aria-label="作品名で絞り込み">
        <option value="">すべての作品</option>
        ${works.map(w => `<option value="${esc(w)}" ${w === filterWork ? 'selected' : ''}>${esc(w)}</option>`).join('')}
      </select>
      <select id="sort-select" aria-label="並び替え">
        <option value="newest" ${sortKey === 'newest' ? 'selected' : ''}>追加が新しい順</option>
        <option value="oldest" ${sortKey === 'oldest' ? 'selected' : ''}>追加が古い順</option>
        <option value="name" ${sortKey === 'name' ? 'selected' : ''}>シリーズ名順</option>
        <option value="comp" ${sortKey === 'comp' ? 'selected' : ''}>コンプ率が高い順</option>
      </select>
    </div>
    ${body}
    <div class="data-tools">
      <button class="btn-ghost" data-action="export">📤 バックアップ書き出し</button>
      <button class="btn-ghost" data-action="import">📥 読み込み</button>
    </div>
    <button class="fab" data-action="add-series">＋ シリーズ追加</button>`;
}

function itemRowHTML(it, opts = {}) {
  const dupe = it.count >= 2 ? `<span class="dupe-tag">ダブり</span>` : '';
  const seriesLink = opts.showSeries
    ? (() => {
        const s = seriesById(it.seriesId);
        const label = s ? esc(s.name) + (s.work ? `（${esc(s.work)}）` : '') : '';
        return `<button class="result-series" data-action="open" data-id="${it.seriesId}">📦 ${label}</button>`;
      })()
    : '';
  return `
    <div class="item-row ${it.count === 0 ? 'zero' : ''}">
      <div class="result-main">
        <button class="item-name" data-action="rename-item" data-id="${it.id}" title="タップして名前を変更">${esc(it.name)}</button>
        ${seriesLink}
      </div>
      ${dupe}
      <div class="count-ctrl">
        <button class="count-btn minus" data-action="dec" data-id="${it.id}" ${it.count === 0 ? 'disabled' : ''} aria-label="減らす">−</button>
        <button class="count-num" data-action="set-count" data-id="${it.id}" title="タップして個数を入力">${it.count}<span class="unit">個</span></button>
        <button class="count-btn" data-action="inc" data-id="${it.id}" aria-label="増やす">＋</button>
      </div>
      <button class="item-del" data-action="del-item" data-id="${it.id}" aria-label="削除">✕</button>
    </div>`;
}

function renderDetail() {
  const s = seriesById(currentSeriesId);
  if (!s) { currentSeriesId = null; renderHome(); return; }

  const its = itemsOf(s.id).sort((a, b) => a.createdAt - b.createdAt);
  const missing = its.filter(i => i.count === 0);
  const dupes = its.filter(i => i.count >= 2);
  const shown = detailFilter === 'missing' ? missing : detailFilter === 'dupe' ? dupes : its;

  const url = imgUrl(s);
  const thumb = url ? `<img src="${url}" alt="">` : `<div class="thumb-ph">🎁</div>`;

  let progress = '';
  if (s.total) {
    const owned = ownedKinds(s.id);
    const pct = Math.min(100, Math.round(owned / s.total * 100));
    progress = `
      <div class="progress-wrap">
        <div class="progress-label">${owned >= s.total ? '✨ コンプリート！' : `コンプまであと${s.total - owned}種`}（${owned}/${s.total}）</div>
        <div class="progress-bar"><div class="${owned >= s.total ? 'full' : ''}" style="width:${pct}%"></div></div>
      </div>`;
  }

  const emptyMsg = {
    all: 'アイテムを下のフォームから追加しよう！',
    missing: '未所持のアイテムはありません 🎉',
    dupe: 'ダブっているアイテムはありません',
  }[detailFilter];

  view.innerHTML = `
    <div class="detail-top">
      <button class="btn-back" data-action="back">← 戻る</button>
      <div class="spacer"></div>
      <button class="btn-ghost" data-action="edit-series">✏️ 編集</button>
      <button class="btn-ghost danger" data-action="delete-series">🗑 削除</button>
    </div>
    <div class="detail-head">
      ${thumb}
      <div class="detail-info">
        <h2>${esc(s.name)}</h2>
        ${s.work ? `<span class="work-chip">${esc(s.work)}</span>` : ''}
        ${progress}
      </div>
    </div>
    <div class="tabs">
      <button class="tab ${detailFilter === 'all' ? 'active' : ''}" data-action="tab" data-filter="all">すべて (${its.length})</button>
      <button class="tab ${detailFilter === 'missing' ? 'active' : ''}" data-action="tab" data-filter="missing">未所持 (${missing.length})</button>
      <button class="tab ${detailFilter === 'dupe' ? 'active' : ''}" data-action="tab" data-filter="dupe">ダブり (${dupes.length})</button>
    </div>
    <div class="item-list">
      ${shown.length ? shown.map(it => itemRowHTML(it)).join('') : `<div class="empty"><p>${emptyMsg}</p></div>`}
    </div>
    <form class="add-item-form" id="add-item-form">
      <input name="iname" placeholder="アイテム名を入力" required autocomplete="off">
      <input name="icount" type="number" min="0" inputmode="numeric" value="1" aria-label="個数">
      <button type="submit">追加</button>
    </form>`;
}

function renderSearch() {
  const q = searchQuery.trim().toLowerCase();
  const hits = allItems
    .filter(i => i.name.toLowerCase().includes(q))
    .sort((a, b) => b.count - a.count);
  const totalCount = hits.reduce((n, i) => n + i.count, 0);

  view.innerHTML = `
    <p class="search-head">「${esc(searchQuery.trim())}」の検索結果：${hits.length}件（合計 ${totalCount}個 所持）</p>
    <div class="item-list">
      ${hits.length
        ? hits.map(it => itemRowHTML(it, { showSeries: true })).join('')
        : `<div class="empty"><div class="big">🕳</div><p>見つかりませんでした</p></div>`}
    </div>`;
}

/* ============ Series dialog ============ */
const dialog = document.getElementById('series-dialog');
const fImage = document.getElementById('f-image');
const fPreview = document.getElementById('img-preview');
const fHint = document.getElementById('img-hint');
const fName = document.getElementById('f-name');
const fWork = document.getElementById('f-work');
const fTotal = document.getElementById('f-total');

function openSeriesDialog(series = null) {
  editingSeriesId = series ? series.id : null;
  pendingImageFile = null;
  document.getElementById('series-dialog-title').textContent = series ? 'シリーズを編集' : 'シリーズを追加';
  fName.value = series ? series.name : '';
  fWork.value = series?.work || '';
  fTotal.value = series?.total || '';
  fImage.value = '';
  const url = series ? imgUrl(series) : null;
  fPreview.src = url || '';
  fPreview.hidden = !url;
  fHint.hidden = !!url;
  const works = [...new Set(allSeries.map(s => s.work).filter(Boolean))];
  document.getElementById('work-list').innerHTML = works.map(w => `<option value="${esc(w)}">`).join('');
  dialog.showModal();
}

fImage.addEventListener('change', () => {
  const file = fImage.files[0];
  if (!file) return;
  pendingImageFile = file;
  fPreview.src = URL.createObjectURL(file);
  fPreview.hidden = false;
  fHint.hidden = true;
});

document.getElementById('btn-dialog-cancel').addEventListener('click', () => dialog.close());

document.getElementById('series-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = fName.value.trim();
  if (!name) return;
  const total = parseInt(fTotal.value, 10);
  const rec = editingSeriesId !== null
    ? { ...seriesById(editingSeriesId) }
    : { createdAt: Date.now(), image: null };
  rec.name = name;
  rec.work = fWork.value.trim();
  rec.total = Number.isFinite(total) && total > 0 ? total : null;
  if (pendingImageFile) {
    rec.image = pendingImageFile;
    if (editingSeriesId !== null) dropImgUrl(editingSeriesId);
  }
  const id = await putRec('series', rec);
  dialog.close();
  await loadData();
  if (editingSeriesId === null) currentSeriesId = id; // 追加後はすぐアイテム登録へ
  render();
});

/* ============ Export / Import ============ */
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function dataURLToBlob(u) {
  const [meta, b64] = u.split(',');
  const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function exportData() {
  const series = [];
  for (const s of allSeries) {
    const { image, ...rest } = s;
    series.push({ ...rest, imageData: image ? await blobToDataURL(image) : null });
  }
  const payload = {
    app: 'gachacolle',
    version: 1,
    exportedAt: new Date().toISOString(),
    series,
    items: allItems,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `gacha-nikki-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importData(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
    if (data.app !== 'gachacolle' || !Array.isArray(data.series) || !Array.isArray(data.items)) throw new Error('bad format');
  } catch {
    alert('読み込めませんでした。ガチャ日記のバックアップファイル（.json）を選んでください。');
    return;
  }
  const ok = confirm(
    `バックアップ（シリーズ${data.series.length}件・アイテム${data.items.length}件）を読み込みます。\n現在のデータはすべて置き換えられます。よろしいですか？`
  );
  if (!ok) return;
  await clearStore('series');
  await clearStore('items');
  for (const s of data.series) {
    const { imageData, ...rest } = s;
    rest.image = imageData ? dataURLToBlob(imageData) : null;
    await putRec('series', rest);
  }
  for (const it of data.items) await putRec('items', it);
  for (const id of [...imgUrls.keys()]) dropImgUrl(id);
  currentSeriesId = null;
  filterWork = '';
  searchQuery = '';
  document.getElementById('global-search').value = '';
  await loadData();
  render();
  alert('読み込みが完了しました！');
}

document.getElementById('import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) await importData(file);
});

/* ============ Event delegation ============ */
view.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id ? Number(el.dataset.id) : null;

  switch (action) {
    case 'open': {
      searchQuery = '';
      document.getElementById('global-search').value = '';
      currentSeriesId = id;
      detailFilter = 'all';
      render();
      window.scrollTo(0, 0);
      break;
    }
    case 'back':
      currentSeriesId = null;
      render();
      break;
    case 'add-series':
      openSeriesDialog();
      break;
    case 'export':
      await exportData();
      break;
    case 'import':
      document.getElementById('import-file').click();
      break;
    case 'edit-series':
      openSeriesDialog(seriesById(currentSeriesId));
      break;
    case 'delete-series': {
      const s = seriesById(currentSeriesId);
      if (!confirm(`「${s.name}」とそのアイテムをすべて削除します。よろしいですか？`)) return;
      await deleteSeriesDeep(s.id);
      dropImgUrl(s.id);
      currentSeriesId = null;
      await loadData();
      render();
      break;
    }
    case 'tab':
      detailFilter = el.dataset.filter;
      render();
      break;
    case 'inc':
    case 'dec': {
      const it = allItems.find(i => i.id === id);
      if (!it) return;
      it.count = Math.max(0, it.count + (action === 'inc' ? 1 : -1));
      await putRec('items', it);
      render();
      break;
    }
    case 'set-count': {
      const it = allItems.find(i => i.id === id);
      if (!it) return;
      const v = prompt(`「${it.name}」の所持個数`, it.count);
      if (v === null) return;
      const n = parseInt(v, 10);
      if (!Number.isFinite(n) || n < 0) return;
      it.count = n;
      await putRec('items', it);
      render();
      break;
    }
    case 'rename-item': {
      const it = allItems.find(i => i.id === id);
      if (!it) return;
      const v = prompt('アイテム名', it.name);
      if (v === null || !v.trim()) return;
      it.name = v.trim();
      await putRec('items', it);
      render();
      break;
    }
    case 'del-item': {
      const it = allItems.find(i => i.id === id);
      if (!it) return;
      if (!confirm(`「${it.name}」を削除しますか？`)) return;
      await delRec('items', it.id);
      await loadData();
      render();
      break;
    }
  }
});

view.addEventListener('submit', async e => {
  if (e.target.id !== 'add-item-form') return;
  e.preventDefault();
  const nameInput = e.target.elements.iname;
  const countInput = e.target.elements.icount;
  const name = nameInput.value.trim();
  if (!name) return;
  const n = parseInt(countInput.value, 10);
  await putRec('items', {
    seriesId: currentSeriesId,
    name,
    count: Number.isFinite(n) && n >= 0 ? n : 0,
    createdAt: Date.now(),
  });
  await loadData();
  render();
  const form = document.getElementById('add-item-form');
  if (form) form.elements.iname.focus();
});

view.addEventListener('change', e => {
  if (e.target.id === 'work-filter') {
    filterWork = e.target.value;
    render();
  } else if (e.target.id === 'sort-select') {
    sortKey = e.target.value;
    render();
  }
});

document.getElementById('global-search').addEventListener('input', e => {
  searchQuery = e.target.value;
  render();
});

/* ============ Init ============ */
(async () => {
  db = await openDB();
  await loadData();
  render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
