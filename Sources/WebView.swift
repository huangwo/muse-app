import SwiftUI
import WebKit
import Network

/// 代理设置：存本地，套到 WKWebView 的数据存储上（iOS 17+）
final class ProxyStore: ObservableObject {
    @AppStorage("proxyEnabled") var enabled = false
    @AppStorage("proxyType") var type = "http"      // http / socks5
    @AppStorage("proxyHost") var host = ""
    @AppStorage("proxyPort") var port = ""
    @AppStorage("proxyUser") var user = ""
    @AppStorage("proxyPass") var pass = ""

    func apply(to store: WKWebsiteDataStore = .default()) {
        guard #available(iOS 17.0, *) else { return }
        guard enabled, !host.isEmpty, let p = UInt16(port) else {
            store.proxyConfigurations = []
            return
        }
        let endpoint = NWEndpoint.hostPort(host: NWEndpoint.Host(host),
                                           port: NWEndpoint.Port(rawValue: p)!)
        if type == "socks5" {
            store.proxyConfigurations = [ProxyConfiguration(socksv5Proxy: endpoint)]
        } else {
            store.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: endpoint)]
        }
    }
}

struct WebView: UIViewRepresentable {
    let url: URL
    @Binding var reloadToken: Int
    var dataStore: WKWebsiteDataStore = .default()

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        config.allowsInlineMediaPlayback = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.allowsBackForwardNavigationGestures = true
        web.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        web.load(URLRequest(url: url))
        context.coordinator.lastToken = reloadToken
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if context.coordinator.lastToken != reloadToken {
            context.coordinator.lastToken = reloadToken
            web.load(URLRequest(url: url))
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator { var lastToken = 0 }
}


/// 每个账号一个独立容器（iOS 17+），互不串号
func accountDataStore(id: UUID) -> WKWebsiteDataStore {
    if #available(iOS 17.0, *) {
        return WKWebsiteDataStore(forIdentifier: id)
    }
    return .default()
}
