'use strict';

const MUSE_URL = 'https://muse.ai';
const WAITLIST_URL = 'https://zonghengmuse.xyz';
const RELEASES_API = 'https://api.github.com/repos/huangwo/muse-app/releases/latest';
const RELEASES_PAGE = 'https://github.com/huangwo/muse-app/releases/latest';

let accounts = []; // 数组顺序即显示顺序，第一个是默认账号
let settings = { proxy: { enabled: false, type: 'http', host: '', port: '', user: '', pass: '' } };
let appVersion = '1.0.0';
let quotaState = '额度暂不可用';
let currentPage = 'home';
let openAccountId = null; // 全屏打开的账号；null 且 overlay 打开时为解除等候页
const preloadViews = new Map(); // accountId -> hidden webview
const quotaTimers = new Map(); // accountId -> interval id
let preloadQueueTimer = null;

const $ = (sel) => document.querySelector(sel);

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

function accountCardHTML(acc, index, detailed) {
  const isDefault = index === 0;
  let quota = '';
  if (detailed) {
    quota = `
      <div class="quota-row">
        <div><div class="quota-label">本周免费额度</div>
          <div class="quota-value">${esc(acc.planValue || quotaState)}</div></div>
        <div><div class="quota-label">额外额度</div>
          <div class="quota-value">${esc(acc.extraValue || quotaState)}</div></div>
      </div>
      <div class="progress"><div style="width:${Math.max(0, Math.min(100, acc.planUsed || 0))}%"></div></div>`;
  }
  const actions = detailed
    ? `<button class="icon-btn red" data-action="delete" title="删除账号">🗑</button>
       <button class="icon-btn" data-action="menu" title="更多操作">⋯</button>`
    : '<span class="chevron">›</span>';
  return `
    <div class="card account-card" data-id="${acc.id}" ${detailed ? 'draggable="true" title="拖拽排序，排在最顶上的是默认账号"' : ''}>
      <div class="account-row">
        <div class="logo">M</div>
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

function renderHome() {
  const box = $('#home-accounts');
  if (!accounts.length) {
    box.innerHTML = `
      <div class="card empty">
        <div class="logo">M</div>
        <h2>尚未登录</h2>
        <p class="muted">添加账号后会显示在这里，点击任意账号直接进入。</p>
        <div class="row-gap" style="justify-content:center">
          <button class="btn primary" id="home-go-login">前往登录</button>
        </div>
      </div>`;
    $('#home-go-login').addEventListener('click', () => switchPage('accounts'));
    return;
  }
  box.innerHTML =
    `<div class="section-title"><span class="t">全部账号</span>
       <span class="muted">共 ${accounts.length} 个</span></div>` +
    accounts.map((acc, i) => accountCardHTML(acc, i, false)).join('');
  box.querySelectorAll('.account-card').forEach((card) => {
    card.addEventListener('click', () => openAccount(card.dataset.id));
  });
}

function renderAccounts() {
  const overview = $('#account-overview');
  const list = $('#account-list');
  if (!accounts.length) {
    overview.innerHTML = '';
    list.innerHTML = `
      <div class="card empty">
        <div class="logo">M</div>
        <h2>还没有账号</h2>
        <p class="muted">点击右上角的“＋ 添加账号”。添加后可以查看本周免费额度和额外额度。</p>
      </div>`;
    return;
  }
  const normal = accounts.filter((a) => (a.status || '登录正常') === '登录正常').length;
  const withQuota = accounts.filter((a) => typeof a.planUsed === 'number');
  const best = withQuota.length
    ? withQuota.reduce((m, a) => (a.planUsed < m.planUsed ? a : m))
    : null;
  overview.innerHTML = `
    <div class="card">
      <div class="card-title">账号概览</div>
      <div class="overview-row">
        <span>👥 共 ${accounts.length} 个账号</span>
        <span class="${normal === accounts.length ? 'ok' : 'warn'}">${
          normal === accounts.length ? '全部正常' : normal + ' 个正常 · ' + (accounts.length - normal) + ' 个异常'
        }</span>
      </div>
      <div class="overview-row">
        <span>📊 周额度最多</span>
        <span class="muted">${best ? esc(best.name) + ' · 剩余 ' + (100 - best.planUsed) + '%' : '周额度读取中…'}</span>
      </div>
      <p class="muted" style="margin-top:8px">拖拽账号卡片可以排序，排在最顶上的是默认账号。</p>
    </div>`;

  list.innerHTML = accounts.map((acc, i) => accountCardHTML(acc, i, true)).join('');
  list.querySelectorAll('.account-card').forEach((card) => {
    const id = card.dataset.id;
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-action]')) return;
      openAccount(id);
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

function render() {
  renderHome();
  renderAccounts();
}

/* ================= 拖拽排序 ================= */

let dragId = null;

function bindDrag(card) {
  card.addEventListener('dragstart', (e) => {
    dragId = card.dataset.id;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch (_) {}
  });
  card.addEventListener('dragend', () => {
    dragId = null;
    document.querySelectorAll('.account-card').forEach((c) =>
      c.classList.remove('dragging', 'drop-before', 'drop-after'));
  });
  card.addEventListener('dragover', (e) => {
    if (!dragId || dragId === card.dataset.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = card.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    card.classList.toggle('drop-after', after);
    card.classList.toggle('drop-before', !after);
  });
  card.addEventListener('dragleave', () => {
    card.classList.remove('drop-before', 'drop-after');
  });
  card.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (!dragId || dragId === card.dataset.id) return;
    const rect = card.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    const from = accounts.findIndex((a) => a.id === dragId);
    const [moved] = accounts.splice(from, 1);
    let to = accounts.findIndex((a) => a.id === card.dataset.id);
    if (after) to += 1;
    accounts.splice(to, 0, moved);
    dragId = null;
    await saveAccounts();
    render();
    toast('已排序，顶上的「' + accounts[0].name + '」是默认账号');
  });
}

/* ================= 全屏打开账号 ================= */

function makeWebview(url, partition) {
  const wv = document.createElement('webview');
  wv.setAttribute('src', url);
  if (partition) wv.setAttribute('partition', partition);
  wv.setAttribute('allowpopups', '');
  return wv;
}

async function openAccount(id) {
  const acc = accountById(id);
  if (!acc) return;
  acc.lastUsed = new Date().toISOString();
  await saveAccounts();
  render();
  openAccountId = id;
  const holder = $('#overlay-webviews');
  holder.innerHTML = '';
  const wv = makeWebview(MUSE_URL, 'persist:account-' + id);
  holder.appendChild(wv);
  $('#overlay').classList.remove('hidden');
  $('#fab-menu').classList.add('hidden');
  attachQuota(wv, id);
}

function openWaitlist() {
  openAccountId = null;
  const holder = $('#overlay-webviews');
  holder.innerHTML = '';
  holder.appendChild(makeWebview(WAITLIST_URL, 'persist:waitlist'));
  $('#overlay').classList.remove('hidden');
  $('#fab-menu').classList.add('hidden');
}

function closeOverlay() {
  $('#overlay').classList.add('hidden');
  $('#overlay-webviews').innerHTML = '';
  openAccountId = null;
  render();
  schedulePreload();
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
        if (currentPage !== 'about') render();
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

// 账号页预加载每个账号网页读额度（和 iOS 版一样），逐个错开创建避免卡顿
function schedulePreload() {
  if (currentPage !== 'accounts') return;
  clearTimeout(preloadQueueTimer);
  const queue = accounts.filter((a) => !preloadViews.has(a.id)).map((a) => a.id);
  let i = 0;
  const next = () => {
    if (currentPage !== 'accounts' || i >= queue.length) return;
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
  const wv = ensurePreloadView(accountId);
  try {
    wv.reload();
  } catch (_) {}
  // dom-ready 后 attachQuota 会重新注入；这里再补一次轮询
  setTimeout(() => pollQuota(wv, accountId, null), 2500);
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
    openAccount(acc.id);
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
    const wv = preloadViews.get(id);
    if (wv) { wv.remove(); preloadViews.delete(id); }
    accounts = accounts.filter((a) => a.id !== id);
    await saveAccounts();
    await window.museAPI.clearAccountData(id);
    render();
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
    <button data-cmd="top">⭐ 移到最上面（设为默认）</button>
    <button data-cmd="quota">↻ 刷新额度</button>
    <button data-cmd="relogin">👤 重新登录</button>
    <button data-cmd="rename">✏️ 修改备注</button>
    <button data-cmd="copy">📋 复制账号标识</button>
    <button data-cmd="delete" class="danger">🗑 删除账号</button>`;
  menu.classList.remove('hidden');
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.min(x, window.innerWidth - rect.width - 12) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - rect.height - 12) + 'px';
  menu.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      menu.classList.add('hidden');
      const cmd = btn.dataset.cmd;
      if (cmd === 'top') moveToTop(id);
      else if (cmd === 'quota') refreshQuota(id);
      else if (cmd === 'relogin') openAccount(id);
      else if (cmd === 'rename') renameAccount(id);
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
    const json = await res.json();
    const tag = String(json.tag_name || '').replace(/^v/, '');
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

/* ================= 页面切换与初始化 ================= */

function switchPage(page) {
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach((el) =>
    el.classList.toggle('active', el.dataset.page === page));
  document.querySelectorAll('.page').forEach((el) =>
    el.classList.toggle('active', el.id === 'page-' + page));
  render();
  if (page === 'accounts') schedulePreload();
}

async function init() {
  accounts = await window.museAPI.loadAccounts();
  if (!Array.isArray(accounts)) accounts = [];
  settings = (await window.museAPI.loadSettings()) || settings;
  if (!settings.proxy) settings.proxy = { enabled: false, type: 'http', host: '', port: '', user: '', pass: '' };
  appVersion = await window.museAPI.getVersion();
  $('#sidebar-version').textContent = '版本 ' + appVersion;
  $('#home-version').textContent = '版本 ' + appVersion;
  $('#about-version').textContent = '版本 ' + appVersion;
  render();
}

document.querySelectorAll('.nav-item').forEach((el) => {
  el.addEventListener('click', () => switchPage(el.dataset.page));
});
$('#btn-add').addEventListener('click', addAccount);
$('#btn-proxy').addEventListener('click', showProxySettings);
$('#btn-waitlist').addEventListener('click', openWaitlist);
$('#btn-check-update').addEventListener('click', checkUpdate);
document.querySelectorAll('[data-link]').forEach((a) => {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    window.museAPI.openExternal(a.dataset.link);
  });
});

$('#fab').addEventListener('click', (e) => {
  e.stopPropagation();
  $('#fab-menu').classList.toggle('hidden');
});
$('#fab-refresh').addEventListener('click', () => {
  $('#fab-menu').classList.add('hidden');
  const wv = $('#overlay-webviews webview');
  if (wv) { try { wv.reload(); } catch (_) {} }
});
$('#fab-back').addEventListener('click', closeOverlay);

document.addEventListener('click', (e) => {
  if (!e.target.closest('#context-menu')) $('#context-menu').classList.add('hidden');
  if (!e.target.closest('#fab-menu') && !e.target.closest('#fab')) {
    $('#fab-menu').classList.add('hidden');
  }
});
$('#modal-backdrop').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) hideModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideModal();
    $('#context-menu').classList.add('hidden');
    $('#fab-menu').classList.add('hidden');
  }
});

init();
