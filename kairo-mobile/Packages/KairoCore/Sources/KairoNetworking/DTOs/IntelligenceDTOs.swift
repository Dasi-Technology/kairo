import Foundation
import KairoDomain

// MARK: - Suppliers & Croma KYB

public struct CromaSanctionItemDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let resolutionNumber: String?
    public let issuedAt: String?
    public let subject: String
    public let party: String?
    public let documentUrl: String?
    public let sourceUrl: String?
}

public struct CromaJudicialSampleDTO: Codable, Equatable, Sendable {
    public let caseNumber: String?
    public let rulingDate: String?
    public let court: String?
    public let caseTitle: String?
}

public struct CromaRiskFactorDTO: Codable, Equatable, Sendable {
    public let label: String
    public let impact: String // POSITIVE | NEUTRAL | WARNING | CRITICAL
    public let detail: String
}

public struct CromaSourceLinkDTO: Codable, Equatable, Sendable {
    public let title: String
    public let url: String
}

public struct CromaSiiProfileDTO: Codable, Equatable, Sendable {
    public let constitutionDate: String?
    public let startActivitiesDate: String?
    public let sizeClassification: String?
    public let capital: String?
    public let commune: String?
    public let activities: [String]
    public let stateSalesSummary: String?
    public let partnersSummary: String?
    public let primaryProfileUrl: String?
    public let sources: [CromaSourceLinkDTO]?
}

public struct CromaSanctionsSummaryDTO: Codable, Equatable, Sendable {
    public let total: Int
    public let items: [CromaSanctionItemDTO]
}

public struct CromaPjudSummaryDTO: Codable, Equatable, Sendable {
    public let civilTotal: Int
    public let laborTotal: Int
    public let laborCollectionTotal: Int
    public let ttaTotal: Int
    public let samples: [CromaJudicialSampleDTO]?
}

public struct CromaAuditReportDTO: Codable, Equatable, Sendable {
    public let rut: String
    public let resolvedName: String
    public let checkedAt: String
    public let riskLevel: String
    public let riskScore: Int?
    public let entityTier: String?
    public let riskFactors: [CromaRiskFactorDTO]?
    public let riskSummary: String
    public let siiProfile: CromaSiiProfileDTO
    public let cmfSanctions: CromaSanctionsSummaryDTO
    public let pjud: CromaPjudSummaryDTO
}

public struct CorporateGraphNodeDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let rut: String?
    public let type: String
    public let depth: Int
    public let siiSummary: String?
    public let riskLevel: String?
    public let cmfSanctions: Int?
    public let pjudCases: Int?
    public let sourceUrl: String?
}

public struct CorporateGraphEdgeDTO: Codable, Equatable, Sendable {
    public let from: String
    public let to: String
    public let relation: String
}

public struct CorporateGraphResultDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { "\(rootRut)-\(generatedAt)" }
    public let rootRut: String
    public let rootName: String
    public let generatedAt: String
    public let nodes: [CorporateGraphNodeDTO]
    public let edges: [CorporateGraphEdgeDTO]
}

public struct SupplierDocumentDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let direction: String
    public let docType: String
    public let folio: String?
    public let issueDate: String
    public let dueDate: String?
    public let totalAmount: Int
    public let paidAmount: Int?
    public let status: String
    public let isFactoringCeded: Bool
    public let factoringEntity: String?
}

public struct SupplierDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let rut: String
    public let name: String
    public let isSupplier: Bool
    public let isCustomer: Bool
    public let bankAccountInfo: String?
    public let cromaRiskLevel: String?
    public let cromaReportJson: String?
    public let corporateGraphJson: String?
    public let documents: [SupplierDocumentDTO]

    public var parsedCromaReport: CromaAuditReportDTO? {
        guard let raw = cromaReportJson, let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(CromaAuditReportDTO.self, from: data)
    }

    public var parsedCorporateGraph: CorporateGraphResultDTO? {
        guard let raw = corporateGraphJson, let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(CorporateGraphResultDTO.self, from: data)
    }
}

public struct SuppliersListResponse: Decodable, Sendable {
    public let suppliers: [SupplierDTO]
}

public struct SingleSupplierResponse: Decodable, Sendable {
    public let supplier: SupplierDTO
    public let report: CromaAuditReportDTO?
    public let warning: String?
}

public struct SupplierAuditResponse: Decodable, Sendable {
    public let supplier: SupplierDTO?
    public let report: CromaAuditReportDTO?
    public let queued: Bool?
    public let job: BackgroundJobDTO?
    public let warning: String?
}

public struct SupplierGraphResponse: Decodable, Sendable {
    public let graph: CorporateGraphResultDTO?
    public let cached: Bool?
    public let queued: Bool?
    public let job: BackgroundJobDTO?
}

// MARK: - Accounting & ERP Bridge

public struct AccountingAccountDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let code: String
    public let name: String
    public let type: String
    public let categoryMap: String?
}

public struct JournalLineAccountDTO: Codable, Equatable, Sendable {
    public let code: String
    public let name: String
}

public struct JournalLineCostCenterDTO: Codable, Equatable, Sendable {
    public let code: String
    public let name: String
}

public struct JournalLineDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let description: String
    public let counterpartyRut: String?
    public let debit: Int
    public let credit: Int
    public let account: JournalLineAccountDTO
    public let costCenter: JournalLineCostCenterDTO?
}

public struct JournalEntryDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let entryNumber: Int
    public let date: String
    public let gloss: String
    public let sourceType: String
    public let status: String
    public let exportedFormat: String?
    public let totalDebit: Int
    public let totalCredit: Int
    public let balanced: Bool
    public let lines: [JournalLineDTO]
}

public struct AccountingSummaryDTO: Codable, Equatable, Sendable {
    public let entriesCount: Int
    public let pendingDocsCount: Int
    public let totalDebit: Int
    public let totalCredit: Int
    public let allBalanced: Bool
}

public struct AccountingResponse: Decodable, Sendable {
    public let accounts: [AccountingAccountDTO]
    public let costCenters: [CostCenterDTO]
    public let entries: [JournalEntryDTO]
    public let summary: AccountingSummaryDTO
}

public struct GenerateEntriesResponse: Decodable, Sendable {
    public let ok: Bool
    public let created: Int
}

public struct SingleAccountResponse: Decodable, Sendable {
    public let account: AccountingAccountDTO
}

public struct SingleCostCenterResponse: Decodable, Sendable {
    public let costCenter: CostCenterDTO
}

// MARK: - Automations & Visual Shortcuts

public enum JSONScalar: Codable, Equatable, Sendable {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let b = try? container.decode(Bool.self) {
            self = .bool(b)
        } else if let i = try? container.decode(Int.self) {
            self = .int(i)
        } else if let d = try? container.decode(Double.self) {
            self = .double(d)
        } else if let s = try? container.decode(String.self) {
            self = .string(s)
        } else {
            self = .string("")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let s): try container.encode(s)
        case .int(let i): try container.encode(i)
        case .double(let d): try container.encode(d)
        case .bool(let b): try container.encode(b)
        }
    }

    public var displayString: String {
        switch self {
        case .string(let s): return s
        case .int(let i): return String(i)
        case .double(let d): return String(d)
        case .bool(let b): return b ? "Sí" : "No"
        }
    }
}

public struct AutomationConditionBlockDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public var type: AutomationConditionType
    public var config: [String: JSONScalar]

    public init(id: String = UUID().uuidString, type: AutomationConditionType, config: [String: JSONScalar] = [:]) {
        self.id = id
        self.type = type
        self.config = config
    }
}

public struct AutomationActionBlockDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public var type: AutomationActionType
    public var config: [String: JSONScalar]

    public init(id: String = UUID().uuidString, type: AutomationActionType, config: [String: JSONScalar] = [:]) {
        self.id = id
        self.type = type
        self.config = config
    }
}

public struct AutomationShortcutDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let description: String?
    public let icon: ShortcutIcon
    public let color: ShortcutColor
    public let enabled: Bool
    public let triggerType: AutomationTriggerType
    public let triggerConfig: [String: JSONScalar]
    public let conditions: [AutomationConditionBlockDTO]
    public let actions: [AutomationActionBlockDTO]
    public let runCount: Int
    public let lastRunAt: String?
    public let lastRunStatus: String?
    public let lastRunSummary: String?
    public let createdBy: String?
    public let updatedAt: String
}

public struct AutomationRecentRunDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let type: String
    public let status: String
    public let createdBy: String?
    public let createdAt: String
    public let completedAt: String?
}

public struct AutomationRulesResponse: Decodable, Sendable {
    public let rules: [AutomationShortcutDTO]
    public let recentRuns: [AutomationRecentRunDTO]?
}

public struct SingleAutomationRuleResponse: Decodable, Sendable {
    public let rule: AutomationShortcutDTO
}

public struct StepTraceItemDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let label: String
    public let detail: String
    public let amount: Int?
    public let status: String?
    public let url: String?
}

public struct StepExecutionTraceDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { stepId }
    public let stepId: String
    public let kind: String
    public let type: String
    public let title: String
    public let status: String
    public let countBefore: Int
    public let countAfter: Int
    public let summary: String
    public let items: [StepTraceItemDTO]?
}

public struct RunExecutionResultDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { "\(ruleId)-\(jobId)-\(executedAt)" }
    public let ruleId: String
    public let ruleName: String
    public let jobId: String
    public let executedAt: String
    public let status: String
    public let summary: String
    public let matchedCount: Int
    public let totalAmount: Int
    public let steps: [StepExecutionTraceDTO]
}

public struct AutomationRuleRunResponse: Decodable, Sendable {
    public let ok: Bool
    public let result: RunExecutionResultDTO
}

public struct SingleTeamUserResponse: Decodable, Sendable {
    public let user: TeamUserDTO
}

// MARK: - Field Portal (`/api/portal/rendiciones`)

public struct PortalFundOptionDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let code: String
    public let name: String
    public let ownerName: String
    public let status: String
    public let budgetAmount: Int
    public let spentAmount: Int
}

public struct FieldPortalResponse: Decodable, Sendable {
    public let locked: Bool
    public let accessMode: String?
    public let workerRut: String?
    public let organizationName: String?
    public let funds: [PortalFundOptionDTO]?
    public let error: String?
}
