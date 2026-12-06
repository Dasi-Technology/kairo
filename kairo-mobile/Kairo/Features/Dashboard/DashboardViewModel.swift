import Foundation
import KairoDomain
import KairoNetworking
import Observation

@MainActor
@Observable
public final class DashboardViewModel {
    public enum AttentionFilter: String, CaseIterable {
        case all = "Todas"
        case blocked = "Bloqueos"
        case review = "Por revisar"
    }

    public var inbox: InboxResponse?
    public var isLoading: Bool = false
    public var errorMessage: String?
    public var actingDocumentId: String?

    public var attentionFilter: AttentionFilter = .all
    public var showAllExceptions: Bool = false

    /// Selected exception ID for side-by-side live inspection on unfolded iPhone Duo.
    public var selectedSplitDocumentId: String?

    public var kpis: InboxKPIsDTO? { inbox?.kpis }
    public var exceptions: [DocumentDTO] { inbox?.exceptions ?? [] }
    public var traces: [AgentTraceDTO] { inbox?.traces ?? [] }
    public var netting: [NettingSummaryDTO] { inbox?.netting ?? [] }
    public var recentTransactions: [RecentBankTxDTO] { inbox?.recentTransactions ?? [] }

    public var ocThresholdClp: Int {
        inbox?.kpis.ocThresholdClp ?? 2_500_000
    }

    public func isBlock(_ doc: DocumentDTO) -> Bool {
        doc.status == "BLOCKED" || doc.isFactoringCeded || doc.duplicateStatus != "NONE"
    }

    public var filteredExceptions: [DocumentDTO] {
        let base = exceptions.filter { doc in
            switch attentionFilter {
            case .all: true
            case .blocked: isBlock(doc)
            case .review: !isBlock(doc)
            }
        }
        return base.sorted { lhs, rhs in
            let l = isBlock(lhs) ? 1 : 0
            let r = isBlock(rhs) ? 1 : 0
            return l > r
        }
    }

    public var visibleExceptions: [DocumentDTO] {
        showAllExceptions ? filteredExceptions : Array(filteredExceptions.prefix(5))
    }

    public var firstBlockedDocument: DocumentDTO? {
        exceptions.first { $0.status == "BLOCKED" || $0.duplicateStatus != "NONE" }
    }

    public var selectedSplitDocument: DocumentDTO? {
        guard let id = selectedSplitDocumentId else { return nil }
        return exceptions.first { $0.id == id }
    }

    public func headline(for doc: DocumentDTO) -> String {
        if doc.isFactoringCeded {
            return "Cedida a \(doc.factoringEntity ?? "Factoring") (Ley 19.983)"
        }
        if doc.duplicateStatus != "NONE" {
            return "Duplicado detectado (\(doc.duplicateStatus))"
        }
        if let notes = doc.notes, !notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return notes
        }
        if let summary = doc.traces?.first?.summary, !summary.isEmpty {
            return summary
        }
        return "Requiere visto bueno"
    }

    public func canQuickApprove(_ doc: DocumentDTO, role: UserRole?) -> Bool {
        guard let role, role.permissions.canApproveDocuments else { return false }
        let missingOc = doc.direction == "AP"
            && doc.totalAmount >= ocThresholdClp
            && (doc.purchaseOrderNumber ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return !doc.isFactoringCeded
            && doc.duplicateStatus == "NONE"
            && !missingOc
            && doc.counterparty.cromaRiskLevel != "HIGH"
    }

    public func canQuickDiscard(_ doc: DocumentDTO, role: UserRole?) -> Bool {
        guard let role, role.permissions.canApproveDocuments else { return false }
        return doc.duplicateStatus != "NONE"
    }

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            let response: InboxResponse = try await appState.apiClient.request("/api/inbox")
            inbox = response
            appState.pendingAlerts = response.exceptions
            if let threshold = response.kpis.ocThresholdClp {
                appState.ocThresholdClp = threshold
            }
            if let selectedId = selectedSplitDocumentId,
               !response.exceptions.contains(where: { $0.id == selectedId }) {
                selectedSplitDocumentId = response.exceptions.first?.id
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func quickApprove(_ doc: DocumentDTO, appState: AppState) async {
        actingDocumentId = doc.id
        errorMessage = nil
        defer { actingDocumentId = nil }

        do {
            let payload = DocumentPatchPayload(
                status: "APPROVED",
                duplicateStatus: "NONE",
                auditReason: "Aprobado en 1 clic desde Panel Kairo iOS"
            )
            let _: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/documents/\(doc.id)",
                method: .patch,
                body: payload
            )
            appState.showToast("\(doc.counterparty.name) #\(doc.folio ?? "S/N") aprobada")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func quickDiscardDuplicate(_ doc: DocumentDTO, appState: AppState) async {
        actingDocumentId = doc.id
        errorMessage = nil
        defer { actingDocumentId = nil }

        do {
            let payload = DocumentPatchPayload(
                status: "REJECTED",
                auditReason: "Duplicado descartado en 1 clic desde Pendientes iOS"
            )
            let _: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/documents/\(doc.id)",
                method: .patch,
                body: payload
            )
            appState.showToast("Duplicado #\(doc.folio ?? "S/N") descartado")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
