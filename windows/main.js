const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const crypto = require('crypto');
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

/* ================= 备份导出 / 导入（与 iOS 版 .musebackup 互通） =================
   格式与 iOS Sources/Backup.swift 完全一致：
   文件 = ASCII "MUSEBK01" + AES-256-GCM combined（12 字节 nonce + 密文 + 16 字节 tag）
   密钥 = SHA256("Muse-fish-huangwo-backup-v1-2026")
   明文 JSON 中所有日期都是 Swift 参考日期秒数（自 2001-01-01 起），nil 可选字段直接省略。 */

const BACKUP_HEADER = Buffer.from('MUSEBK01', 'ascii');
const BACKUP_KEY = crypto
  .createHash('sha256')
  .update('Muse-fish-huangwo-backup-v1-2026', 'utf8')
  .digest();
const REF_DATE_OFFSET = 978307200; // 2001-01-01T00:00:00Z 的 Unix 秒数

// Windows 本地存的是 ISO 字符串，转成 Swift 参考日期秒数；无效/为空返回 undefined（导出时省略）
function toRefSec(value) {
  if (value == null) return undefined;
  const ms = typeof value === 'number' ? value * 1000 : Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  return ms / 1000 - REF_DATE_OFFSET;
}

// Swift 参考日期秒数转回 Windows 本地用的 ISO 字符串
function fromRefSec(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return new Date((value + REF_DATE_OFFSET) * 1000).toISOString();
}

function encryptBackup(plaintext) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', BACKUP_KEY, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag(); // 16 字节
  return Buffer.concat([BACKUP_HEADER, nonce, ciphertext, tag]);
}

function decryptBackup(data) {
  if (data.length < BACKUP_HEADER.length + 12 + 16 ||
      !data.subarray(0, BACKUP_HEADER.length).equals(BACKUP_HEADER)) {
    throw new Error('不是有效的 Muse 备份文件');
  }
  const nonce = data.subarray(8, 20);
  const tag = data.subarray(data.length - 16);
  const ciphertext = data.subarray(20, data.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', BACKUP_KEY, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// 本地账号 → 备份格式（省略 nil 可选字段，与 Swift JSONEncoder 一致）
function accountToBackup(acc) {
  const out = {
    id: String(acc.id),
    name: acc.name || 'Muse 账号',
    created: toRefSec(acc.created) ?? (Date.now() / 1000 - REF_DATE_OFFSET),
    status: acc.status || '登录正常',
  };
  const lastUsed = toRefSec(acc.lastUsed);
  if (lastUsed !== undefined) out.lastUsed = lastUsed;
  if (acc.planValue != null) out.planValue = acc.planValue;
  if (acc.planUsed != null) out.planUsed = acc.planUsed;
  if (acc.extraValue != null) out.extraValue = acc.extraValue;
  const quotaAt = toRefSec(acc.quotaAt);
  if (quotaAt !== undefined) out.quotaAt = quotaAt;
  return out;
}

// 备份格式 → 本地账号
function accountFromBackup(acc) {
  return {
    id: String(acc.id),
    name: acc.name || 'Muse 账号',
    created: fromRefSec(acc.created) || new Date().toISOString(),
    lastUsed: fromRefSec(acc.lastUsed),
    status: acc.status || '登录正常',
    planValue: acc.planValue != null ? acc.planValue : null,
    planUsed: typeof acc.planUsed === 'number' ? acc.planUsed : null,
    extraValue: acc.extraValue != null ? acc.extraValue : null,
    quotaAt: fromRefSec(acc.quotaAt),
  };
}

ipcMain.handle('backup:export', async (event) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '导出备份',
      defaultPath: 'Muse备份.musebackup',
      filters: [{ name: 'Muse 备份', extensions: ['musebackup'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };

    const accounts = readJSON(ACCOUNTS_FILE(), []);
    const cookies = {};
    for (const acc of accounts) {
      const ses = session.fromPartition(partitionFor(acc.id));
      const list = await ses.cookies.get({}).catch(() => []);
      cookies[acc.id] = list.map((c) => {
        const out = {
          name: c.name,
          value: c.value,
          domain: c.domain || '',
          path: c.path || '/',
          secure: !!c.secure,
          httpOnly: !!c.httpOnly,
        };
        if (typeof c.expirationDate === 'number') {
          out.expires = c.expirationDate - REF_DATE_OFFSET;
        }
        return out;
      });
    }

    const payload = {
      magic: 'MUSEAPP-BACKUP',
      version: 1,
      exportedAt: Date.now() / 1000 - REF_DATE_OFFSET,
      accounts: accounts.map(accountToBackup),
      cookies,
    };
    fs.writeFileSync(filePath, encryptBackup(Buffer.from(JSON.stringify(payload), 'utf8')));
    return { ok: true, count: accounts.length };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});

ipcMain.handle('backup:import', async (event) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '导入备份',
      properties: ['openFile'],
      filters: [
        { name: 'Muse 备份', extensions: ['musebackup'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };

    const payload = JSON.parse(decryptBackup(fs.readFileSync(filePaths[0])).toString('utf8'));
    if (!payload || payload.magic !== 'MUSEAPP-BACKUP' || !Array.isArray(payload.accounts)) {
      return { ok: false, error: '备份文件格式不正确' };
    }

    // 合并账号：已有 id 跳过（不覆盖现有顺序和备注），新账号按备份顺序追加到末尾
    const existing = readJSON(ACCOUNTS_FILE(), []);
    const existingIds = new Set(existing.map((a) => String(a.id)));
    let added = 0;
    for (const acc of payload.accounts) {
      if (!acc || acc.id == null || existingIds.has(String(acc.id))) continue;
      existing.push(accountFromBackup(acc));
      existingIds.add(String(acc.id));
      added++;
    }
    writeJSON(ACCOUNTS_FILE(), existing);

    // 写入登录 Cookie（已有账号也恢复登录状态）；单个失败不影响其余
    let cookieOk = 0;
    const cookiesByAccount = payload.cookies || {};
    for (const acc of payload.accounts) {
      if (!acc || acc.id == null) continue;
      const list = cookiesByAccount[acc.id] || cookiesByAccount[String(acc.id)] || [];
      if (!Array.isArray(list) || !list.length) continue;
      const ses = session.fromPartition(partitionFor(acc.id));
      for (const c of list) {
        try {
          const domain = String(c.domain || '');
          const cookiePath = c.path || '/';
          const details = {
            url: (c.secure ? 'https://' : 'http://') + domain.replace(/^\./, '') + cookiePath,
            name: c.name,
            value: c.value,
            domain,
            path: cookiePath,
            secure: !!c.secure,
            httpOnly: !!c.httpOnly,
          };
          if (typeof c.expires === 'number') {
            details.expirationDate = c.expires + REF_DATE_OFFSET;
          }
          await ses.cookies.set(details);
          cookieOk++;
        } catch (_) {
          // 过期或域名不合法的 Cookie 跳过
        }
      }
    }

    return { ok: true, accounts: existing, count: added, cookies: cookieOk };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});
