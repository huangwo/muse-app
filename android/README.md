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
