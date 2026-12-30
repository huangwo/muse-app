import SwiftUI
import WebKit
import UniformTypeIdentifiers
import CryptoKit

/// Muse 专属备份格式 .musebackup（JSON，带魔数校验）
struct MuseBackup: Codable {
    var magic = "MUSEAPP-BACKUP"
    var version = 1
    var exportedAt = Date()
    var accounts: [MuseAccount]
    var cookies: [String: [BackupCookie]]   // accountId -> cookies
}
struct BackupCookie: Codable {
    var name: String; var value: String; var domain: String; var path: String
    var expires: Date?; var secure: Bool; var httpOnly: Bool
}
struct BackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json, .data] }
    var data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws {
        data = configuration.file.regularFileContents ?? Data()
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

enum BackupManager {
    // 二进制加密：文件头 MUSEBK01 + AES-GCM 密文，打开全是乱码
    // 二进制加密：文件头 MUSEBK01 + AES-GCM 密文，App 内置密钥自动解
    private static var key: SymmetricKey {
        let parts = ["Muse", "fish", "huangwo", "backup", "v1", "2026"]
        return SymmetricKey(data: Data(SHA256.hash(data: Data(parts.joined(separator: "-").utf8))))
    }
    static func encrypt(_ plain: Data) -> Data? {
        guard let sealed = try? AES.GCM.seal(plain, using: key),
              let combined = sealed.combined else { return nil }
        return Data("MUSEBK01".utf8) + combined
    }
    static func decrypt(_ data: Data) -> Data? {
        guard data.count > 8, String(decoding: data.prefix(8), as: UTF8.self) == "MUSEBK01",
              let box = try? AES.GCM.SealedBox(combined: data.dropFirst(8)) else { return nil }
        return try? AES.GCM.open(box, using: key)
    }
    static func exportData(accounts: [MuseAccount], done: @escaping (Data?) -> Void) {
        var cookies: [String: [BackupCookie]] = [:]
        let group = DispatchGroup()
        for acc in accounts {
            group.enter()
            accountDataStore(id: acc.id).httpCookieStore.getAllCookies { list in
                cookies[acc.id.uuidString] = list.map {
                    BackupCookie(name: $0.name, value: $0.value, domain: $0.domain, path: $0.path,
                                 expires: $0.expiresDate, secure: $0.isSecure, httpOnly: $0.isHTTPOnly)
                }
                group.leave()
            }
        }
        group.notify(queue: .main) {
            let backup = MuseBackup(accounts: accounts, cookies: cookies)
            let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted, .sortedKeys]
            done((try? enc.encode(backup)).flatMap { encrypt($0) })
        }
    }

    static func importData(_ data: Data, done: @escaping (String) -> Void) {
        guard let plain = decrypt(data),
              let backup = try? JSONDecoder().decode(MuseBackup.self, from: plain),
              backup.magic == "MUSEAPP-BACKUP" else {
            done("不是 Muse 备份文件"); return
        }
        let key = "accountsJSON"
        let raw = UserDefaults.standard.string(forKey: key) ?? "[]"
        var list = (try? JSONDecoder().decode([MuseAccount].self, from: Data(raw.utf8))) ?? []
        for acc in backup.accounts where !list.contains(where: { $0.id == acc.id }) {
            list.append(acc)
        }
        if let d = try? JSONEncoder().encode(list) {
            UserDefaults.standard.set(String(decoding: d, as: UTF8.self), forKey: key)
        }
        let group = DispatchGroup()
        for (idStr, cookies) in backup.cookies {
            guard let id = UUID(uuidString: idStr) else { continue }
            let store = accountDataStore(id: id).httpCookieStore
            for c in cookies {
                var props: [HTTPCookiePropertyKey: Any] = [
                    .name: c.name, .value: c.value, .domain: c.domain, .path: c.path,
                ]
                if let e = c.expires { props[.expires] = e }
                if c.secure { props[.secure] = "TRUE" }
                if let cookie = HTTPCookie(properties: props) {
                    group.enter()
                    store.setCookie(cookie) { group.leave() }
                }
            }
        }
        group.notify(queue: .main) {
            done("导入成功，共 \(backup.accounts.count) 个账号")
        }
    }
}
