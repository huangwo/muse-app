# Muse 安卓版

多账号 Muse 网页客户端：首页 / 账号 / 关于，深色主题，蓝色 M 图标。
每账号独立 WebView 容器（AndroidX WebKit Multi-Profile，需系统 WebView 支持；
不支持时退化为共享容器）。点账号卡片全屏进入，右下角 M 菜单刷新/返回。
长按账号：设默认（置顶）/排序/改备注/删除。上传图片与拍照走系统选择器。

构建：`gradle assembleDebug`（JDK 17，compileSdk 34），产物
`app/build/outputs/apk/debug/app-debug.apk`。GitHub Actions 工作流见
`.github/workflows/build-android.yml`（假设本目录放在仓库 `android/` 下）。

已知限制：额度暂不可用（未接非官方接口，不编造数字）；无应用级代理；
备份导入导出未做。第三方客户端，登录状态保存在本机 WebView 容器里。

## v1.1.0
- UI 按 iOS 版重排：悬浮胶囊底栏（图标+文字、选中蓝底）、首页居中 Logo+默认账号卡、账号页概览/额度两列+进度条、关于页分组列表
- 网页内悬浮按钮改圆形官方 M 图标（白描边+阴影，同 iOS）
- 额度读取：注入 iOS Quota.swift 脚本（document-start + 页面完成兜底），账号页后台预加载每账号读额度，概览显示周额度最多
- 备份导入/导出：与 iOS 同格式 .musebackup（MUSEBK01+AES-GCM，互通），含账号与 cookie
- 代理设置：HTTP/SOCKS5 应用级全局（ProxyController），含测试连接
- 长按卡片拖拽排序（拖到目标卡松手），⋯ 菜单含设默认/刷新额度/改备注/复制标识/删除
