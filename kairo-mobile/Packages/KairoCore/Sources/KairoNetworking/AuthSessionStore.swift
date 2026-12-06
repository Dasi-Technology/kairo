import Foundation
import Security

public protocol SessionTokenStorage: Sendable {
    func loadToken() -> String?
    func saveToken(_ token: String) throws
    func clearToken()
}

/// Keychain-backed storage for the Kairo session token (`kairo_session`).
public final class KeychainSessionStore: SessionTokenStorage, @unchecked Sendable {
    private let service: String
    private let account: String
    private let lock = NSLock()

    public init(service: String = "cl.kairo.mobile", account: String = "kairo_session_token") {
        self.service = service
        self.account = account
    }

    public func loadToken() -> String? {
        lock.withLock {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
                kSecReturnData as String: true,
                kSecMatchLimit as String: kSecMatchLimitOne,
            ]
            var item: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &item)
            guard status == errSecSuccess, let data = item as? Data else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }
    }

    public func saveToken(_ token: String) throws {
        try lock.withLock {
            guard let data = token.data(using: .utf8) else { return }
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
            ]
            SecItemDelete(query as CFDictionary)

            var attributes = query
            attributes[kSecValueData as String] = data
            attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly

            let status = SecItemAdd(attributes as CFDictionary, nil)
            guard status == errSecSuccess else {
                throw APIError.networkError("No se pudo guardar la sesión en Keychain (OSStatus \(status)).")
            }
        }
    }

    public func clearToken() {
        lock.withLock {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
            ]
            SecItemDelete(query as CFDictionary)
        }
    }
}

/// In-memory session storage for Swift Testing unit tests and Xcode Previews.
public final class InMemorySessionStore: SessionTokenStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?

    public init(initialToken: String? = nil) {
        self.token = initialToken
    }

    public func loadToken() -> String? {
        lock.withLock { token }
    }

    public func saveToken(_ token: String) throws {
        lock.withLock { self.token = token }
    }

    public func clearToken() {
        lock.withLock { token = nil }
    }
}

public struct ServerConfiguration: Codable, Equatable, Sendable {
    public var baseURLString: String

    public init(baseURLString: String = ServerConfiguration.defaultBaseURL) {
        self.baseURLString = Self.normalize(baseURLString)
    }

    public static let defaultBaseURL = "http://localhost:3000"

    public var baseURL: URL? {
        URL(string: baseURLString)
    }

    public static func normalize(_ raw: String) -> String {
        var trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") {
            trimmed.removeLast()
        }
        return trimmed.isEmpty ? defaultBaseURL : trimmed
    }
}
