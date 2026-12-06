import Foundation
import KairoDomain
import KairoNetworking
import Observation

public struct SaveAutomationRuleBody: Encodable, Sendable {
    public let name: String
    public let description: String?
    public let icon: ShortcutIcon
    public let color: ShortcutColor
    public let enabled: Bool
    public let triggerType: AutomationTriggerType
    public let triggerConfig: [String: JSONScalar]
    public let conditions: [AutomationConditionBlockDTO]
    public let actions: [AutomationActionBlockDTO]

    public init(
        name: String,
        description: String?,
        icon: ShortcutIcon,
        color: ShortcutColor,
        enabled: Bool,
        triggerType: AutomationTriggerType,
        triggerConfig: [String: JSONScalar],
        conditions: [AutomationConditionBlockDTO],
        actions: [AutomationActionBlockDTO]
    ) {
        self.name = name
        self.description = description
        self.icon = icon
        self.color = color
        self.enabled = enabled
        self.triggerType = triggerType
        self.triggerConfig = triggerConfig
        self.conditions = conditions
        self.actions = actions
    }
}

struct ToggleAutomationBody: Encodable, Sendable {
    let enabled: Bool
}

struct RunAutomationBody: Encodable, Sendable {
    let dryRun: Bool
}

public struct AutomationTemplatePreset: Identifiable, Sendable {
    public let id: String
    public let name: String
    public let description: String
    public let icon: ShortcutIcon
    public let color: ShortcutColor
    public let triggerType: AutomationTriggerType
    public let conditions: [AutomationConditionBlockDTO]
    public let actions: [AutomationActionBlockDTO]
}

@MainActor
@Observable
public final class AutomationsViewModel {
    public enum SubTab: String, CaseIterable {
        case shortcuts = "Mis Atajos"
        case gallery = "Galería"
        case history = "Historial"
    }

    public static let templates: [AutomationTemplatePreset] = [
        AutomationTemplatePreset(
            id: "smart-dunning",
            name: "Cobranza Anti-Papelón con Payku",
            description: "Cobra facturas AR vencidas omitiendo clientes con Netting AP o promesa vigente.",
            icon: .send,
            color: .blue,
            triggerType: .arInvoiceDue,
            conditions: [
                AutomationConditionBlockDTO(type: .excludeNetting),
                AutomationConditionBlockDTO(type: .excludePromised),
            ],
            actions: [
                AutomationActionBlockDTO(type: .generatePaykuLink),
                AutomationActionBlockDTO(type: .sendCollectionReminder),
            ]
        ),
        AutomationTemplatePreset(
            id: "pre-payroll-croma",
            name: "Vigía Pre-Nómina Escudo Croma",
            description: "Audita proveedores con riesgo alto antes de liberar pagos masivos.",
            icon: .shield,
            color: .rose,
            triggerType: .prePayrollCheck,
            conditions: [
                AutomationConditionBlockDTO(type: .cromaRiskIs, config: ["riskLevel": .string("HIGH")]),
            ],
            actions: [
                AutomationActionBlockDTO(type: .runCromaVerification),
                AutomationActionBlockDTO(type: .flagOrBlockDocument),
            ]
        ),
        AutomationTemplatePreset(
            id: "fund-closing",
            name: "Recordatorio Cierre de Fondos",
            description: "Envía recordatorio y enlace firmado a responsables de fondos próximos a vencer.",
            icon: .bell,
            color: .amber,
            triggerType: .fundClosingSoon,
            conditions: [],
            actions: [
                AutomationActionBlockDTO(type: .sendFundPortalReminder),
            ]
        ),
        AutomationTemplatePreset(
            id: "missing-po",
            name: "Control Three-Way Matching sin OC",
            description: "Detecta facturas AP sobre $2.500.000 sin Orden de Compra registrada.",
            icon: .fileCheck,
            color: .emerald,
            triggerType: .apInvoiceReceived,
            conditions: [
                AutomationConditionBlockDTO(type: .hasNoPO),
                AutomationConditionBlockDTO(type: .minAmount, config: ["amount": .int(2_500_000)]),
            ],
            actions: [
                AutomationActionBlockDTO(type: .flagOrBlockDocument),
                AutomationActionBlockDTO(type: .createAuditAlert),
            ]
        ),
    ]

    public var activeTab: SubTab = .shortcuts
    public var rules: [AutomationShortcutDTO] = []
    public var recentRuns: [AutomationRecentRunDTO] = []
    public var lastRunResult: RunExecutionResultDTO?
    public var runningRuleId: String?

    public var isLoading: Bool = false
    public var isBusy: Bool = false
    public var errorMessage: String?

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            let res: AutomationRulesResponse = try await appState.apiClient.request("/api/automations/rules")
            rules = res.rules
            recentRuns = res.recentRuns ?? []
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func toggleEnabled(_ rule: AutomationShortcutDTO, appState: AppState) async {
        do {
            let _: SingleAutomationRuleResponse = try await appState.apiClient.request(
                "/api/automations/rules/\(rule.id)",
                method: .patch,
                body: ToggleAutomationBody(enabled: !rule.enabled)
            )
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func deleteRule(_ rule: AutomationShortcutDTO, appState: AppState) async {
        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/automations/rules/\(rule.id)",
                method: .delete
            )
            appState.showToast("Atajo \"\(rule.name)\" eliminado")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func runRule(_ rule: AutomationShortcutDTO, dryRun: Bool, appState: AppState) async -> RunExecutionResultDTO? {
        runningRuleId = rule.id
        defer { runningRuleId = nil }

        do {
            let res: AutomationRuleRunResponse = try await appState.apiClient.request(
                "/api/automations/rules/\(rule.id)/run",
                method: .post,
                body: RunAutomationBody(dryRun: dryRun)
            )
            lastRunResult = res.result
            appState.showToast(
                dryRun
                    ? "Prueba en seco: \(res.result.matchedCount) coincidencia(s)"
                    : "Atajo ejecutado: \(res.result.summary)"
            )
            if !dryRun {
                appState.triggerRefresh()
                await load(appState: appState)
            }
            return res.result
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return nil
        }
    }

    public func saveRule(
        existingId: String?,
        body: SaveAutomationRuleBody,
        appState: AppState
    ) async -> AutomationShortcutDTO? {
        isBusy = true
        defer { isBusy = false }

        do {
            let res: SingleAutomationRuleResponse
            if let existingId {
                res = try await appState.apiClient.request(
                    "/api/automations/rules/\(existingId)",
                    method: .patch,
                    body: body
                )
            } else {
                res = try await appState.apiClient.request(
                    "/api/automations/rules",
                    method: .post,
                    body: body
                )
            }
            appState.showToast(existingId == nil ? "Atajo \"\(res.rule.name)\" creado" : "Atajo actualizado")
            await load(appState: appState)
            return res.rule
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return nil
        }
    }

    public func installTemplate(_ preset: AutomationTemplatePreset, appState: AppState) async {
        let body = SaveAutomationRuleBody(
            name: preset.name,
            description: preset.description,
            icon: preset.icon,
            color: preset.color,
            enabled: true,
            triggerType: preset.triggerType,
            triggerConfig: [:],
            conditions: preset.conditions,
            actions: preset.actions
        )
        if await saveRule(existingId: nil, body: body, appState: appState) != nil {
            activeTab = .shortcuts
        }
    }
}
