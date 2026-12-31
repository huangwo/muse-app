# Muse Windows 版

Muse 全屏网页版 Windows 壳 App，和 iOS 版同一个项目（muse-app）。电脑版排版按 Muse Switcher 那样：左侧 280px 边栏是账号列表（头像、状态、额度条，点一下主区域立刻切换到该账号网页，打开过的账号网页常驻保活、切换不重载），边栏底部是首页 / 账号管理 / 代理设置 / 解除等候 / 关于；主区域顶部工具栏（后退 / 前进 / 刷新 / 刷新额度 / 账号菜单），下面是当前账号网页。启动直接进默认账号，Ctrl+1~9 按边栏顺序快速切换。

本 App 为第三方作品，不是 Meta 官方应用。账号登录在 Muse 官网页面内完成。

## 功能

- 多账号隔离：每个账号一个独立的 Electron partition（`persist:account-<id>`），登录状态互不干扰
- 左侧账号列表点击即切换（网页保活、秒切），拖拽边栏账号行或账号管理卡片排序，排在最顶上的是默认账号；首页仪表盘显示全部账号卡片，点击切换
- 打开账号没有加载小窗口；顶部工具栏后退 / 前进 / 刷新 / 刷新额度 / 账号操作菜单
- 额度显示：注入与 iOS 版相同的额度脚本（改编自开源项目 muse-switcher，MIT License），读取本周免费额度和额外额度；账号页会预加载各账号网页刷新额度
- 账号操作：添加 / 修改备注 / 移到最上面（设为默认）/ 刷新额度 / 重新登录 / 复制账号标识 / 删除（删除会清除该账号的本地会话和缓存）
- 代理设置：启用开关、HTTP / SOCKS5、地址、端口、认证账号密码，应用到所有账号
- 解除等候：打开 https://zonghengmuse.xyz
- 检查更新：只对比 GitHub Releases 中 `windows-v*` 的 Windows 版本
- 备份导出 / 导入：关于页可导出、导入 Muse 专属格式 `.musebackup`（包含账号和登录 Cookie），与 iOS 版格式完全互通，可在 iPhone 和 Windows 之间迁移账号；导入时已有账号跳过、新账号按备份顺序追加。备份含登录状态，请勿发给别人

账号数据保存在 `%APPDATA%\Muse\accounts.json`，代理等设置保存在同目录 `settings.json`。

## 开发运行

需要 Node.js（建议 20+）。

```bash
cd windows
npm install
npm start
```

## 打包

```bash
npm run dist
```

产物在 `dist/` 目录：

- `Muse-Setup-<版本>-x64.exe`：NSIS 安装包（可选择安装目录，创建桌面和开始菜单快捷方式）
- `Muse-Portable-<版本>-x64.exe`：免安装便携版

打包配置在 `package.json` 的 `build` 字段：appId `com.huangwo.musewindows`，产品名 Muse，版本 1.0.1。应用图标使用与 iOS 版相同的真实图标：`build/icon.ico`（多尺寸，安装包、免安装版、窗口和快捷方式共用，NSIS 安装/卸载图标同为该文件），`build/icon.png` 为 1024 源图，界面内 Logo 为 `renderer/assets/logo.png`。当前没有配置代码签名。

## 说明

- 液态玻璃是 iOS 26 独有的系统效果，Windows 版使用中性深色桌面主题（侧边栏 #1c1c1e、主区域 #242426、发丝边框），界面图标为线性 SVG，不使用表情符号图标。
- SOCKS5 代理带账号密码认证受 Chromium 限制可能不生效，HTTP 代理认证可正常使用。
- 额度脚本注入后通过轮询 `window.__museQuotaDetail` 读取结果；网页改版时额度可能暂时读不到，不影响账号使用。
