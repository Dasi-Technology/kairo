import Foundation

public struct CounterpartySummaryDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let rut: String
    public let name: String
    public let contactEmail: String?
    public let contactPhone: String?
    public let cromaRiskLevel: String?
    public let bankAccountInfo: String?
}

public struct DuplicateOfDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let folio: String?
    public let issueDate: String
    public let totalAmount: Int
    public let status: String
    public let counterpartyName: String
    public let fundCode: String?
}

public struct AgentTraceDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let documentId: String?
    public let agentName: String
    public let decision: String
    public let summary: String
    public let createdAt: String
    public let document: TraceDocumentSummaryDTO?
}

public struct TraceDocumentSummaryDTO: Codable, Equatable, Sendable {
    public let id: String?
    public let folio: String?
    public let counterparty: TraceCounterpartyNameDTO?
}

public struct TraceCounterpartyNameDTO: Codable, Equatable, Sendable {
    public let name: String
}

public struct CaptureAttachmentDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let mimeType: String
    public let attachmentRef: String?
}

public struct PaykuPaymentDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let kind: String
    public let orderId: String
    public let paykuId: String?
    public let paymentUrl: String?
    public let amount: Int
    public let status: String
    public let paidAt: String?
    public let createdAt: String
}

public struct FundSummaryDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let code: String
    public let ownerName: String?
    public let ownerRut: String?
    public let budgetAmount: Int?
    public let spentAmount: Int?
    public let status: String?
    public let closingDate: String?
    public let accessPin: String?
    public let portalUrl: String?
}

public struct CostCenterDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let code: String
    public let name: String
    public let active: Bool?
}

public struct DocumentDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let direction: String
    public let source: String
    public let docType: String
    public let folio: String?
    public let issueDate: String
    public let dueDate: String?
    public let netAmount: Int
    public let taxAmount: Int
    public let totalAmount: Int
    public let paidAmount: Int?
    public let status: String
    public let isFactoringCeded: Bool
    public let factoringEntity: String?
    public let factoringRut: String?
    public let factoringBankInfo: String?
    public let purchaseOrderNumber: String?
    public let duplicateStatus: String
    public let duplicateOf: DuplicateOfDTO?
    public let category: String?
    public let notes: String?
    public let fund: FundSummaryDTO?
    public let counterparty: CounterpartySummaryDTO
    public let traces: [AgentTraceDTO]?
    public let captures: [CaptureAttachmentDTO]?
    public let paykuPayments: [PaykuPaymentDTO]?
}

public struct SingleDocumentResponse: Decodable, Sendable {
    public let document: DocumentDTO
}

public struct FundDetailDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let code: String
    public let ownerName: String
    public let ownerRut: String?
    public let budgetAmount: Int
    public let spentAmount: Int
    public let status: String
    public let closingDate: String?
    public let accessPin: String?
    public let portalUrl: String?
    public let documents: [DocumentDTO]
}

public struct CaptureItemDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let provider: String
    public let sourceMessageId: String
    public let mimeType: String
    public let attachmentRef: String?
    public let status: String
    public let extractedFields: String?
    public let createdAt: String
    public let document: CaptureLinkedDocDTO?
}

public struct CaptureLinkedDocDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let folio: String?
    public let totalAmount: Int
    public let status: String
    public let counterparty: CounterpartyMinimalDTO
}

public struct CounterpartyMinimalDTO: Codable, Equatable, Sendable {
    public let name: String
    public let rut: String
}

public struct DocumentsHubResponse: Decodable, Sendable {
    public let documents: [DocumentDTO]
    public let funds: [FundDetailDTO]
    public let captures: [CaptureItemDTO]
    public let costCenters: [CostCenterDTO]?
    public let userRole: String?
}

public struct ExtractedInvoiceFieldsDTO: Codable, Equatable, Sendable {
    public let tipo_documento: String?
    public let rut_emisor: String?
    public let razon_social: String?
    public let folio: String?
    public let fecha: String?
    public let monto_neto: Int?
    public let iva: Int?
    public let monto_total: Int?
    public let moneda: String?
    public let tiene_timbre_sii: Bool?
    public let resolucion_sii: String?
    public let referencia_oc: String?
    public let categoria_sugerida: String?
}

public struct UploadReceiptResponse: Decodable, Sendable {
    public let attachmentRef: String
    public let mimeType: String
    public let imageHash: String
    public let extracted: ExtractedInvoiceFieldsDTO?
    public let extractionError: String?
}

public struct InboxKPIsDTO: Codable, Equatable, Sendable {
    public let availableCash: Int
    public let approvedApTotal: Int
    public let openApCount: Int?
    public let blockedRiskTotal: Int
    public let blockedCount: Int?
    public let autoReconcileRate: Int
    public let totalTransactions: Int
    public let matchedTransactions: Int
    public let pendingExceptionsCount: Int
    public let incompleteCapturesCount: Int
    public let processedCount: Int
    public let nettingSavings: Int
    public let ocThresholdClp: Int?
}

public struct RecentBankTxDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let date: String
    public let description: String
    public let amount: Int
    public let status: String
}

public struct NettingSummaryDTO: Codable, Equatable, Identifiable, Sendable {
    public var id: String { counterpartyId ?? counterpartyName }
    public let counterpartyId: String?
    public let counterpartyRut: String?
    public let counterpartyName: String
    public let apDocIds: [String]?
    public let arDocIds: [String]?
    public let apTotal: Int?
    public let arTotal: Int?
    public let netBalance: Int?
    public let cashSaved: Int
}

public struct InboxResponse: Decodable, Sendable {
    public let kpis: InboxKPIsDTO
    public let exceptions: [DocumentDTO]
    public let traces: [AgentTraceDTO]
    public let netting: [NettingSummaryDTO]
    public let recentTransactions: [RecentBankTxDTO]?
}
