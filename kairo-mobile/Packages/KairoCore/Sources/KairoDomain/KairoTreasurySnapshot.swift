import Foundation

/// Lightweight treasury snapshot persisted for Home Screen / Lock Screen Widgets and Siri AppIntents.
public struct KairoTreasurySnapshot: Codable, Equatable, Sendable {
    public let companyName: String
    public let availableCash: Int
    public let approvedApTotal: Int
    public let blockedRiskTotal: Int
    public let pendingExceptionsCount: Int
    public let autoReconcileRate: Int
    public let isBalanceHidden: Bool
    public let updatedAt: Date

    public init(
        companyName: String,
        availableCash: Int,
        approvedApTotal: Int,
        blockedRiskTotal: Int,
        pendingExceptionsCount: Int,
        autoReconcileRate: Int,
        isBalanceHidden: Bool,
        updatedAt: Date = Date()
    ) {
        self.companyName = companyName
        self.availableCash = availableCash
        self.approvedApTotal = approvedApTotal
        self.blockedRiskTotal = blockedRiskTotal
        self.pendingExceptionsCount = pendingExceptionsCount
        self.autoReconcileRate = autoReconcileRate
        self.isBalanceHidden = isBalanceHidden
        self.updatedAt = updatedAt
    }

    public static let placeholder = KairoTreasurySnapshot(
        companyName: "Constructora Andes",
        availableCash: 18_450_000,
        approvedApTotal: 4_120_000,
        blockedRiskTotal: 950_000,
        pendingExceptionsCount: 3,
        autoReconcileRate: 88,
        isBalanceHidden: false
    )
}

/// Shared UserDefaults bridge (`group.dev.miguelhiguera.kairo` when App Groups are enabled, falling back to `.standard`).
public enum KairoSharedStore {
    public static let appGroupIdentifier = "group.dev.miguelhiguera.kairo"
    private static let snapshotKey = "kairo.treasury-snapshot.v1"
    private static let pendingImportFilenameKey = "kairo.pending-share-filename.v1"
    private static let pendingImportMimeKey = "kairo.pending-share-mime.v1"

    private static var defaults: UserDefaults {
        UserDefaults(suiteName: appGroupIdentifier) ?? .standard
    }

    public static func saveSnapshot(_ snapshot: KairoTreasurySnapshot) {
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        defaults.set(data, forKey: snapshotKey)
    }

    public static func loadSnapshot() -> KairoTreasurySnapshot? {
        guard let data = defaults.data(forKey: snapshotKey) else { return nil }
        return try? JSONDecoder().decode(KairoTreasurySnapshot.self, from: data)
    }

    public static func updateBalanceHidden(_ hidden: Bool) {
        guard let existing = loadSnapshot() else { return }
        saveSnapshot(
            KairoTreasurySnapshot(
                companyName: existing.companyName,
                availableCash: existing.availableCash,
                approvedApTotal: existing.approvedApTotal,
                blockedRiskTotal: existing.blockedRiskTotal,
                pendingExceptionsCount: existing.pendingExceptionsCount,
                autoReconcileRate: existing.autoReconcileRate,
                isBalanceHidden: hidden,
                updatedAt: existing.updatedAt
            )
        )
    }

    /// Writes a receipt/PDF shared from WhatsApp/Mail/Files into the shared container for immediate OCR handoff.
    public static func stageSharedReceipt(data: Data, filename: String, mimeType: String) -> URL? {
        let baseDir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupIdentifier)
            ?? FileManager.default.temporaryDirectory
        let dir = baseDir.appendingPathComponent("kairo-shared-inbox", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safeName = filename.replacingOccurrences(of: "/", with: "-")
        let dest = dir.appendingPathComponent(safeName)
        do {
            try data.write(to: dest, options: .atomic)
            defaults.set(safeName, forKey: pendingImportFilenameKey)
            defaults.set(mimeType, forKey: pendingImportMimeKey)
            return dest
        } catch {
            return nil
        }
    }

    public static func consumeStagedSharedReceipt() -> (data: Data, filename: String, mimeType: String)? {
        guard let filename = defaults.string(forKey: pendingImportFilenameKey),
              let mime = defaults.string(forKey: pendingImportMimeKey) else {
            return nil
        }
        let baseDir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupIdentifier)
            ?? FileManager.default.temporaryDirectory
        let fileURL = baseDir
            .appendingPathComponent("kairo-shared-inbox", isDirectory: true)
            .appendingPathComponent(filename)
        defaults.removeObject(forKey: pendingImportFilenameKey)
        defaults.removeObject(forKey: pendingImportMimeKey)
        guard let data = try? Data(contentsOf: fileURL) else { return nil }
        try? FileManager.default.removeItem(at: fileURL)
        return (data, filename, mime)
    }
}
