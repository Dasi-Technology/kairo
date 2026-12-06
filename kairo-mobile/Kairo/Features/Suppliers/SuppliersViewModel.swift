import Foundation
import KairoDomain
import KairoNetworking
import Observation

struct AuditNewSupplierBody: Encodable, Sendable {
    let rut: String
    let name: String?
}

struct UpdateSupplierBankBody: Encodable, Sendable {
    let bankAccountInfo: BankAccountJSON
}

struct TriggerAsyncBody: Encodable, Sendable {
    let async: Bool
    let forceRefresh: Bool?
}

@MainActor
@Observable
public final class SuppliersViewModel {
    public var suppliers: [SupplierDTO] = []
    public var searchQuery: String = ""
    public var riskFilter: String = "ALL" // ALL | HIGH | MEDIUM | LOW
    public var selectedSupplierId: String?

    public var isLoading: Bool = false
    public var isAuditingNew: Bool = false
    public var auditingSupplierId: String?
    public var loadingGraphSupplierId: String?
    public var isSavingBank: Bool = false
    public var activeGraph: CorporateGraphResultDTO?
    public var errorMessage: String?

    public var filteredSuppliers: [SupplierDTO] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let cleanQ = ChileanRut.clean(q).lowercased()

        return suppliers.filter { sup in
            if riskFilter != "ALL" {
                if (sup.cromaRiskLevel ?? "UNKNOWN").uppercased() != riskFilter {
                    return false
                }
            }
            guard !q.isEmpty else { return true }
            if sup.name.lowercased().contains(q) || sup.rut.lowercased().contains(q) {
                return true
            }
            if cleanQ.count >= 3 && ChileanRut.clean(sup.rut).lowercased().contains(cleanQ) {
                return true
            }
            return false
        }
    }

    public var selectedSupplier: SupplierDTO? {
        if let id = selectedSupplierId, let found = suppliers.first(where: { $0.id == id }) {
            return found
        }
        return filteredSuppliers.first
    }

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            let res: SuppliersListResponse = try await appState.apiClient.request("/api/suppliers")
            suppliers = res.suppliers
            if selectedSupplierId == nil, let first = suppliers.first {
                selectedSupplierId = first.id
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func auditNewRut(rut: String, name: String?, appState: AppState) async -> SupplierDTO? {
        let check = ChileanRut.validateMod11(rut)
        guard check.valid else {
            appState.showToast(check.reason ?? "RUT inválido", isError: true)
            return nil
        }

        isAuditingNew = true
        defer { isAuditingNew = false }

        do {
            let trimmedName = name?.trimmingCharacters(in: .whitespacesAndNewlines)
            let res: SingleSupplierResponse = try await appState.apiClient.request(
                "/api/suppliers",
                method: .post,
                body: AuditNewSupplierBody(
                    rut: check.formatted,
                    name: (trimmedName?.isEmpty == false) ? trimmedName : nil
                )
            )
            selectedSupplierId = res.supplier.id
            appState.showToast("Escudo Croma: \(res.supplier.name) → Riesgo \(res.supplier.cromaRiskLevel ?? "OK")")
            await load(appState: appState)
            selectedSupplierId = res.supplier.id
            return res.supplier
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return nil
        }
    }

    public func reauditSupplier(_ supplier: SupplierDTO, appState: AppState) async {
        auditingSupplierId = supplier.id
        CromaLiveActivityService.shared.start(
            supplierId: supplier.id,
            supplierName: supplier.name,
            supplierRut: supplier.rut,
            jobKind: "CROMA_AUDIT"
        )
        defer { auditingSupplierId = nil }

        do {
            let res: SupplierAuditResponse = try await appState.apiClient.request(
                "/api/suppliers/\(supplier.id)/audit",
                method: .post,
                body: TriggerAsyncBody(async: true, forceRefresh: nil)
            )
            if res.queued == true, let job = res.job {
                let finalJob = try await BackgroundJobPoller.waitForJob(
                    client: appState.apiClient,
                    jobId: job.id
                )
                if finalJob.status.uppercased() == "FAILED" {
                    appState.showToast(finalJob.lastError ?? "Error al auditar con Croma", isError: true)
                    await CromaLiveActivityService.shared.finish(supplierId: supplier.id, stageLabel: "Auditoría fallida")
                } else {
                    appState.showToast("Auditoría Croma completada para \(supplier.name)")
                }
            } else if let warning = res.warning {
                appState.showToast(warning)
            } else {
                appState.showToast("Auditoría Croma actualizada")
            }
            await load(appState: appState)
            selectedSupplierId = supplier.id
            let refreshed = suppliers.first(where: { $0.id == supplier.id })
            await CromaLiveActivityService.shared.finish(
                supplierId: supplier.id,
                stageLabel: "Auditoría Croma completada",
                riskLevel: refreshed?.cromaRiskLevel,
                riskScore: refreshed?.parsedCromaReport?.riskScore
            )
        } catch {
            await CromaLiveActivityService.shared.finish(supplierId: supplier.id, stageLabel: "Error de conexión")
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func loadCorporateGraph(for supplier: SupplierDTO, forceRefresh: Bool = false, appState: AppState) async {
        if !forceRefresh, let cached = supplier.parsedCorporateGraph {
            activeGraph = cached
            return
        }

        loadingGraphSupplierId = supplier.id
        CromaLiveActivityService.shared.start(
            supplierId: supplier.id,
            supplierName: supplier.name,
            supplierRut: supplier.rut,
            jobKind: "CROMA_GRAPH"
        )
        defer { loadingGraphSupplierId = nil }

        do {
            let res: SupplierGraphResponse = try await appState.apiClient.request(
                "/api/suppliers/\(supplier.id)/graph",
                method: .post,
                body: TriggerAsyncBody(async: true, forceRefresh: forceRefresh)
            )
            if let graph = res.graph {
                activeGraph = graph
                await CromaLiveActivityService.shared.finish(
                    supplierId: supplier.id,
                    stageLabel: "Malla Societaria lista (\(graph.nodes.count) nodos)"
                )
                return
            }
            if res.queued == true, let job = res.job {
                let finalJob = try await BackgroundJobPoller.waitForJob(
                    client: appState.apiClient,
                    jobId: job.id
                )
                if finalJob.status.uppercased() == "FAILED" {
                    await CromaLiveActivityService.shared.finish(supplierId: supplier.id, stageLabel: "Error en Malla Societaria")
                    appState.showToast(finalJob.lastError ?? "Error explorando Malla Societaria", isError: true)
                    return
                }
                await load(appState: appState)
                if let refreshed = suppliers.first(where: { $0.id == supplier.id }),
                   let parsed = refreshed.parsedCorporateGraph {
                    activeGraph = parsed
                    await CromaLiveActivityService.shared.finish(
                        supplierId: supplier.id,
                        stageLabel: "Malla Societaria lista (\(parsed.nodes.count) nodos)"
                    )
                } else {
                    await CromaLiveActivityService.shared.finish(supplierId: supplier.id, stageLabel: "Malla Societaria generada")
                    appState.showToast("Malla Societaria generada")
                }
            }
        } catch {
            await CromaLiveActivityService.shared.finish(supplierId: supplier.id, stageLabel: "Error de conexión")
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func saveBankInfo(
        for supplier: SupplierDTO,
        bank: String,
        accountType: String,
        accountNumber: String,
        appState: AppState
    ) async -> Bool {
        isSavingBank = true
        defer { isSavingBank = false }

        do {
            let payload = UpdateSupplierBankBody(
                bankAccountInfo: BankAccountJSON(
                    bank: bank,
                    accountType: accountType,
                    accountNumber: accountNumber.trimmingCharacters(in: .whitespacesAndNewlines)
                )
            )
            let _: SingleSupplierResponse = try await appState.apiClient.request(
                "/api/suppliers/\(supplier.id)",
                method: .patch,
                body: payload
            )
            appState.showToast("Cuenta bancaria guardada para \(supplier.name)")
            await load(appState: appState)
            selectedSupplierId = supplier.id
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }
}
