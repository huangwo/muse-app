const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const ACCOUNTS_FILE = () => path.join(app.getPath('userData'), 'accounts.json');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function partitionFor(id) {
  return 'persist:account-' + id;
}

// 代理：应用到默认 session 和每个账号的 partition session。
// 注意：Chromium 对 SOCKS5 带账号密码认证的支持有限，HTTP 代理认证可正常使用。
async function applyProxy(settings, accountIds) {
  const sessions = [session.defaultSession];
  for (const id of accountIds || []) {
    sessions.push(session.fromPartition(partitionFor(id)));
  }
  let config;
  if (settings && settings.enabled && settings.host && settings.port) {
    const scheme = settings.type === 'socks5' ? 'socks5' : 'http';
    const auth = settings.user
      ? encodeURIComponent(settings.user) +
        (settings.pass ? ':' + encodeURIComponent(settings.pass) : '') +
        '@'
      : '';
    config = {
      proxyRules: `${scheme}://${auth}${settings.host}:${settings.port}`,
      proxyBypassRules: '<local>',
    };
  } else {
    config = { mode: 'direct' };
  }
  await Promise.all(sessions.map((s) => s.setProxy(config).catch(() => {})));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#242426',
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    title: 'Muse',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return win;
}

app.whenReady().then(async () => {
  const settings = readJSON(SETTINGS_FILE(), {});
  const accounts = readJSON(ACCOUNTS_FILE(), []);
  await applyProxy(settings.proxy || {}, accounts.map((a) => a.id));
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// webview 里的新窗口请求（外链等）交给系统浏览器，避免在壳里迷路
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
  }
});

ipcMain.handle('accounts:load', () => readJSON(ACCOUNTS_FILE(), []));

ipcMain.handle('accounts:save', (_event, list) => {
  writeJSON(ACCOUNTS_FILE(), Array.isArray(list) ? list : []);
  return true;
});

ipcMain.handle('settings:load', () => readJSON(SETTINGS_FILE(), {}));

ipcMain.handle('settings:save', async (_event, settings, accountIds) => {
  writeJSON(SETTINGS_FILE(), settings || {});
  await applyProxy((settings && settings.proxy) || {}, accountIds || []);
  return true;
});

ipcMain.handle('proxy:apply', async (_event, proxy, accountIds) => {
  await applyProxy(proxy || {}, accountIds || []);
  return true;
});

// 删除账号时清除该账号 partition 的全部本地数据（登录状态、缓存等）
ipcMain.handle('account:clear-data', async (_event, id) => {
  const ses = session.fromPartition(partitionFor(id));
  await ses.clearStorageData();
  await ses.clearCache();
  return true;
});

ipcMain.handle('shell:open-external', (_event, url) => {
  if (/^https?:\/\//i.test(String(url || ''))) return shell.openExternal(url);
  return false;
});

ipcMain.handle('app:version', () => app.getVersion());
