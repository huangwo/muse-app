import WebKit
import Network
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
        TabView(selection: $tab) {
            HomeView(tab: $tab)
                .tabItem { Label("首页", systemImage: "house.fill") }
                .tag(0)
            AccountView(proxy: proxy)
                .tabItem { Label("账号", systemImage: "person.crop.circle.fill") }
                .tag(1)
            AboutView()
                .tabItem { Label("关于", systemImage: "info.circle.fill") }
                .tag(2)
        }
        .tint(.blue)
        .preferredColorScheme(.dark)
        .background(Color.black.ignoresSafeArea())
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
    @AppStorage("accountsJSON") private var accountsJSON = "[]"
    @State private var openCurrent: MuseAccount?
    @AppStorage("defaultAccountId") private var defaultAccountId = ""
    var accounts: [MuseAccount] {
        (try? JSONDecoder().decode([MuseAccount].self, from: Data(accountsJSON.utf8))) ?? []
    }
    var current: MuseAccount? { accounts.first { $0.id.uuidString == defaultAccountId } ?? accounts.max(by: { ($0.lastUsed ?? $0.created) < ($1.lastUsed ?? $1.created) }) }
    var body: some View {
        NavigationView {
            ScrollView {
                VStack(spacing: 18) {
                    Image("Logo")
                        .resizable().frame(width: 88, height: 88)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                        .padding(.top, 30)
                    Text("Muse").font(.largeTitle.bold())
                    Text("全屏网页版 Muse，登录一次就能用")
                        .foregroundStyle(.secondary)
                    // 当前账号状态卡片
                    HStack(spacing: 12) {
                        Image("Logo").resizable().frame(width: 44, height: 44)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                        VStack(alignment: .leading, spacing: 3) {
                            Text("默认账号").font(.footnote).foregroundColor(.secondary)
                            Text(current?.name ?? "尚未登录").font(.headline)
                            if let c = current {
                                Text("\(c.status) · \(relative(c.lastUsed))").font(.footnote).foregroundColor(.secondary)
                            }
                        }
                        Spacer()
                        Button(current == nil ? "前往登录" : "切换账号") { tab = 1 }
                            .font(.footnote)
                    }
                    .padding().glassCard()
                    .onTapGesture { if let c = current { openCurrent = c } else { tab = 1 } }
                    Text("版本 \(AppInfo.version)")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .padding()
            }
            .navigationTitle("首页")
            .fullScreenCover(item: $openCurrent) { acc in
                FullscreenAccountView(account: acc, proxy: ProxyStore())
            }
        }
    }
}

struct MuseAccount: Identifiable, Codable {
    var id = UUID()
    var name: String
    var created = Date()
    var lastUsed: Date? = nil
    var status: String = "登录正常"
    var planValue: String? = nil
    var planUsed: Int? = nil
    var extraValue: String? = nil
    var quotaAt: Date? = nil
}

struct AccountView: View {
    @ObservedObject var proxy: ProxyStore
    @AppStorage("accountsJSON") private var accountsJSON = "[]"
    @State private var openAccount: MuseAccount?
    @State private var showCreate = false
    @State private var newName = ""
    @State private var showProxy = false
    @State private var showWaitlist = false
    @State private var deleteTarget: MuseAccount?
    @State private var renameTarget: MuseAccount?
    @State private var renameText = ""
    @State private var showAddChoice = false
    @State private var quotaState = "额度暂不可用"
    @State private var preloadToken = 0

    var accounts: [MuseAccount] {
        (try? JSONDecoder().decode([MuseAccount].self, from: Data(accountsJSON.utf8))) ?? []
    }
    func save(_ list: [MuseAccount]) {
        if let d = try? JSONEncoder().encode(list) { accountsJSON = String(decoding: d, as: UTF8.self) }
    }
    func touch(_ acc: MuseAccount) {
        var list = accounts
        if let i = list.firstIndex(where: { $0.id == acc.id }) {
            list[i].lastUsed = Date(); save(list)
        }
    }

    var body: some View {
        NavigationView {
            List {
                if !accounts.isEmpty {
                    Section("账号概览") {
                        let normal = accounts.filter { $0.status == "登录正常" }.count
                        HStack {
                            Label("共 \(accounts.count) 个账号", systemImage: "person.2.fill")
                            Spacer()
                            Text(normal == accounts.count ? "全部正常" : "\(normal) 个正常 · \(accounts.count - normal) 个异常")
                                .foregroundColor(normal == accounts.count ? .green : .orange)
                        }
                        if let best = accounts.filter({ $0.planUsed != nil }).min(by: { ($0.planUsed ?? 100) < ($1.planUsed ?? 100) }) {
                            HStack {
                                Label("周额度最多", systemImage: "chart.bar.fill")
                                Spacer()
                                Text("\(best.name) · 剩余 \(100 - (best.planUsed ?? 0))%")
                                    .foregroundColor(.secondary)
                            }
                        } else {
                            Text("周额度读取中…").foregroundColor(.secondary)
                        }
                    }
                }
                if accounts.isEmpty {
                    VStack(spacing: 10) {
                        Image("Logo").resizable().frame(width: 64, height: 64)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                        Text("还没有账号").font(.headline)
                        Text("点击右上角的“＋”添加账号。添加后可以查看本周免费额度和额外额度。")
                            .font(.footnote).foregroundColor(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 24)
                }
                ForEach(accounts) { acc in
                    VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 12) {
                                Image("Logo").resizable().frame(width: 48, height: 48)
                                    .clipShape(RoundedRectangle(cornerRadius: 11))
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(acc.name).font(.headline).foregroundColor(.primary)
                                    Text("\(acc.status) · \(relative(acc.lastUsed))")
                                        .font(.footnote).foregroundColor(.secondary)
                                }
                                Spacer()
                                if acc.id == accounts.max(by: { ($0.lastUsed ?? $0.created) < ($1.lastUsed ?? $1.created) })?.id {
                                    Text("默认").font(.caption2).foregroundColor(.blue)
                                        .padding(.horizontal, 8).padding(.vertical, 3)
                                        .background(Color.blue.opacity(0.18)).clipShape(Capsule())
                                }
                                Button { deleteTarget = acc } label: {
                                    Image(systemName: "trash").foregroundColor(.red)
                                }
                                .buttonStyle(.borderless)
                                Image(systemName: "chevron.right").foregroundColor(.secondary)
                            }
                            HStack {
                                VStack(alignment: .leading) {
                                    Text("本周免费额度").font(.caption).foregroundColor(.secondary)
                                    Text(acc.planValue ?? quotaState).font(.footnote)
                                }
                                Spacer()
                                VStack(alignment: .leading) {
                                    Text("额外额度").font(.caption).foregroundColor(.secondary)
                                    Text(acc.extraValue ?? quotaState).font(.footnote)
                                }
                                Spacer()
                            }
                            ProgressView(value: Double(acc.planUsed ?? 0), total: 100).tint(.blue)
                    }
                    .padding(12)
                    .glassCard()
                    .contentShape(Rectangle())
                    .onTapGesture { touch(acc); openAccount = acc }
                    .contextMenu {
                        Button { UserDefaults.standard.set(acc.id.uuidString, forKey: "defaultAccountId") } label: { Label("设置为默认账号", systemImage: "star.fill") }
                        Button { quotaState = "加载中"; preloadToken += 1; DispatchQueue.main.asyncAfter(deadline: .now() + 8) { quotaState = "额度暂不可用" } } label: { Label("刷新额度", systemImage: "arrow.clockwise") }
                        Button { openAccount = acc } label: { Label("重新登录", systemImage: "person.crop.circle.badge.checkmark") }
                        Button { renameText = acc.name; renameTarget = acc } label: { Label("修改备注", systemImage: "pencil") }
                        Button { UIPasteboard.general.string = acc.id.uuidString } label: { Label("复制账号标识", systemImage: "doc.on.doc") }
                        Button(role: .destructive) { deleteTarget = acc } label: { Label("删除账号", systemImage: "trash") }
                    }
                }
                .onDelete { idx in
                    if let i = idx.first { deleteTarget = accounts[i] }
                }
            }
            .background(
                // 预加载每个账号网页（不点进去也读额度）
                ZStack {
                    ForEach(accounts) { acc in
                        WebView(url: AppInfo.museURL, reloadToken: $preloadToken,
                                dataStore: accountDataStore(id: acc.id),
                                onQuota: { d in saveQuota(acc.id, d) })
                            .frame(width: 2, height: 2).opacity(0.01)
                    }
                }
            )
            .onAppear { preloadToken += 1 }
            .navigationTitle("账号")
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button { showWaitlist = true } label: {
                        Label("解除等候", systemImage: "clock.badge.checkmark").font(.footnote)
                    }
                }
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    Button { showProxy = true } label: {
                        Image(systemName: proxy.enabled ? "network.badge.shield.half.filled" : "network")
                    }
                    Button { showAddChoice = true } label: {
                        Image(systemName: "plus.circle.fill").font(.title3)
                    }
                }
            }
            .alert("创建账号", isPresented: $showCreate) {
                TextField("账号名字", text: $newName)
                Button("取消", role: .cancel) {}
                Button("创建并登录") {
                    let acc = MuseAccount(name: newName.isEmpty ? "账号" : newName)
                    save(accounts + [acc])
                    openAccount = acc
                }
            } message: {
                Text("会打开 Muse 官方网页登录，这个账号单独一个容器，和其他账号互不干扰。")
            }
            .confirmationDialog("添加账号", isPresented: $showAddChoice) {
                Button("创建独立网页会话") {
                    newName = "账号 \(accounts.count + 1)"; showCreate = true
                }
                Button("取消", role: .cancel) {}
            }
            .alert("删除账号", isPresented: Binding(get: { deleteTarget != nil }, set: { if !$0 { deleteTarget = nil } })) {
                Button("取消", role: .cancel) { deleteTarget = nil }
                Button("确认删除", role: .destructive) {
                    if let t = deleteTarget {
                        if #available(iOS 17.0, *) { WKWebsiteDataStore.remove(forIdentifier: t.id) { _ in } }
                        save(accounts.filter { $0.id != t.id })
                    }
                    deleteTarget = nil
                }
            } message: {
                Text("删除后，本应用保存的账号资料、本地会话和对应缓存会被清除。该操作不会自动退出 Muse 网站服务器上的登录状态。")
            }
            .alert("修改备注", isPresented: Binding(get: { renameTarget != nil }, set: { if !$0 { renameTarget = nil } })) {
                TextField("账号名字", text: $renameText)
                Button("取消", role: .cancel) { renameTarget = nil }
                Button("保存") {
                    var list = accounts
                    if let t = renameTarget, let i = list.firstIndex(where: { $0.id == t.id }) {
                        list[i].name = renameText; save(list)
                    }
                    renameTarget = nil
                }
            }
            .sheet(isPresented: $showProxy) {
                ProxySettingsView(proxy: proxy) {}
            }
            .sheet(isPresented: $showWaitlist) {
                NavigationView {
                    WebView(url: AppInfo.waitlistURL, reloadToken: .constant(0))
                        .navigationTitle("解除等候")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .navigationBarTrailing) {
                                Button("完成") { showWaitlist = false }
                            }
                        }
                }
            }
            .fullScreenCover(item: $openAccount) { acc in
                FullscreenAccountView(account: acc, proxy: proxy)
            }
        }
    }
}

/// 真全屏：没有底部栏没有标题栏，只留一个小悬浮按钮返回
struct FullscreenAccountView: View {
    let account: MuseAccount
    @ObservedObject var proxy: ProxyStore
    @Environment(\.dismiss) private var dismiss
    @State private var reloadToken = 0
    @State private var loading = true
    @State private var slow = false

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            WebView(url: AppInfo.museURL, reloadToken: $reloadToken,
                    dataStore: accountDataStore(id: account.id),
                    onQuota: { d in saveQuota(account.id, d) })
                .ignoresSafeArea()
            if loading {
                VStack(spacing: 12) {
                    ProgressView().scaleEffect(1.4)
                    Text(slow ? "加载有点慢，检查网络或代理" : "正在加载 Muse…")
                        .font(.footnote).foregroundColor(.secondary)
                    if slow {
                        Button("重新加载") { reloadToken += 1; slow = false; scheduleSlow() }
                            .buttonStyle(.borderedProminent)
                    }
                }
                .padding(24).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).padding(.top, 60).allowsHitTesting(slow)
            }
            Menu {
                Button { reloadToken += 1 } label: { Label("刷新", systemImage: "arrow.clockwise") }
                Button(role: .destructive) { dismiss() } label: { Label("返回账号列表", systemImage: "person.2.fill") }
            } label: {
                Image("Logo").resizable().frame(width: 40, height: 40)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(Color.white.opacity(0.7), lineWidth: 1.5))
                    .shadow(radius: 6, y: 2)
            }
            .padding(.trailing, 14).padding(.bottom, 26)
        }
        .statusBarHidden(true)
        .onReceive(Timer.publish(every: 1, on: .main, in: .common).autoconnect()) { _ in
            // 网页开始渲染后由额度脚本/页面变化无法感知，12 秒后自动收起遮罩
        }
        .onAppear { proxy.apply(to: accountDataStore(id: account.id)); scheduleSlow() }
    }
}

extension FullscreenAccountView {
    func scheduleSlow() {
        loading = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { if loading { slow = true } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { loading = false }
    }
}

struct ProxySettingsView: View {
    @ObservedObject var proxy: ProxyStore
    var onApply: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var testText = ""

    func testProxy() {
        guard let port = UInt16(proxy.port), !proxy.host.isEmpty else {
            testText = "先填地址和端口"; return
        }
        testText = "测试中…"
        let conn = NWConnection(host: NWEndpoint.Host(proxy.host),
                                port: NWEndpoint.Port(rawValue: port)!, using: .tcp)
        conn.stateUpdateHandler = { state in
            DispatchQueue.main.async {
                switch state {
                case .ready: testText = "连接成功"; conn.cancel()
                case .failed: testText = "连接失败，检查地址端口"; conn.cancel()
                default: break
                }
            }
        }
        conn.start(queue: .global())
    }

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
                TextField("认证账号（可选）", text: $proxy.user)
                    .autocapitalization(.none).autocorrectionDisabled()
                SecureField("认证密码（可选）", text: $proxy.pass)
                Button("测试连接") { testProxy() }
                if !testText.isEmpty {
                    Text(testText).font(.footnote).foregroundColor(.secondary)
                }
                Section {
                    Text("应用级全局代理，所有账号共用。填代理软件的本地地址和端口，保存后重新打开账号生效。App 内代理需要 iOS 17 以上，低系统请用代理软件开全局。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("代理设置")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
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
    @AppStorage("accountsJSON") private var accountsJSON = "[]"
    @State private var exportDoc: BackupDocument?
    @State private var showExporter = false
    @State private var showImporter = false
    @State private var backupText = ""
    @State private var backupPassword = ""
    @State private var showExportPassword = false
    @State private var importDataPending: Data?
    @State private var showImportPassword = false

    var body: some View {
        NavigationView {
            List {
                Section {
                    HStack {
                        Image("Logo").resizable().frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 10))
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
                Section("设置 · 备份") {
                    Button {
                        let accounts = (try? JSONDecoder().decode([MuseAccount].self, from: Data(accountsJSON.utf8))) ?? []
                        BackupManager.exportData(accounts: accounts) { data in
                            if let data { exportDoc = BackupDocument(data: data); showExporter = true }
                            else { backupText = "导出失败" }
                        }
                    } label: { Label("导出备份", systemImage: "square.and.arrow.up") }
                    Button { showImporter = true } label: {
                        Label("导入备份", systemImage: "square.and.arrow.down")
                    }
                    if !backupText.isEmpty {
                        Text(backupText).font(.footnote).foregroundColor(.secondary)
                    }
                    Text("备份为 Muse 专属格式 .musebackup，包含账号和登录状态，请勿发给别人。")
                        .font(.footnote).foregroundColor(.secondary)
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
            .fileExporter(isPresented: $showExporter, document: exportDoc,
                          contentType: .json, defaultFilename: "Muse备份.musebackup") { result in
                if case .success = result { backupText = "导出成功" }
            }
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.json, .data]) { result in
                guard case .success(let url) = result,
                      url.startAccessingSecurityScopedResource(),
                      let data = try? Data(contentsOf: url) else {
                    backupText = "导入失败"; return
                }
                url.stopAccessingSecurityScopedResource()
                BackupManager.importData(data) { backupText = $0 }
            }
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
        let total = UIScreen.main.bounds.width - 56
        let w = total / 3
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
        .frame(width: total, height: 54)
        .clipped()
        .modifier(GlassBackground())
        .gesture(
            DragGesture(minimumDistance: 8)
                .onChanged { v in dragX = max(-w, min(w, v.translation.width)) }
                .onEnded { v in
                    let step = Int((v.translation.width / w).rounded())
                    tab = max(0, min(2, tab + step))
                    dragX = 0
                }
        )
    }
}

struct GlassCard: ViewModifier {
    var radius: CGFloat = 20
    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: RoundedRectangle(cornerRadius: radius))
        } else {
            content.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: radius))
        }
        #else
        content.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: radius))
        #endif
    }
}
extension View {
    func glassCard(radius: CGFloat = 20) -> some View { modifier(GlassCard(radius: radius)) }
}

struct GlassBackground: ViewModifier {
    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular.interactive(), in: Capsule())
        } else {
            content.background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().stroke(Color.secondary.opacity(0.25)))
                .shadow(radius: 8, y: 2)
        }
        #else
        if true {
            content.background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().stroke(Color.secondary.opacity(0.25)))
                .shadow(radius: 8, y: 2)
        }
        #endif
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


func relative(_ d: Date?) -> String {
    guard let d else { return "刚刚使用" }
    let f = RelativeDateTimeFormatter(); f.locale = Locale(identifier: "zh_CN")
    return f.localizedString(for: d, relativeTo: Date())
}


func saveQuota(_ id: UUID, _ d: [String: Any]) {
    let key = "accountsJSON"
    let raw = UserDefaults.standard.string(forKey: key) ?? "[]"
    var list = (try? JSONDecoder().decode([MuseAccount].self, from: Data(raw.utf8))) ?? []
    guard let i = list.firstIndex(where: { $0.id == id }) else { return }
    if let v = d["planValue"] as? String { list[i].planValue = v }
    if let v = d["planUsedPercent"] as? NSNumber { list[i].planUsed = v.intValue }
    if let v = d["extraValue"] as? String { list[i].extraValue = v }
    list[i].quotaAt = Date()
    list[i].status = "登录正常"
    if let data = try? JSONEncoder().encode(list) {
        UserDefaults.standard.set(String(decoding: data, as: UTF8.self), forKey: key)
    }
}
