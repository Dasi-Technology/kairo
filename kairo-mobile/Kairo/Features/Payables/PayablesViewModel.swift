import Foundation
import KairoDomain
import KairoNetworking
import Observation

struct CreateDocumentRequest: Encodable, Sendable {
    let direction: String
    let source: String
    let docType: String
    let issueDate: String
    let rut: String
    let supplierName: String
    let folio: String
    let totalAmount: Int
    let category: String
    let purchaseOrderNumber: String?
    let isFactoringCeded: Bool
    let factoringEntity: String?
    let factoringRut: String?
    let attachmentRef: String?
    let mimeType: String?
    let imageHash: String?
    let runLiveCroma: Bool
}

struct CompleteCaptureRequest: Encodable, Sendable {
    let rut: String
    let supplierName: String
    let docType: String
    let folio: String
    let totalAmount: Int
    let category: String
}

struct CreateFundRequest: Encodable, Sendable {
    let name: String
    let code: String
    let ownerName: String
    let ownerRut: String?
    let budgetAmount: Int
    let closingDate: String?
    let accessPin: String?
}

struct ToggleFundStatusRequest: Encodable, Sendable {
    let status: String
}

struct PayrollRequestBody: Encodable, Sendable {
    let bank: String
    let ids: [String]?
    let delimiter: String
    let rutFormat: String
    let payerAccount: String
    let preview: Bool?
    let markScheduled: Bool?
}

struct PaykuPayoutRequestBody: Encodable, Sendable {
    let documentIds: [String]
    let sandboxAmountOverride: Int?
}

struct PaykuSyncRequestBody: Encodable, Sendable {
    let paymentId: String?
    let orderId: String?
}

@MainActor
@Observable
public final class PayablesViewModel {
    public enum SubTab: String, CaseIterable {
        case ap = "Facturas"
        case funds = "Fondos"
        case whatsapp = "WhatsApp"
    }

    public var activeTab: SubTab = .ap
    public var documents: [DocumentDTO] = []
    public var funds: [FundDetailDTO] = []
    public var captures: [CaptureItemDTO] = []
    public var paykuWallet: PaykuWalletDTO?

    public var searchQuery: String = ""
    public var statusFilter: String = "all"
    public var selectedIds: Set<String> = []
    public var selectedSplitDocumentId: String?

    public var isLoading: Bool = false
    public var isBusy: Bool = false
    public var isSyncingPayku: Bool = false
    public var errorMessage: String?

    // Payroll defaults loaded from `/api/settings`
    public var defaultPayrollBank: String = "banco_estado"
    public var defaultPayerAccount: String = "00-76842190-01"
    public var defaultPayrollDelimiter: String = ";"
    public var defaultPayrollRutFormat: String = "clean"

    // MARK: - Computed Collections

    public var apDocuments: [DocumentDTO] {
        documents.filter { $0.direction == "AP" }
    }

    public var filteredApDocuments: [DocumentDTO] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let cleanQ = ChileanRut.clean(q).lowercased()

        return apDocuments.filter { doc in
            if statusFilter != "all" && doc.status != statusFilter {
                return false
            }
            guard !q.isEmpty else { return true }
            let text = "\(doc.counterparty.name) \(doc.counterparty.rut) \(doc.folio ?? "") \(doc.category ?? "")".lowercased()
            if text.contains(q) { return true }
            if cleanQ.count >= 3 && ChileanRut.clean(doc.counterparty.rut).lowercased().contains(cleanQ) {
                return true
            }
            return false
        }
    }

    public var approvedApCount: Int {
        apDocuments.filter { $0.status == "APPROVED" && $0.duplicateStatus == "NONE" }.count
    }

    public var selectedApDocuments: [DocumentDTO] {
        apDocuments.filter { selectedIds.contains($0.id) }
    }

    public var selectedTotalClp: Int {
        selectedApDocuments.reduce(0) { $0 + $1.totalAmount }
    }

    public var allFilteredSelected: Bool {
        !filteredApDocuments.isEmpty && filteredApDocuments.allSatisfy { selectedIds.contains($0.id) }
    }

    public var selectedSplitDocument: DocumentDTO? {
        guard let id = selectedSplitDocumentId else { return nil }
        if let doc = documents.first(where: { $0.id == id }) {
            return doc
        }
        for fund in funds {
            if let doc = fund.documents.first(where: { $0.id == id }) {
                return doc
            }
        }
        return nil
    }

    public func eligiblePaykuDocuments(from targetIds: [String]?) -> [DocumentDTO] {
        if let targetIds, !targetIds.isEmpty {
            let set = Set(targetIds)
            return apDocuments.filter {
                set.contains($0.id)
                    && $0.duplicateStatus == "NONE"
                    && ($0.status == "APPROVED" || $0.status == "SCHEDULED")
            }
        }
        return apDocuments.filter {
            $0.duplicateStatus == "NONE" && $0.status == "APPROVED"
        }
    }

    public func toggleSelect(_ id: String) {
        if selectedIds.contains(id) {
            selectedIds.remove(id)
        } else {
            selectedIds.insert(id)
        }
    }

    public func toggleSelectAll() {
        if allFilteredSelected {
            selectedIds.removeAll()
        } else {
            selectedIds = Set(filteredApDocuments.map(\.id))
        }
    }

    public func linkedDocument(for capture: CaptureItemDTO) -> DocumentDTO? {
        guard let docId = capture.document?.id else { return nil }
        return documents.first { $0.id == docId }
    }

    // MARK: - Networking

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            async let docsReq: DocumentsHubResponse = appState.apiClient.request("/api/documents")
            async let settingsReq: SettingsResponse? = try? await appState.apiClient.request("/api/settings")

            let docsRes = try await docsReq
            documents = docsRes.documents
            funds = docsRes.funds
            captures = docsRes.captures

            // Prune selection IDs that no longer exist
            let validApIds = Set(apDocuments.map(\.id))
            selectedIds = selectedIds.intersection(validApIds)

            if let settings = await settingsReq?.settings {
                defaultPayrollBank = settings.defaultPayrollBank
                defaultPayerAccount = settings.payerAccountNumber
                defaultPayrollDelimiter = settings.payrollDelimiter
                defaultPayrollRutFormat = settings.payrollRutFormat
            }

            if appState.user?.role != .submitter {
                let walletRes: PaykuWalletResponse? = try? await appState.apiClient.request("/api/payku/wallet")
                if let wallet = walletRes?.wallet {
                    paykuWallet = wallet
                }
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func syncPayku(appState: AppState) async {
        isSyncingPayku = true
        defer { isSyncingPayku = false }

        do {
            let res: PaykuSyncResponse = try await appState.apiClient.request(
                "/api/payku/sync",
                method: .post,
                body: PaykuSyncRequestBody(paymentId: nil, orderId: nil)
            )
            let msg = res.settled > 0
                ? "¡\(res.settled) pago(s) Payku liquidado(s), conciliado(s) y contabilizado(s)!"
                : "Payku verificado: \(res.checked) operación(es) revisadas."
            appState.showToast(msg)
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func batchApprove(appState: AppState) async {
        let ids = Array(selectedIds)
        guard !ids.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }

        var succeeded = 0
        var lastError: String?

        for id in ids {
            do {
                let payload = DocumentPatchPayload(
                    status: "APPROVED",
                    auditReason: "Aprobación en lote desde Facturas iOS"
                )
                let _: SingleDocumentResponse = try await appState.apiClient.request(
                    "/api/documents/\(id)",
                    method: .patch,
                    body: payload
                )
                succeeded += 1
            } catch {
                lastError = error.localizedDescription
            }
        }

        if succeeded > 0 {
            appState.showToast("\(succeeded) factura(s) aprobada(s) en lote")
        } else if let lastError {
            appState.showToast(lastError, isError: true)
        }

        selectedIds.removeAll()
        appState.triggerRefresh()
        await load(appState: appState)
    }

    public func toggleFundStatus(_ fund: FundDetailDTO, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        let nextStatus = fund.status == "OPEN" ? "CLOSED" : "OPEN"
        do {
            let _: FundMutationResponse = try await appState.apiClient.request(
                "/api/funds/\(fund.id)",
                method: .patch,
                body: ToggleFundStatusRequest(status: nextStatus)
            )
            appState.showToast(nextStatus == "CLOSED" ? "Fondo cerrado y liquidado" : "Fondo reabierto")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }
}
