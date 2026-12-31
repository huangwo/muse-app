'use strict';

const MUSE_URL = 'https://muse.ai';
const WAITLIST_URL = 'https://zonghengmuse.xyz';
const RELEASES_API = 'https://api.github.com/repos/huangwo/muse-app/releases';
const RELEASES_PAGE = 'https://github.com/huangwo/muse-app/releases/latest';
const AVATAR_COLORS = [
  '#4f7cac', '#7d6ba8', '#a86a7d', '#b07d4f', '#5f8d6e',
  '#5b8a99', '#a89a5b', '#a85f5f', '#6a6fa8', '#8a7a66',
];

let accounts = []; // 数组顺序即显示顺序，第一个是默认账号
let settings = { proxy: { enabled: false, type: 'http', host: '', port: '', user: '', pass: '' } };
let appVersion = '1.0.1';
let quotaState = '额度暂不可用';
let currentView = 'home'; // web | home | accounts | about | waitlist
let activeAccountId = null; // 主区域当前显示的账号
const accountViews = new Map(); // accountId -> main-area webview（常驻保活，切换只改显隐）
let waitlistView = null;
const preloadViews = new Map(); // accountId -> hidden webview
const quotaTimers = new Map(); // accountId -> interval id
let preloadQueueTimer = null;

const $ = (sel) => document.querySelector(sel);

// 线性 SVG 图标（stroke=currentColor），不用表情符号
function svgIcon(paths, filled) {
  return '<svg class="icon" viewBox="0 0 24 24" ' +
    (filled
      ? 'fill="currentColor">'
      : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">') +
    paths + '</svg>';
}
const ICONS = {
  trash: svgIcon('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
  ellipsis: svgIcon('<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>', true),
  chevronRight: svgIcon('<path d="M9 5l7 7-7 7"/>'),
  users: svgIcon('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6"/><path d="M17.5 15.3c2 .6 3.5 2.2 4 4.7"/>'),
  chart: svgIcon('<path d="M5 20v-6M12 20V6M19 20v-9"/><path d="M3 20h18"/>'),
  clock: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
  external: svgIcon('<path d="M14 4h6v6"/><path d="M20 4L11 13"/><path d="M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6"/>'),
  star: svgIcon('<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/>'),
  refresh: svgIcon('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>'),
  user: svgIcon('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-3.8 4-5.5 7.5-5.5s6.5 1.7 7.5 5.5"/>'),
  pencil: svgIcon('<path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4z"/><path d="M14.5 6.5l3 3"/>'),
  copy: svgIcon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  check: svgIcon('<path d="M4 12.5l5 5L20 6.5"/>'),
};



function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function relative(iso) {
  if (!iso) return '刚刚使用';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60 * 1000) return '刚刚使用';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return mins + ' 分钟前';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours + ' 小时前';
  const days = Math.floor(hours / 24);
  if (days < 30) return days + ' 天前';
  const d = new Date(iso);
  return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
}

function avatarColor(acc) {
  let h = 0;
  const s = String(acc.id || acc.name || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function avatarHTML(acc, small) {
  const initial = esc((acc.name || 'M').trim().charAt(0).toUpperCase() || 'M');
  return `<span class="avatar${small ? ' small' : ''}" style="background:${avatarColor(acc)}">${initial}</span>`;
}

function quotaBarClass(pct) {
  if (pct >= 100) return 'full';
  if (pct >= 80) return 'high';
  return '';
}

let toastTimer = null;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function saveAccounts() {
  await window.museAPI.saveAccounts(accounts);
}

function accountById(id) {
  return accounts.find((a) => a.id === id);
}

/* ================= 渲染 ================= */

function renderSidebar() {
  const box = $('#sidebar-accounts');
  if (!accounts.length) {
    box.innerHTML = '<div class="sidebar-empty muted">还没有账号<br>点下面添加第一个</div>';
    return;
  }
  box.innerHTML = accounts.map((acc, i) => {
    const pct = Math.max(0, Math.min(100, acc.planUsed || 0));
    const quotaText = acc.planValue
      ? `本周 ${acc.planValue}${acc.extraValue ? ' · 额外 ' + acc.extraValue : ''}`
      : quotaState;
    return `
    <div class="side-account${currentView === 'web' && acc.id === activeAccountId ? ' active' : ''}"
         data-id="${acc.id}" draggable="true" title="点击切换 · 拖拽排序，顶上的是默认账号">
      ${avatarHTML(acc)}
      <div class="side-main">
        <div class="side-name-row">
          <span class="side-name">${esc(acc.name)}</span>
          ${i === 0 ? '<span class="badge">默认</span>' : ''}
        </div>
        <div class="side-sub">${esc(acc.status || '登录正常')} · ${esc(relative(acc.lastUsed))}</div>
        <div class="side-progress"><div class="${quotaBarClass(pct)}" style="width:${pct}%"></div></div>
        <div class="side-quota">${esc(quotaText)}</div>
      </div>
      <span class="status-dot${(acc.status || '登录正常') === '登录正常' ? '' : ' bad'}"></span>
    </div>`;
  }).join('');
  box.querySelectorAll('.side-account').forEach((row) => {
    const id = row.dataset.id;
    row.addEventListener('click', () => selectAccount(id));
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showAccountMenu(id, e.clientX, e.clientY);
    });
    bindDrag(row);
  });
}

function accountCardHTML(acc, index, detailed) {
  const isDefault = index === 0;
  const pct = Math.max(0, Math.min(100, acc.planUsed || 0));
  let quota = '';
  if (detailed) {
    quota = `
      <div class="quota-row">
        <div><div class="quota-label">本周免费额度</div>
          <div class="quota-value">${esc(acc.planValue || quotaState)}</div></div>
        <div><div class="quota-label">额外额度</div>
          <div class="quota-value">${esc(acc.extraValue || quotaState)}</div></div>
      </div>
      <div class="progress"><div class="${quotaBarClass(pct)}" style="width:${pct}%"></div></div>`;
  }
  const actions = detailed
    ? `<button class="icon-btn red" data-action="delete" title="删除账号">${ICONS.trash}</button>
       <button class="icon-btn" data-action="menu" title="更多操作">${ICONS.ellipsis}</button>`
    : '<span class="chevron">' + ICONS.chevronRight + '</span>';
  return `
    <div class="card account-card${acc.id === activeAccountId ? ' is-active' : ''}" data-id="${acc.id}" ${detailed ? 'draggable="true" title="拖拽排序，排在最顶上的是默认账号"' : ''}>
      <div class="account-row">
        ${avatarHTML(acc)}
        <div class="account-main">
          <div class="account-name">${esc(acc.name)}</div>
          <div class="account-sub">${esc(acc.status || '登录正常')} · ${esc(relative(acc.lastUsed))}</div>
        </div>
        ${isDefault ? '<span class="badge">默认</span>' : ''}
        ${actions}
      </div>
      ${quota}
    </div>`;
}

function overviewHTML() {
  const normal = accounts.filter((a) => (a.status || '登录正常') === '登录正常').length;
  const withQuota = accounts.filter((a) => typeof a.planUsed === 'number');
  const best = withQuota.length
    ? withQuota.reduce((m, a) => (a.planUsed < m.planUsed ? a : m))
    : null;
  return `
    <div class="card">
      <div class="card-title">账号概览</div>
      <div class="overview-row">
        <span class="label">${ICONS.users}共 ${accounts.length} 个账号</span>
        <span class="${normal === accounts.length ? 'ok' : 'warn'}">${
          normal === accounts.length ? '全部正常' : normal + ' 个正常 · ' + (accounts.length - normal) + ' 个异常'
        }</span>
      </div>
      <div class="overview-row">
        <span class="label">${ICONS.chart}周额度最多</span>
        <span class="muted">${best ? esc(best.name) + ' · 剩余 ' + (100 - best.planUsed) + '%' : '周额度读取中…'}</span>
      </div>
      <p class="muted" style="margin-top:8px">拖拽账号可以排序，排在最顶上的是默认账号。Ctrl+1~9 快速切换账号。</p>
    </div>`;
}

function renderHome() {
  const stats = $('#home-stats');
  const box = $('#home-accounts');
  if (!accounts.length) {
    stats.innerHTML = '';
    box.innerHTML = `
      <div class="card empty">
        <img class="logo-img" src="assets/logo.png" alt="Muse" />
        <h2>尚未登录</h2>
        <p class="muted">添加账号后会显示在这里，点击任意账号直接进入。</p>
        <div class="row-gap" style="justify-content:center">
          <button class="btn primary" id="home-go-login">添加账号</button>
        </div>
      </div>`;
    $('#home-go-login').addEventListener('click', addAccount);
    return;
  }
  stats.innerHTML = overviewHTML();
  box.innerHTML =
    `<div class="section-title"><span class="t">全部账号</span>
       <span class="muted">共 ${accounts.length} 个 · 点击切换</span></div>` +
    accounts.map((acc, i) => accountCardHTML(acc, i, true)).join('');
  box.querySelectorAll('.account-card').forEach((card) => {
    const id = card.dataset.id;
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-action]')) return;
      selectAccount(id);
    });
    card.querySelector('[data-action="delete"]').addEventListener('click', () => confirmDelete(id));
    card.querySelector('[data-action="menu"]').addEventListener('click', (e) => {
      e.stopPropagation();
      showAccountMenu(id, e.clientX, e.clientY);
    });
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showAccountMenu(id, e.clientX, e.clientY);
    });
  });
}

function renderAccounts() {
  const overview = $('#account-overview');
  const list = $('#account-list');
  if (!accounts.length) {
    overview.innerHTML = '';
    list.innerHTML = `
      <div class="card empty">
        <img class="logo-img" src="assets/logo.png" alt="Muse" />
        <h2>还没有账号</h2>
        <p class="muted">点击右上角的「添加账号」。添加后可以查看本周免费额度和额外额度。</p>
      </div>`;
    return;
  }
  overview.innerHTML = overviewHTML();
  list.innerHTML = accounts.map((acc, i) => accountCardHTML(acc, i, true)).join('');
  list.querySelectorAll('.account-card').forEach((card) => {
    const id = card.dataset.id;
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-action]')) return;
      selectAccount(id);
    });
    card.querySelector('[data-action="delete"]').addEventListener('click', () => confirmDelete(id));
    card.querySelector('[data-action="menu"]').addEventListener('click', (e) => {
      e.stopPropagation();
      showAccountMenu(id, e.clientX, e.clientY);
    });
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showAccountMenu(id, e.clientX, e.clientY);
    });
    bindDrag(card);
  });
}

function renderToolbar() {
  const bar = $('#toolbar');
  const showBar = currentView === 'web' || currentView === 'waitlist';
  bar.classList.toggle('hidden', !showBar);
  if (!showBar) return;
  const isWaitlist = currentView === 'waitlist';
  const acc = isWaitlist ? null : accountById(activeAccountId);
  $('#toolbar-avatar').outerHTML = isWaitlist
    ? '<span id="toolbar-avatar" class="avatar small neutral">' + ICONS.clock + '</span>'
    : avatarHTML(acc || { name: 'M', id: '' }, true).replace('class="avatar small"', 'id="toolbar-avatar" class="avatar small"');
  $('#toolbar-name').textContent = isWaitlist ? '解除等候' : (acc ? acc.name : 'Muse');
  $('#toolbar-sub').textContent = isWaitlist
    ? '第三方解除等候网站'
    : acc
      ? `${acc.status || '登录正常'}${acc.planValue ? ' · 本周 ' + acc.planValue : ''}${accounts[0] && accounts[0].id === acc.id ? ' · 默认账号' : ''}`
      : '';
  $('#tb-quota').classList.toggle('hidden', isWaitlist);
  $('#tb-menu').classList.toggle('hidden', isWaitlist);
  updateNavButtons();
}

function render() {
  renderSidebar();
  renderHome();
  renderAccounts();
  renderToolbar();
  document.querySelectorAll('#sidebar-nav .nav-item[data-view]').forEach((el) =>
    el.classList.toggle('active', el.dataset.view === currentView));
}

/* ================= 拖拽排序（侧边栏行 + 管理卡片共用） ================= */

let dragId = null;

function bindDrag(el) {
  el.addEventListener('dragstart', (e) => {
    dragId = el.dataset.id;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch (_) {}
  });
  el.addEventListener('dragend', () => {
    dragId = null;
    document.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((c) =>
      c.classList.remove('dragging', 'drop-before', 'drop-after'));
  });
  el.addEventListener('dragover', (e) => {
    if (!dragId || dragId === el.dataset.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = el.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    el.classList.toggle('drop-after', after);
    el.classList.toggle('drop-before', !after);
  });
  el.addEventListener('dragleave', () => {
    el.classList.remove('drop-before', 'drop-after');
  });
  el.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (!dragId || dragId === el.dataset.id) return;
    const rect = el.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    const from = accounts.findIndex((a) => a.id === dragId);
    if (from < 0) return;
    const [moved] = accounts.splice(from, 1);
    let to = accounts.findIndex((a) => a.id === el.dataset.id);
    if (after) to += 1;
    accounts.splice(to, 0, moved);
    dragId = null;
    await saveAccounts();
    render();
    toast('已排序，顶上的「' + accounts[0].name + '」是默认账号');
  });
}

/* ================= 主区域切换 / 账号 webview ================= */

function makeWebview(url, partition) {
  const wv = document.createElement('webview');
  wv.setAttribute('src', url);
  if (partition) wv.setAttribute('partition', partition);
  wv.setAttribute('allowpopups', '');
  return wv;
}

function ensureAccountView(id) {
  let wv = accountViews.get(id);
  if (wv) return wv;
  wv = makeWebview(MUSE_URL, 'persist:account-' + id);
  wv.dataset.accountId = id;
  $('#webview-stack').appendChild(wv);
  accountViews.set(id, wv);
  attachQuota(wv, id);
  ['did-navigate', 'did-navigate-in-page', 'did-finish-load', 'dom-ready'].forEach((ev) =>
    wv.addEventListener(ev, () => { if (id === activeAccountId) updateNavButtons(); }));
  return wv;
}

function showView(view) {
  currentView = view;
  $('#view-web').classList.toggle('hidden', view !== 'web' && view !== 'waitlist');
  $('#view-home').classList.toggle('hidden', view !== 'home');
  $('#view-accounts').classList.toggle('hidden', view !== 'accounts');
  $('#view-about').classList.toggle('hidden', view !== 'about');
  // webview 显隐：只显示当前账号（或解除等候），其余保活隐藏
  accountViews.forEach((wv, id) => {
    wv.classList.toggle('wv-hidden', !(view === 'web' && id === activeAccountId));
  });
  if (waitlistView) waitlistView.classList.toggle('wv-hidden', view !== 'waitlist');
  $('#web-empty').classList.toggle('hidden', !(view === 'web' && !accounts.length));
  render();
  if (view === 'accounts' || view === 'home') schedulePreload();
}

async function selectAccount(id) {
  const acc = accountById(id);
  if (!acc) return;
  activeAccountId = id;
  ensureAccountView(id);
  acc.lastUsed = new Date().toISOString();
  await saveAccounts();
  showView('web');
}

function openWaitlist() {
  if (!waitlistView) {
    waitlistView = makeWebview(WAITLIST_URL, 'persist:waitlist');
    $('#webview-stack').appendChild(waitlistView);
    ['did-navigate', 'did-navigate-in-page', 'did-finish-load', 'dom-ready'].forEach((ev) =>
      waitlistView.addEventListener(ev, () => { if (currentView === 'waitlist') updateNavButtons(); }));
  }
  showView('waitlist');
}

function currentWebview() {
  if (currentView === 'waitlist') return waitlistView;
  if (currentView === 'web' && activeAccountId) return accountViews.get(activeAccountId) || null;
  return null;
}

function updateNavButtons() {
  const wv = currentWebview();
  let back = false;
  let forward = false;
  try {
    if (wv && typeof wv.canGoBack === 'function') back = wv.canGoBack();
    if (wv && typeof wv.canGoForward === 'function') forward = wv.canGoForward();
  } catch (_) {}
  $('#tb-back').disabled = !back;
  $('#tb-forward').disabled = !forward;
}

/* ================= 额度 ================= */

// 把额度脚本注入 webview，并轮询 window.__museQuotaDetail
function attachQuota(wv, accountId) {
  let injected = false;
  const inject = async () => {
    try {
      await wv.executeJavaScript(window.MUSE_QUOTA_SCRIPT);
      injected = true;
      setTimeout(() => {
        wv.executeJavaScript(
          'window.__museRefreshBackendQuota && window.__museRefreshBackendQuota(true)'
        ).catch(() => {});
      }, 1200);
    } catch (_) {}
  };
  wv.addEventListener('dom-ready', inject);
  pollQuota(wv, accountId, () => injected);
}

function pollQuota(wv, accountId, isInjected) {
  stopPollQuota(accountId);
  let tries = 0;
  const timer = setInterval(async () => {
    tries += 1;
    if (tries > 20) { stopPollQuota(accountId); return; } // 最多轮询约 40 秒
    if (isInjected && !isInjected()) return;
    try {
      const detail = await wv.executeJavaScript('window.__museQuotaDetail || null');
      const auth = await wv.executeJavaScript(
        'window.__museAuthCheck ? window.__museAuthCheck.status : null'
      ).catch(() => null);
      const acc = accountById(accountId);
      if (!acc) { stopPollQuota(accountId); return; }
      let changed = false;
      if (detail && detail.planLabel) {
        if (detail.planValue && acc.planValue !== detail.planValue) { acc.planValue = detail.planValue; changed = true; }
        if (typeof detail.planUsedPercent === 'number' && acc.planUsed !== detail.planUsedPercent) {
          acc.planUsed = detail.planUsedPercent; changed = true;
        }
        if (detail.extraValue && acc.extraValue !== detail.extraValue) { acc.extraValue = detail.extraValue; changed = true; }
        if (acc.status !== '登录正常') { acc.status = '登录正常'; changed = true; }
      } else if (auth === 'invalid' && acc.status !== '登录失效') {
        acc.status = '登录失效'; changed = true;
      }
      if (changed) {
        acc.quotaAt = new Date().toISOString();
        await saveAccounts();
        render();
      }
      if (detail && detail.planLabel) stopPollQuota(accountId);
    } catch (_) {
      // webview 正在导航或已销毁，下一轮再试
    }
  }, 2000);
  quotaTimers.set(accountId, timer);
}

function stopPollQuota(accountId) {
  const t = quotaTimers.get(accountId);
  if (t) { clearInterval(t); quotaTimers.delete(accountId); }
}

// 预加载每个账号网页读额度（和 iOS 版一样），逐个错开创建避免卡顿；已打开的账号跳过
function schedulePreload() {
  if (currentView !== 'accounts' && currentView !== 'home') return;
  clearTimeout(preloadQueueTimer);
  const queue = accounts
    .filter((a) => !preloadViews.has(a.id) && !accountViews.has(a.id))
    .map((a) => a.id);
  let i = 0;
  const next = () => {
    if ((currentView !== 'accounts' && currentView !== 'home') || i >= queue.length) return;
    ensurePreloadView(queue[i]);
    i += 1;
    preloadQueueTimer = setTimeout(next, 1500);
  };
  preloadQueueTimer = setTimeout(next, 400);
}

function ensurePreloadView(accountId) {
  let wv = preloadViews.get(accountId);
  if (wv) return wv;
  wv = makeWebview(MUSE_URL, 'persist:account-' + accountId);
  $('#preload-pool').appendChild(wv);
  preloadViews.set(accountId, wv);
  attachQuota(wv, accountId);
  return wv;
}

function refreshQuota(accountId) {
  quotaState = '加载中';
  render();
  setTimeout(() => { if (quotaState === '加载中') { quotaState = '额度暂不可用'; render(); } }, 8000);
  const main = accountViews.get(accountId);
  if (main) {
    // 已打开的账号：直接在它的网页里刷新额度，不重载页面
    main.executeJavaScript(
      'window.__museRefreshBackendQuota && window.__museRefreshBackendQuota(true)'
    ).catch(() => {});
    pollQuota(main, accountId, null);
  } else {
    const wv = ensurePreloadView(accountId);
    try { wv.reload(); } catch (_) {}
    setTimeout(() => pollQuota(wv, accountId, null), 2500);
  }
  toast('正在刷新额度…');
}

/* ================= 账号操作 ================= */

function showModal(html) {
  $('#modal').innerHTML = html;
  $('#modal-backdrop').classList.remove('hidden');
}
function hideModal() {
  $('#modal-backdrop').classList.add('hidden');
  $('#modal').innerHTML = '';
}

function promptName(title, initial, confirmText, onConfirm, hint) {
  showModal(`
    <h2>${esc(title)}</h2>
    ${hint ? `<p class="muted">${esc(hint)}</p>` : ''}
    <label class="field">账号名字</label>
    <input type="text" id="modal-name" value="${esc(initial)}" />
    <div class="modal-actions">
      <button class="btn ghost" id="modal-cancel">取消</button>
      <button class="btn primary" id="modal-ok">${esc(confirmText)}</button>
    </div>`);
  const input = $('#modal-name');
  input.focus();
  input.select();
  const submit = () => { const v = input.value.trim(); hideModal(); onConfirm(v); };
  $('#modal-cancel').addEventListener('click', hideModal);
  $('#modal-ok').addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

function addAccount() {
  promptName('创建账号', '账号 ' + (accounts.length + 1), '创建并登录', async (name) => {
    const acc = {
      id: uuid(),
      name: name || '账号',
      created: new Date().toISOString(),
      lastUsed: null,
      status: '登录正常',
      planValue: null,
      planUsed: null,
      extraValue: null,
      quotaAt: null,
    };
    accounts.push(acc);
    await saveAccounts();
    render();
    selectAccount(acc.id);
  }, '会打开 Muse 官方网页登录，这个账号单独一个容器，和其他账号互不干扰。');
}

function renameAccount(id) {
  const acc = accountById(id);
  if (!acc) return;
  promptName('修改备注', acc.name, '保存', async (name) => {
    if (name) acc.name = name;
    await saveAccounts();
    render();
  });
}

function confirmDelete(id) {
  const acc = accountById(id);
  if (!acc) return;
  showModal(`
    <h2>删除账号</h2>
    <p class="muted">确定删除「${esc(acc.name)}」吗？删除后，本应用保存的账号资料、本地会话和对应缓存会被清除。该操作不会自动退出 Muse 网站服务器上的登录状态。</p>
    <div class="modal-actions">
      <button class="btn ghost" id="modal-cancel">取消</button>
      <button class="btn danger" id="modal-ok">确认删除</button>
    </div>`);
  $('#modal-cancel').addEventListener('click', hideModal);
  $('#modal-ok').addEventListener('click', async () => {
    hideModal();
    stopPollQuota(id);
    const pre = preloadViews.get(id);
    if (pre) { pre.remove(); preloadViews.delete(id); }
    const main = accountViews.get(id);
    if (main) { main.remove(); accountViews.delete(id); }
    const wasActive = activeAccountId === id;
    accounts = accounts.filter((a) => a.id !== id);
    await saveAccounts();
    await window.museAPI.clearAccountData(id);
    if (wasActive) {
      activeAccountId = accounts.length ? accounts[0].id : null;
      if (activeAccountId) { ensureAccountView(activeAccountId); showView('web'); }
      else showView('home');
    } else {
      render();
    }
    toast('账号已删除');
  });
}

async function moveToTop(id) {
  const i = accounts.findIndex((a) => a.id === id);
  if (i <= 0) return;
  const [acc] = accounts.splice(i, 1);
  accounts.unshift(acc);
  await saveAccounts();
  render();
  toast('「' + acc.name + '」已设为默认账号');
}

function showAccountMenu(id, x, y) {
  const menu = $('#context-menu');
  menu.innerHTML = `
    <button data-cmd="open">${ICONS.external}打开账号</button>
    <button data-cmd="top">${ICONS.star}移到最上面（设为默认）</button>
    <button data-cmd="quota">${ICONS.refresh}刷新额度</button>
    <button data-cmd="relogin">${ICONS.user}重新登录</button>
    <button data-cmd="rename">${ICONS.pencil}修改备注</button>
    <button data-cmd="copy">${ICONS.copy}复制账号标识</button>
    <button data-cmd="delete" class="danger">${ICONS.trash}删除账号</button>`;
  menu.classList.remove('hidden');
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 12)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 12)) + 'px';
  menu.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      menu.classList.add('hidden');
      const cmd = btn.dataset.cmd;
      if (cmd === 'open') selectAccount(id);
      else if (cmd === 'top') moveToTop(id);
      else if (cmd === 'quota') refreshQuota(id);
      else if (cmd === 'relogin') {
        await selectAccount(id);
        const wv = accountViews.get(id);
        if (wv) { try { wv.reload(); } catch (_) {} }
      } else if (cmd === 'rename') renameAccount(id);
      else if (cmd === 'delete') confirmDelete(id);
      else if (cmd === 'copy') {
        try { await navigator.clipboard.writeText(id); toast('账号标识已复制'); }
        catch (_) { toast('复制失败：' + id); }
      }
    });
  });
}

/* ================= 代理设置 ================= */

function showProxySettings() {
  const p = settings.proxy || {};
  showModal(`
    <h2>代理设置</h2>
    <div class="switch-row"><span>启用代理</span>
      <input type="checkbox" id="proxy-enabled" ${p.enabled ? 'checked' : ''} /></div>
    <label class="field">类型</label>
    <select id="proxy-type">
      <option value="http" ${p.type !== 'socks5' ? 'selected' : ''}>HTTP</option>
      <option value="socks5" ${p.type === 'socks5' ? 'selected' : ''}>SOCKS5</option>
    </select>
    <label class="field">服务器地址，如 127.0.0.1</label>
    <input type="text" id="proxy-host" value="${esc(p.host || '')}" />
    <label class="field">端口，如 7890</label>
    <input type="number" id="proxy-port" value="${esc(p.port || '')}" />
    <label class="field">认证账号（可选）</label>
    <input type="text" id="proxy-user" value="${esc(p.user || '')}" />
    <label class="field">认证密码（可选）</label>
    <input type="password" id="proxy-pass" value="${esc(p.pass || '')}" />
    <p class="muted" style="margin-top:14px">应用级全局代理，所有账号共用。填代理软件的本地地址和端口，保存后重新打开账号生效。</p>
    <div class="modal-actions">
      <button class="btn ghost" id="modal-cancel">取消</button>
      <button class="btn primary" id="modal-ok">保存</button>
    </div>`);
  $('#modal-cancel').addEventListener('click', hideModal);
  $('#modal-ok').addEventListener('click', async () => {
    settings.proxy = {
      enabled: $('#proxy-enabled').checked,
      type: $('#proxy-type').value,
      host: $('#proxy-host').value.trim(),
      port: $('#proxy-port').value.trim(),
      user: $('#proxy-user').value.trim(),
      pass: $('#proxy-pass').value,
    };
    await window.museAPI.saveSettings(settings, accounts.map((a) => a.id));
    hideModal();
    toast('代理设置已保存，重新打开账号生效');
  });
}

/* ================= 检查更新 ================= */

function compareVersion(a, b) {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

async function checkUpdate() {
  const text = $('#update-text');
  const btn = $('#btn-check-update');
  const dl = $('#btn-download-update');
  btn.disabled = true;
  text.textContent = '检查中…';
  try {
    const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    const json = (Array.isArray(list) ? list : []).find((r) =>
      String(r.tag_name || '').startsWith('windows-v')) || {};
    const tag = String(json.tag_name || '').replace(/^windows-v/, '');
    if (!tag) {
      text.textContent = '还没发布过新版本';
      dl.classList.add('hidden');
    } else if (compareVersion(tag, appVersion) > 0) {
      text.textContent = '有新版本 ' + tag + '，点下面下载安装包覆盖安装';
      dl.classList.remove('hidden');
      dl.onclick = () => window.museAPI.openExternal(json.html_url || RELEASES_PAGE);
    } else {
      text.textContent = '已经是最新版本 ' + appVersion;
      dl.classList.add('hidden');
    }
  } catch (_) {
    text.textContent = '检查失败，网络可能访问不了 GitHub';
  } finally {
    btn.disabled = false;
  }
}

/* ================= 备份导出 / 导入（与 iOS 版 .musebackup 互通） ================= */

async function exportBackup() {
  const text = $('#backup-text');
  const btn = $('#btn-export-backup');
  btn.disabled = true;
  text.textContent = '导出中…';
  try {
    const res = await window.museAPI.exportBackup();
    if (res && res.ok) {
      text.textContent = '导出成功，共 ' + res.count + ' 个账号（含登录状态）';
      toast('备份导出成功');
    } else if (res && res.canceled) {
      text.textContent = '';
    } else {
      text.textContent = '导出失败' + (res && res.error ? '：' + res.error : '');
    }
  } catch (_) {
    text.textContent = '导出失败';
  } finally {
    btn.disabled = false;
  }
}

async function importBackup() {
  const text = $('#backup-text');
  const btn = $('#btn-import-backup');
  btn.disabled = true;
  text.textContent = '导入中…';
  try {
    const res = await window.museAPI.importBackup();
    if (res && res.ok) {
      if (Array.isArray(res.accounts)) accounts = res.accounts;
      render();
      text.textContent = res.count > 0
        ? '导入成功，新增 ' + res.count + ' 个账号，登录状态已恢复'
        : '导入完成，没有新账号（已有的账号已恢复登录状态）';
      toast('备份导入成功');
    } else if (res && res.canceled) {
      text.textContent = '';
    } else {
      text.textContent = '导入失败' + (res && res.error ? '：' + res.error : '');
    }
  } catch (_) {
    text.textContent = '导入失败';
  } finally {
    btn.disabled = false;
  }
}

/* ================= 初始化与事件 ================= */

async function init() {
  accounts = await window.museAPI.loadAccounts();
  if (!Array.isArray(accounts)) accounts = [];
  settings = (await window.museAPI.loadSettings()) || settings;
  if (!settings.proxy) settings.proxy = { enabled: false, type: 'http', host: '', port: '', user: '', pass: '' };
  appVersion = await window.museAPI.getVersion();
  $('#sidebar-version').textContent = '版本 ' + appVersion;
  $('#home-version').textContent = '版本 ' + appVersion;
  $('#about-version').textContent = '版本 ' + appVersion;
  if (accounts.length) {
    // 启动直接进默认账号（顶上那个），和 Muse Switcher 一样打开就能用
    selectAccount(accounts[0].id);
  } else {
    showView('home');
  }
}

document.querySelectorAll('#sidebar-nav .nav-item[data-view]').forEach((el) => {
  el.addEventListener('click', () => {
    if (el.dataset.view === 'waitlist') openWaitlist();
    else showView(el.dataset.view);
  });
});
$('#nav-proxy').addEventListener('click', showProxySettings);
$('#btn-add').addEventListener('click', addAccount);
$('#btn-add-2').addEventListener('click', addAccount);
$('#btn-proxy').addEventListener('click', showProxySettings);
$('#btn-waitlist').addEventListener('click', openWaitlist);
$('#btn-check-update').addEventListener('click', checkUpdate);
$('#btn-export-backup').addEventListener('click', exportBackup);
$('#btn-import-backup').addEventListener('click', importBackup);
document.querySelectorAll('[data-link]').forEach((a) => {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    window.museAPI.openExternal(a.dataset.link);
  });
});

$('#tb-back').addEventListener('click', () => {
  const wv = currentWebview();
  if (wv) { try { wv.goBack(); } catch (_) {} }
});
$('#tb-forward').addEventListener('click', () => {
  const wv = currentWebview();
  if (wv) { try { wv.goForward(); } catch (_) {} }
});
$('#tb-refresh').addEventListener('click', () => {
  const wv = currentWebview();
  if (wv) { try { wv.reload(); } catch (_) {} }
});
$('#tb-quota').addEventListener('click', () => {
  if (activeAccountId) refreshQuota(activeAccountId);
});
$('#tb-menu').addEventListener('click', (e) => {
  e.stopPropagation();
  if (activeAccountId) showAccountMenu(activeAccountId, e.clientX - 220, e.clientY + 14);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#context-menu')) $('#context-menu').classList.add('hidden');
});
$('#modal-backdrop').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) hideModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideModal();
    $('#context-menu').classList.add('hidden');
    return;
  }
  // Ctrl+1~9 按侧边栏顺序切换账号
  if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[1-9]$/.test(e.key)) {
    const acc = accounts[Number(e.key) - 1];
    if (acc) {
      e.preventDefault();
      selectAccount(acc.id);
    }
  }
});

init();
