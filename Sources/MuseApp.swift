import SwiftUI

@main
struct MuseApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

enum AppInfo {
    static let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
    static let repoURL = URL(string: "https://github.com/huangwo/muse-ios-app")!
    static let latestReleaseAPI = URL(string: "https://api.github.com/repos/huangwo/muse-ios-app/releases/latest")!
    static let museURL = URL(string: "https://muse.ai")!
    static let waitlistURL = URL(string: "https://zonghengmuse.xyz")!
    static let douyinURL = URL(string: "https://www.douyin.com/search/hwrrrr2077")!
}
