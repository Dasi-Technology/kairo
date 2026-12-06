#if canImport(ActivityKit) && os(iOS)
import ActivityKit
import Foundation

/// Shared Live Activity model for Dynamic Island & Lock Screen progress during async
/// Escudo Croma KYB audits and Malla Societaria graph crawls.
public struct CromaActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable, Sendable {
        public let stageLabel: String
        public let progress: Double
        public let riskLevel: String?
        public let riskScore: Int?
        public let isFinished: Bool

        public init(
            stageLabel: String,
            progress: Double,
            riskLevel: String? = nil,
            riskScore: Int? = nil,
            isFinished: Bool = false
        ) {
            self.stageLabel = stageLabel
            self.progress = progress
            self.riskLevel = riskLevel
            self.riskScore = riskScore
            self.isFinished = isFinished
        }
    }

    public let supplierName: String
    public let supplierRut: String
    public let jobKind: String // "CROMA_AUDIT" | "CROMA_GRAPH"

    public init(supplierName: String, supplierRut: String, jobKind: String) {
        self.supplierName = supplierName
        self.supplierRut = supplierRut
        self.jobKind = jobKind
    }
}
#endif
