import SwiftUI

struct ContentView: View {
    @State private var tab = 0
    @StateObject private var proxy = ProxyStore()
    @AppStorage("seenIntro") private var seenIntro = false
    @AppStorage("dismissedUpdate") private var dismissedUpdate = ""
    @State private var showIntro = false
    @State private var updateVersion = ""
    @State private var updateNotes = ""
    @State private var showUpdate = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        ZStack(alignment: .bottom) {
            Group {
                if tab == 0 { HomeView(tab: $tab) }
                else if tab == 1 { AccountView(proxy: proxy) }
                else { AboutView() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.bottom, 64)
            GlassTabBar(tab: $tab)
                .padding(.horizontal, 28)
                .padding(.bottom, 10)
        }
        .onAppear {
            proxy.apply()
            if !seenIntro { showIntro = true }
            Task { await checkUpdateOnLaunch() }
        }
        .alert("欢迎使用 Muse", isPresented: $showIntro) {
            Button("知道了") { seenIntro = true }
        } message: {
            Text("软件说明：这是全屏网页版 Muse 壳 App，首页 / 账号 / 关于三页。账号页登录 Muse 官网账号即可使用，左上角可打开解除等候网站，右上角可设置代理（iOS 17+）。\n\n制作者：慌我（抖音 @慌我）\n本 App 为第三方作品，不是 Meta 官方应用。")
        }
        .alert("发现新版本 \(updateVersion)", isPresented: $showUpdate) {
            Button("前往下载") {
                dismissedUpdate = updateVersion
                openURL(URL(string: "https://github.com/huangwo/muse-ios-app/releases/latest")!)
            }
            Button("稍后安装", role: .cancel) { dismissedUpdate = updateVersion }
        } message: {
            Text(updateNotes.isEmpty ? "新版本已发布，下载未签名 IPA 后用自己的证书或 ID 签名覆盖安装。点稍后安装，这个版本就不再弹窗提醒。" : updateNotes + "\n\n点稍后安装，这个版本就不再弹窗提醒。")
        }
    }
}

struct HomeView: View {
    @Binding var tab: Int
    var body: some View {
        NavigationView {
            ScrollView {
                VStack(spacing: 18) {
                    Image(systemName: "fish.fill")
                        .font(.system(size: 64))
                        .foregroundStyle(.blue)
                        .padding(.top, 30)
                    Text("Muse").font(.largeTitle.bold())
                    Text("全屏网页版 Muse，登录一次就能用")
                        .foregroundStyle(.secondary)
                    Button { tab = 1 } label: {
                        Label("打开我的 Muse", systemImage: "arrow.right.circle.fill")
                            .frame(maxWidth: .infinity).padding()
                    }
                    .buttonStyle(.borderedProminent)
                    Link(destination: AppInfo.waitlistURL) {
                        Label("注册卡等候？点这里解除", systemImage: "clock.badge.checkmark")
                            .frame(maxWidth: .infinity).padding()
                    }
                    .buttonStyle(.bordered)
                    Link(destination: AppInfo.douyinURL) {
                        Label("作者抖音 @慌我", systemImage: "music.note")
                            .frame(maxWidth: .infinity).padding()
                    }
                    .buttonStyle(.bordered)
                    Text("版本 \(AppInfo.version)")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .padding()
            }
            .navigationTitle("首页")
        }
    }
}

struct AccountView: View {
    @ObservedObject var proxy: ProxyStore
    @State private var reloadToken = 0
    @State private var showProxy = false
    @State private var showWaitlist = false

    var body: some View {
        NavigationView {
            WebView(url: AppInfo.museURL, reloadToken: $reloadToken)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle("账号")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { showWaitlist = true } label: {
                            Label("解除等候", systemImage: "clock.badge.checkmark")
                                .font(.footnote)
                        }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button { showProxy = true } label: {
                            Image(systemName: proxy.enabled ? "network.badge.shield.half.filled" : "network")
                        }
                        Button { reloadToken += 1 } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                    }
                }
                .sheet(isPresented: $showProxy) {
                    ProxySettingsView(proxy: proxy) { reloadToken += 1 }
                }
                .sheet(isPresented: $showWaitlist) {
                    NavigationView {
                        WebView(url: AppInfo.waitlistURL, reloadToken: .constant(0))
                            .navigationTitle("解除等候")
                            .navigationBarTitleDisplayMode(.inline)
                            .toolbar {
                                ToolbarItem(placement: .topBarTrailing) {
                                    Button("完成") { showWaitlist = false }
                                }
                            }
                    }
                }
        }
    }
}

struct ProxySettingsView: View {
    @ObservedObject var proxy: ProxyStore
    var onApply: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationView {
            Form {
                Toggle("启用代理", isOn: $proxy.enabled)
                Picker("类型", selection: $proxy.type) {
                    Text("HTTP").tag("http")
                    Text("SOCKS5").tag("socks5")
                }
                TextField("服务器地址，如 127.0.0.1", text: $proxy.host)
                    .autocapitalization(.none).autocorrectionDisabled()
                TextField("端口，如 7890", text: $proxy.port)
                    .keyboardType(.numberPad)
                Section {
                    Text("填你代理软件提供的本地地址和端口。保存后网页会重新加载。App 内代理需要 iOS 17 以上，低系统请用代理软件开全局。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("代理设置")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("保存") {
                        proxy.apply()
                        onApply()
                        dismiss()
                    }
                }
            }
        }
    }
}

struct AboutView: View {
    @State private var updateText = ""
    @State private var checking = false
    @State private var latestURL: URL?

    var body: some View {
        NavigationView {
            List {
                Section {
                    HStack {
                        Image(systemName: "fish.fill").foregroundStyle(.blue)
                        VStack(alignment: .leading) {
                            Text("Muse").font(.headline)
                            Text("版本 \(AppInfo.version)").foregroundStyle(.secondary)
                        }
                    }
                }
                Section("升级") {
                    Button {
                        Task { await checkUpdate() }
                    } label: {
                        HStack {
                            Label("检查更新", systemImage: "arrow.triangle.2.circlepath")
                            if checking { Spacer(); ProgressView() }
                        }
                    }
                    if !updateText.isEmpty {
                        Text(updateText).font(.footnote).foregroundStyle(.secondary)
                    }
                    if let latestURL {
                        Link(destination: latestURL) {
                            Label("去下载新版本", systemImage: "arrow.down.circle.fill")
                        }
                    }
                }
                Section("链接") {
                    Link(destination: AppInfo.repoURL) {
                        Label("开源仓库（GitHub）", systemImage: "chevron.left.forwardslash.chevron.right")
                    }
                    Link(destination: AppInfo.douyinURL) {
                        Label("作者抖音 @慌我", systemImage: "music.note")
                    }
                    Link(destination: AppInfo.waitlistURL) {
                        Label("解除等候网站", systemImage: "clock.badge.checkmark")
                    }
                }
                Section {
                    Text("本 App 是第三方网页壳，不是 Meta 官方应用。账号登录在 Muse 官网页面内完成。解除等候网站为第三方站点，填写邮箱和验证码前请自行判断风险。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("关于")
        }
    }

    func checkUpdate() async {
        checking = true
        defer { checking = false }
        do {
            let (data, _) = try await URLSession.shared.data(from: AppInfo.latestReleaseAPI)
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            let tag = (json?["tag_name"] as? String ?? "").replacingOccurrences(of: "v", with: "")
            if let html = json?["html_url"] as? String { latestURL = URL(string: html) }
            if tag.isEmpty {
                updateText = "还没发布过新版本"
            } else if tag.compare(AppInfo.version, options: .numeric) == .orderedDescending {
                updateText = "有新版本 \(tag)，点下面下载，签名后覆盖安装"
            } else {
                updateText = "已经是最新版本 \(AppInfo.version)"
                latestURL = nil
            }
        } catch {
            updateText = "检查失败，网络可能访问不了 GitHub"
        }
    }
}


/// 底部切换栏：iOS 26+ 液态玻璃可左右滑动，低系统普通毛玻璃
struct GlassTabBar: View {
    @Binding var tab: Int
    @State private var dragX: CGFloat = 0
    let items = [("首页", "house.fill"), ("账号", "person.crop.circle.fill"), ("关于", "info.circle.fill")]

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width / 3
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Color.blue.opacity(0.22))
                    .frame(width: w - 8, height: 46)
                    .offset(x: CGFloat(tab) * w + 4 + dragX)
                    .animation(.spring(response: 0.35, dampingFraction: 0.8), value: tab)
                HStack(spacing: 0) {
                    ForEach(0..<3, id: \.self) { i in
                        Button { tab = i } label: {
                            VStack(spacing: 2) {
                                Image(systemName: items[i].1)
                                Text(items[i].0).font(.caption2)
                            }
                            .frame(width: w, height: 54)
                            .foregroundColor(tab == i ? .blue : .secondary)
                        }
                    }
                }
            }
            .gesture(
                DragGesture(minimumDistance: 8)
                    .onChanged { v in
                        dragX = max(-w, min(w, v.translation.width))
                    }
                    .onEnded { v in
                        let step = Int((v.translation.width / w).rounded())
                        tab = max(0, min(2, tab + step))
                        dragX = 0
                    }
            )
        }
        .frame(height: 54)
        .modifier(GlassBackground())
    }
}

struct GlassBackground: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular.interactive(), in: Capsule())
        } else {
            content.background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().stroke(Color.secondary.opacity(0.25)))
                .shadow(radius: 8, y: 2)
        }
    }
}


extension ContentView {
    func checkUpdateOnLaunch() async {
        guard let (data, _) = try? await URLSession.shared.data(from: AppInfo.latestReleaseAPI),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let tag = json["tag_name"] as? String else { return }
        let v = tag.replacingOccurrences(of: "v", with: "")
        if v.compare(AppInfo.version, options: .numeric) == .orderedDescending,
           v != dismissedUpdate {
            updateVersion = v
            updateNotes = (json["body"] as? String) ?? ""
            if !showIntro { showUpdate = true }
        }
    }
}
