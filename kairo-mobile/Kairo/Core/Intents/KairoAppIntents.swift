import AppIntents
import Foundation
import KairoDomain
import KairoNetworking

// MARK: - 1. Open Field Portal ("Rendir boleta en Kairo")

struct RendirBoletaIntent: AppIntent {
    static let title: LocalizedStringResource = "Rendir boleta en Kairo"
    static let description = IntentDescription("Abre el Portal de Rendiciones (Modo Terreno) para escanear una boleta con cámara y Gemini OCR.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        NotificationCenter.default.post(name: .kairoOpenFieldPortalShortcut, object: nil)
        return .result(dialog: "Abriendo el Portal de Rendiciones de Kairo.")
    }
}

// MARK: - 2. Check Pending Treasury Summary ("Ver pendientes de Kairo")

struct VerPendientesIntent: AppIntent {
    static let title: LocalizedStringResource = "Ver pendientes de Kairo"
    static let description = IntentDescription("Consulta tu caja disponible, alertas bloqueadas y excepciones pendientes en tesorería.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = makeConfiguredClient()
        if await client.currentToken() != nil,
           let inbox: InboxResponse = try? await client.request("/api/inbox") {
            let cash = CLPFormatter.formatCLP(inbox.kpis.availableCash)
            let pending = inbox.kpis.pendingExceptionsCount
            let blocked = CLPFormatter.formatCLP(inbox.kpis.blockedRiskTotal)
            let summary = "Tienes \(cash) de caja disponible, \(pending) excepción(es) pendiente(s) y \(blocked) bloqueados por riesgo."
            return .result(dialog: IntentDialog(stringLiteral: summary))
        }

        if let snapshot = KairoSharedStore.loadSnapshot() {
            let cash = snapshot.isBalanceHidden ? "saldo oculto" : CLPFormatter.formatCLP(snapshot.availableCash)
            let summary = "\(snapshot.companyName): \(cash) y \(snapshot.pendingExceptionsCount) pendiente(s) en bandeja."
            return .result(dialog: IntentDialog(stringLiteral: summary))
        }

        return .result(dialog: "Inicia sesión en Kairo para consultar tus pendientes de tesorería.")
    }
}

// MARK: - 3. Live Escudo Croma Supplier Audit ("Auditar proveedor en Kairo")

struct AuditarProveedorIntent: AppIntent {
    static let title: LocalizedStringResource = "Auditar proveedor en Kairo"
    static let description = IntentDescription("Valida un RUT chileno y consulta su nivel de riesgo en SII, CMF y PJUD con Escudo Croma.")

    @Parameter(title: "RUT del proveedor", requestValueDialog: "¿Qué RUT chileno deseas auditar en Escudo Croma?")
    var rut: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let check = ChileanRut.validateMod11(rut)
        guard check.valid else {
            return .result(dialog: IntentDialog(stringLiteral: check.reason ?? "El RUT ingresado no es válido según Módulo 11."))
        }

        let client = makeConfiguredClient()
        guard await client.currentToken() != nil else {
            return .result(dialog: "Debes iniciar sesión en Kairo antes de ejecutar auditorías Croma.")
        }

        struct AuditBody: Encodable, Sendable {
            let rut: String
        }

        do {
            let res: SingleSupplierResponse = try await client.request(
                "/api/suppliers",
                method: .post,
                body: AuditBody(rut: check.formatted)
            )
            let scoreText = res.report?.riskScore.map { " (score \($0)/100)" } ?? ""
            let msg = "\(res.supplier.name) (\(res.supplier.rut)) tiene riesgo \(res.supplier.cromaRiskLevel ?? "evaluado")\(scoreText)."
            return .result(dialog: IntentDialog(stringLiteral: msg))
        } catch {
            return .result(dialog: IntentDialog(stringLiteral: "No se pudo completar la auditoría: \(error.localizedDescription)"))
        }
    }
}

// MARK: - 4. Saved Kairo Automations Entity + Runner ("Ejecutar atajo en Kairo")

struct KairoAutomationEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Atajo de Kairo")
    static let defaultQuery = KairoAutomationEntityQuery()

    let id: String
    let name: String
    let triggerSummary: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(
            title: LocalizedStringResource(stringLiteral: name),
            subtitle: LocalizedStringResource(stringLiteral: triggerSummary)
        )
    }
}

struct KairoAutomationEntityQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [KairoAutomationEntity] {
        let all = try await suggestedEntities()
        let set = Set(identifiers)
        return all.filter { set.contains($0.id) }
    }

    func suggestedEntities() async throws -> [KairoAutomationEntity] {
        let client = makeConfiguredClient()
        guard await client.currentToken() != nil,
              let res: AutomationRulesResponse = try? await client.request("/api/automations/rules") else {
            return []
        }
        return res.rules.map {
            KairoAutomationEntity(
                id: $0.id,
                name: $0.name,
                triggerSummary: $0.triggerType.shortLabel
            )
        }
    }
}

struct EjecutarAtajoKairoIntent: AppIntent {
    static let title: LocalizedStringResource = "Ejecutar atajo de Kairo"
    static let description = IntentDescription("Ejecuta una automatización guardada en Kairo (por ejemplo Cobranza Anti-Papelón o Vigía Pre-Nómina).")

    @Parameter(title: "Atajo de Kairo")
    var shortcut: KairoAutomationEntity

    @Parameter(title: "Solo prueba en seco (Dry Run)", default: false)
    var dryRun: Bool

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = makeConfiguredClient()
        guard await client.currentToken() != nil else {
            return .result(dialog: "Inicia sesión en Kairo para ejecutar tus atajos.")
        }

        struct RunBody: Encodable, Sendable {
            let dryRun: Bool
        }

        do {
            let res: AutomationRuleRunResponse = try await client.request(
                "/api/automations/rules/\(shortcut.id)/run",
                method: .post,
                body: RunBody(dryRun: dryRun)
            )
            let prefix = dryRun ? "Prueba en seco de" : "Ejecutado"
            return .result(dialog: IntentDialog(stringLiteral: "\(prefix) \(res.result.ruleName): \(res.result.summary)"))
        } catch {
            return .result(dialog: IntentDialog(stringLiteral: "Error ejecutando el atajo: \(error.localizedDescription)"))
        }
    }
}

// MARK: - App Shortcuts Provider (Siri, Spotlight & iPhone Action Button)

struct KairoAppShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor { .blue }

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: RendirBoletaIntent(),
            phrases: [
                "Rendir boleta en \(.applicationName)",
                "Escanear boleta en \(.applicationName)",
                "Abrir modo terreno en \(.applicationName)",
            ],
            shortTitle: "Rendir boleta",
            systemImageName: "camera.viewfinder"
        )

        AppShortcut(
            intent: VerPendientesIntent(),
            phrases: [
                "Ver pendientes de \(.applicationName)",
                "Cómo está mi caja en \(.applicationName)",
                "Resumen de tesorería en \(.applicationName)",
            ],
            shortTitle: "Ver pendientes",
            systemImageName: "tray.full.fill"
        )

        AppShortcut(
            intent: AuditarProveedorIntent(),
            phrases: [
                "Auditar proveedor en \(.applicationName)",
                "Consultar Escudo Croma en \(.applicationName)",
            ],
            shortTitle: "Auditar proveedor",
            systemImageName: "shield.checkered"
        )

        AppShortcut(
            intent: EjecutarAtajoKairoIntent(),
            phrases: [
                "Ejecutar atajo en \(.applicationName)",
                "Correr automatización en \(.applicationName)",
            ],
            shortTitle: "Ejecutar atajo",
            systemImageName: "bolt.fill"
        )
    }
}

extension Notification.Name {
    static let kairoOpenFieldPortalShortcut = Notification.Name("kairo.shortcut.openFieldPortal")
}

private func makeConfiguredClient() -> APIClient {
    let saved = UserDefaults.standard.string(forKey: "kairo.server-url")
        ?? ServerConfiguration.defaultBaseURL
    return APIClient(configuration: ServerConfiguration(baseURLString: saved))
}
