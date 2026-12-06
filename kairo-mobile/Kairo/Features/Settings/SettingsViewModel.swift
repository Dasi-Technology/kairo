import Foundation
import KairoDomain
import KairoNetworking
import Observation
import UIKit

struct UpdateCompanySettingsBody: Encodable, Sendable {
    let legalName: String
    let rut: String
    let defaultPayrollBank: String
    let payerAccountNumber: String
    let payrollDelimiter: String
    let payrollRutFormat: String
    let initialCashBalance: Int
    let ocThresholdClp: Int
    let foodPolicyLimitClp: Int
    let enforceSegregation: Bool
}

struct WhatsAppActionBody: Encodable, Sendable {
    let action: String
}

struct CreateTeamUserBody: Encodable, Sendable {
    let name: String
    let email: String
    let password: String
    let role: String
    let rut: String?
}

struct PatchTeamUserBody: Encodable, Sendable {
    let role: String?
    let active: Bool?
}

@MainActor
@Observable
public final class SettingsViewModel {
    public enum SubTab: String, CaseIterable {
        case company = "Empresa"
        case whatsapp = "WhatsApp"
        case team = "Equipo"
    }

    public var activeTab: SubTab = .company

    // Company settings form
    public var legalName: String = ""
    public var rut: String = ""
    public var defaultPayrollBank: String = "banco_estado"
    public var payerAccountNumber: String = ""
    public var payrollDelimiter: String = ";"
    public var payrollRutFormat: String = "clean"
    public var initialCashBalanceText: String = "0"
    public var ocThresholdText: String = "2500000"
    public var foodPolicyLimitText: String = "35000"
    public var enforceSegregation: Bool = true

    // WhatsApp live session
    public var waSession: WhatsAppSessionDTO?
    public var qrImage: UIImage?

    // Team RBAC
    public var users: [TeamUserDTO] = []

    public var isLoading: Bool = false
    public var isSaving: Bool = false
    public var errorMessage: String?

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            async let settingsReq: SettingsResponse = appState.apiClient.request("/api/settings")
            async let waReq: WhatsAppSessionResponse? = try? await appState.apiClient.request("/api/whatsapp/session")
            async let usersReq: UsersListResponse? = try? await appState.apiClient.request("/api/users")

            let settings = try await settingsReq.settings
            legalName = settings.legalName
            rut = settings.rut
            defaultPayrollBank = settings.defaultPayrollBank
            payerAccountNumber = settings.payerAccountNumber
            payrollDelimiter = settings.payrollDelimiter
            payrollRutFormat = settings.payrollRutFormat
            initialCashBalanceText = String(settings.initialCashBalance)
            ocThresholdText = String(settings.ocThresholdClp)
            foodPolicyLimitText = String(settings.foodPolicyLimitClp)
            enforceSegregation = settings.enforceSegregation ?? true

            if let wa = await waReq?.session {
                applyWhatsAppSession(wa, appState: appState)
            }
            if let userList = await usersReq?.users {
                users = userList
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func pollWhatsApp(appState: AppState) async {
        while !Task.isCancelled {
            if let res: WhatsAppSessionResponse = try? await appState.apiClient.request("/api/whatsapp/session") {
                applyWhatsAppSession(res.session, appState: appState)
            }
            try? await Task.sleep(for: .seconds(2.5))
        }
    }

    private func applyWhatsAppSession(_ session: WhatsAppSessionDTO, appState: AppState) {
        waSession = session
        appState.waConnected = session.status == "CONNECTED"
        if let dataUrl = session.qrDataUrl,
           let commaIdx = dataUrl.firstIndex(of: ",") {
            let b64 = String(dataUrl[dataUrl.index(after: commaIdx)...])
            if let data = Data(base64Encoded: b64) {
                qrImage = UIImage(data: data)
            } else {
                qrImage = nil
            }
        } else {
            qrImage = nil
        }
    }

    public func saveSettings(appState: AppState) async {
        isSaving = true
        defer { isSaving = false }

        let body = UpdateCompanySettingsBody(
            legalName: legalName.trimmingCharacters(in: .whitespacesAndNewlines),
            rut: rut.trimmingCharacters(in: .whitespacesAndNewlines),
            defaultPayrollBank: defaultPayrollBank,
            payerAccountNumber: payerAccountNumber.trimmingCharacters(in: .whitespacesAndNewlines),
            payrollDelimiter: payrollDelimiter,
            payrollRutFormat: payrollRutFormat,
            initialCashBalance: Int(initialCashBalanceText.filter { $0.isNumber || $0 == "-" }) ?? 0,
            ocThresholdClp: Int(ocThresholdText.filter(\.isNumber)) ?? 2_500_000,
            foodPolicyLimitClp: Int(foodPolicyLimitText.filter(\.isNumber)) ?? 35_000,
            enforceSegregation: enforceSegregation
        )

        do {
            let res: SettingsResponse = try await appState.apiClient.request(
                "/api/settings",
                method: .patch,
                body: body
            )
            appState.ocThresholdClp = res.settings.ocThresholdClp
            appState.showToast("Configuración guardada correctamente")
            appState.triggerRefresh()
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func sendWhatsAppAction(_ action: String, appState: AppState) async {
        do {
            let res: WhatsAppSessionResponse = try await appState.apiClient.request(
                "/api/whatsapp/session",
                method: .post,
                body: WhatsAppActionBody(action: action)
            )
            applyWhatsAppSession(res.session, appState: appState)
            appState.showToast(action == "DISCONNECT" ? "Desvinculación solicitada" : "Registros de WhatsApp limpiados")
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func createUser(
        name: String,
        email: String,
        password: String,
        role: UserRole,
        rut: String,
        appState: AppState
    ) async -> Bool {
        isSaving = true
        defer { isSaving = false }

        do {
            let trimmedRut = rut.trimmingCharacters(in: .whitespacesAndNewlines)
            let _: SingleTeamUserResponse = try await appState.apiClient.request(
                "/api/users",
                method: .post,
                body: CreateTeamUserBody(
                    name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                    email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                    password: password,
                    role: role.rawValue,
                    rut: trimmedRut.isEmpty ? nil : ChileanRut.format(trimmedRut)
                )
            )
            appState.showToast("Miembro agregado al equipo")
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }

    public func updateUser(_ user: TeamUserDTO, role: UserRole? = nil, active: Bool? = nil, appState: AppState) async {
        do {
            let _: SingleTeamUserResponse = try await appState.apiClient.request(
                "/api/users/\(user.id)",
                method: .patch,
                body: PatchTeamUserBody(role: role?.rawValue, active: active)
            )
            appState.showToast("Usuario \(user.name) actualizado")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }
}
