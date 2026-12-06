import Foundation

public struct BankAccountDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let bankName: String
    public let accountNumber: String
    public let currency: String
    public let openingBalance: Int
    public let statementEndingBalance: Int?
}

public struct ReconciliationPeriodDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let bankAccountId: String
    public let periodKey: String
    public let status: String
    public let statementBalance: Int?
    public let closedAt: String?
    public let closedBy: String?
    public let notes: String?
}

public struct BankTxMatchDocumentDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let folio: String?
    public let docType: String
    public let category: String?
    public let totalAmount: Int
    public let paidAmount: Int?
    public let counterparty: CounterpartyMinimalDTO
}

public struct BankTxMatchDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let matchedAmount: Int
    public let confidence: Double
    public let reason: String
    public let confirmedByHuman: Bool
    public let createdBy: String?
    public let adjustmentReason: String?
    public let createdAt: String
    public let document: BankTxMatchDocumentDTO
}

public struct BankTransactionDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let bankAccountId: String?
    public let bankAccount: BankAccountDTO?
    public let date: String
    public let description: String
    public let amount: Int
    public let status: String
    public let matchLevel: Int?
    public let txType: String?
    public let adjustmentAmount: Int?
    public let adjustmentReason: String?
    public let notes: String?
    public let reconciledAt: String?
    public let reconciledBy: String?
    public let matches: [BankTxMatchDTO]
}

public struct ReconciliationDocDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let direction: String
    public let docType: String
    public let folio: String?
    public let issueDate: String
    public let totalAmount: Int
    public let paidAmount: Int
    public let remainingAmount: Int
    public let status: String
    public let duplicateStatus: String?
    public let counterparty: CounterpartyMinimalDTO
}

public struct ReconciliationProposalDTO: Codable, Equatable, Sendable {
    public let bankTransactionId: String
    public let documentIds: [String]
    public let level: Int
    public let confidence: Double
    public let reason: String
    public let autoConfirm: Bool?
}

public struct AgentMemoryRuleDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let pattern: String
    public let action: String
    public let description: String
    public let timesUsed: Int
    public let createdAt: String?
}

public struct ReconciliationResponse: Decodable, Sendable {
    public let bankAccounts: [BankAccountDTO]
    public let periods: [ReconciliationPeriodDTO]
    public let transactions: [BankTransactionDTO]
    public let documents: [ReconciliationDocDTO]
    public let memoryRules: [AgentMemoryRuleDTO]
    public let proposals: [ReconciliationProposalDTO]
    public let netting: [NettingSummaryDTO]
    public let activeUserName: String?
}

public struct ReconciliationAssistSuggestionDTO: Codable, Equatable, Sendable {
    public let recommendedAction: String
    public let documentIds: [String]
    public let suggestedCategory: String
    public let explanation: String
    public let suggestedRulePattern: String
    public let poweredBy: String?
}

public struct ReconciliationAssistResponse: Decodable, Sendable {
    public let bankTransactionId: String
    public let suggestion: ReconciliationAssistSuggestionDTO
}

public struct StatementPreviewRowDTO: Codable, Equatable, Sendable {
    public let index: Int?
    public let date: String
    public let description: String
    public let amount: Int
    public let isSelfTransfer: Bool
    public let isDuplicate: Bool
}

public struct StatementMetadataDTO: Codable, Equatable, Sendable {
    public let bankName: String?
    public let accountNumber: String?
    public let holderName: String?
    public let periodStart: String?
    public let periodEnd: String?
    public let finalBalance: Int?
}

public struct StatementPreviewResponse: Decodable, Sendable {
    public let transformedByAI: Bool
    public let rows: [StatementPreviewRowDTO]
    public let duplicateCount: Int
    public let selfTransferCount: Int?
    public let statement: StatementMetadataDTO?
}

public struct PaykuWalletDTO: Codable, Equatable, Sendable {
    public let walletId: String?
    public let amountAvailable: Int
    public let currency: String
    public let isSandbox: Bool
}

public struct PaykuWalletResponse: Decodable, Sendable {
    public let configured: Bool
    public let wallet: PaykuWalletDTO?
    public let walletError: String?
}

public struct PaykuSyncResponse: Decodable, Sendable {
    public let ok: Bool
    public let checked: Int
    public let settled: Int
}

public struct PaykuPayoutResultItemDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { "\(documentId)-\(orderId ?? "err")" }
    public let documentId: String
    public let folio: String?
    public let supplier: String
    public let beneficiary: String
    public let amount: Int
    public let ok: Bool
    public let orderId: String?
    public let paykuId: String?
    public let error: String?
}

public struct PaykuPayoutResponse: Decodable, Sendable {
    public let ok: Bool
    public let succeeded: Int
    public let failed: Int
    public let results: [PaykuPayoutResultItemDTO]?
}

public struct PayrollPreviewResponse: Decodable, Sendable {
    public let filename: String
    public let delimiter: String
    public let headers: [String]
    public let rows: [[JSONScalar]]
    public let missingBankSuppliers: [String]
    public let totalAmount: Int
    public let count: Int
}

public struct FundMutationResponse: Decodable, Sendable {
    public let fund: FundSummaryDTO
}

public struct ArAgingDTO: Codable, Equatable, Sendable {
    public let current: Int
    public let days1to30: Int
    public let days31to60: Int
    public let days60plus: Int
}

public struct ArItemDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let folio: String?
    public let issueDate: String
    public let dueDate: String?
    public let totalAmount: Int
    public let paidAmount: Int
    public let remainingAmount: Int
    public let status: String
    public let daysOverdue: Int
    public let agingBucket: String
    public let promisedPayDate: String?
    public let lastReminderAt: String?
    public let reminderCount: Int
    public let collectionNotes: String?
    public let counterparty: CounterpartySummaryDTO
    public let paykuPayments: [PaykuPaymentDTO]?
}

public struct ReceivablesSummaryDTO: Codable, Equatable, Sendable {
    public let totalReceivable: Int
    public let overdueTotal: Int
    public let promisedTotal: Int
    public let collectedTotal: Int
    public let dsoDays: Int
    public let aging: ArAgingDTO
    public let items: [ArItemDTO]
}

public struct ReceivablesResponse: Decodable, Sendable {
    public let summary: ReceivablesSummaryDTO
    public let companyName: String?
    public let payerAccount: String?
}

public struct ReconciliationRunAutoResponse: Decodable, Sendable {
    public let ok: Bool
    public let autoMatched: Int
    public let suggestedCount: Int
}

public struct ReconciliationApproveSuggestionsResponse: Decodable, Sendable {
    public let ok: Bool
    public let approved: Int
}

public struct ReconciliationConfirmResponse: Decodable, Sendable {
    public let ok: Bool
    public let matchedTxs: Int?
    public let createdRule: AgentMemoryRuleDTO?
}

public struct StatementUploadResponse: Decodable, Sendable {
    public let ok: Bool
    public let inserted: Int
    public let skippedDuplicates: Int
    public let selfTransfers: Int
    public let statement: StatementMetadataDTO?
}

public struct ReceivablesReminderResponse: Decodable, Sendable {
    public let ok: Bool
    public let message: String
}

public struct PaykuCheckoutResponse: Decodable, Sendable {
    public let ok: Bool
    public let payment: PaykuPaymentDTO
    public let paymentUrl: String
    public let reminderMessage: String
}

public struct DunningCandidateDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { documentId }
    public let documentId: String
    public let folio: String?
    public let customerName: String
    public let remainingAmount: Int
    public let daysOverdue: Int
    public let eligible: Bool
    public let stageLabel: String
    public let pauseReason: String?
    public let pauseExplanation: String?
    public let existingPaykuUrl: String?
}

public struct DunningPlanDTO: Codable, Equatable, Sendable {
    public let eligibleCount: Int
    public let eligibleAmount: Int
    public let pausedCount: Int
    public let pausedByNettingCount: Int
    public let pausedByPromiseCount: Int
    public let candidates: [DunningCandidateDTO]
}

public struct AutomationsOverviewResponse: Decodable, Sendable {
    public let dunningPlan: DunningPlanDTO?
}

public struct DunningRunSummaryDTO: Codable, Equatable, Sendable {
    public let sentCount: Int
    public let pausedCount: Int
    public let pausedByNettingCount: Int
    public let totalAmountTargeted: Int
    public let paykuLinksCreated: Int
}

public struct DunningDispatchedItemDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { documentId }
    public let documentId: String
    public let folio: String?
    public let customerName: String
    public let amount: Int
    public let stageLabel: String
    public let paykuUrl: String?
    public let message: String
}

public struct SmartDunningRunResponse: Decodable, Sendable {
    public let summary: DunningRunSummaryDTO
    public let dispatched: [DunningDispatchedItemDTO]?
}
