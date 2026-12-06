import Foundation
import KairoDomain
import KairoNetworking
import Observation

struct AccountingActionBody: Encodable, Sendable {
    let action: String
}

struct CreateAccountBody: Encodable, Sendable {
    let action = "CREATE_ACCOUNT"
    let code: String
    let name: String
    let type: String
    let categoryMap: String?
}

struct CreateCostCenterBody: Encodable, Sendable {
    let action = "CREATE_COST_CENTER"
    let code: String
    let name: String
}

struct ExportErpBody: Encodable, Sendable {
    let action = "EXPORT_ERP"
    let format: String
}

@MainActor
@Observable
public final class AccountingViewModel {
    public enum SubTab: String, CaseIterable {
        case entries = "Asientos"
        case accounts = "Cuentas"
        case costCenters = "Centros"
        case audit = "Auditoría"
    }

    public var activeTab: SubTab = .entries
    public var accounts: [AccountingAccountDTO] = []
    public var costCenters: [CostCenterDTO] = []
    public var entries: [JournalEntryDTO] = []
    public var summary: AccountingSummaryDTO?
    public var auditLogs: [AuditLogDTO] = []

    public var isLoading: Bool = false
    public var isBusy: Bool = false
    public var exportedFileURL: URL?
    public var errorMessage: String?

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            async let accReq: AccountingResponse = appState.apiClient.request("/api/accounting")
            async let auditReq: AuditLogsResponse? = try? await appState.apiClient.request(
                "/api/audit",
                queryItems: [URLQueryItem(name: "limit", value: "80")]
            )

            let res = try await accReq
            accounts = res.accounts
            costCenters = res.costCenters
            entries = res.entries
            summary = res.summary

            if let logs = await auditReq?.logs {
                auditLogs = logs
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func centralizeDocuments(appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        do {
            let res: GenerateEntriesResponse = try await appState.apiClient.request(
                "/api/accounting",
                method: .post,
                body: AccountingActionBody(action: "GENERATE_ENTRIES")
            )
            let msg = res.created > 0
                ? "\(res.created) asiento(s) contable(s) cuadrado(s) generado(s)."
                : "Todos los documentos elegibles ya están centralizados."
            appState.showToast(msg)
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func exportErp(format: String, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        do {
            let downloaded = try await appState.apiClient.downloadFile(
                "/api/accounting",
                method: .post,
                body: ExportErpBody(format: format),
                defaultFilename: "kairo-erp-\(format.lowercased()).csv"
            )
            let url = try FileExportService.writeTemporaryExport(downloaded)
            exportedFileURL = url
            appState.showToast("Exportación \(format) lista para compartir")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func createAccount(
        code: String,
        name: String,
        type: String,
        categoryMap: String,
        appState: AppState
    ) async -> Bool {
        isBusy = true
        defer { isBusy = false }

        do {
            let trimmedMap = categoryMap.trimmingCharacters(in: .whitespacesAndNewlines)
            let _: SingleAccountResponse = try await appState.apiClient.request(
                "/api/accounting",
                method: .post,
                body: CreateAccountBody(
                    code: code.trimmingCharacters(in: .whitespacesAndNewlines),
                    name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                    type: type,
                    categoryMap: trimmedMap.isEmpty ? nil : trimmedMap
                )
            )
            appState.showToast("Cuenta contable creada")
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }

    public func createCostCenter(code: String, name: String, appState: AppState) async -> Bool {
        isBusy = true
        defer { isBusy = false }

        do {
            let _: SingleCostCenterResponse = try await appState.apiClient.request(
                "/api/accounting",
                method: .post,
                body: CreateCostCenterBody(
                    code: code.trimmingCharacters(in: .whitespacesAndNewlines),
                    name: name.trimmingCharacters(in: .whitespacesAndNewlines)
                )
            )
            appState.showToast("Centro de costo creado")
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }
}
