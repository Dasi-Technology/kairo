import Foundation
import KairoDomain
import KairoNetworking
import Observation

// MARK: - Receivables Request Payloads

struct CreateArInvoiceBody: Encodable, Sendable {
    let action = "CREATE_INVOICE"
    let rut: String
    let customerName: String
    let contactEmail: String?
    let folio: String?
    let totalAmount: Int
    let dueDate: String
}

struct SendArReminderBody: Encodable, Sendable {
    let action = "SEND_REMINDER"
    let documentId: String
}

struct PromiseToPayBody: Encodable, Sendable {
    let action = "PROMISE_TO_PAY"
    let documentId: String
    let promisedPayDate: String
    let notes: String?
}

struct RegisterArPaymentBody: Encodable, Sendable {
    let action = "REGISTER_PAYMENT"
    let documentId: String
    let amount: Int
    let notes: String?
}

struct RunSmartDunningBody: Encodable, Sendable {
    let action = "RUN_SMART_DUNNING"
    let generatePaykuLinks: Bool
}

struct CreatePaykuCheckoutBody: Encodable, Sendable {
    let documentId: String
    let amount: Int
    let mobileReturnUrl: String
}

public struct ActivePaykuCheckout: Identifiable, Sendable {
    public var id: String { paymentId }
    public let customerName: String
    public let folio: String
    public let amount: Int
    public let paymentId: String
    public let orderId: String
    public let paymentUrl: String
    public let reminderMessage: String
}

public struct ReminderPreviewPayload: Identifiable, Sendable {
    public let id = UUID()
    public let customerName: String
    public let message: String
}

@MainActor
@Observable
public final class ReceivablesViewModel {
    public enum StatusFilter: String, CaseIterable {
        case open = "Abiertas"
        case overdue = "Vencidas"
        case paid = "Pagadas"
        case all = "Todas"
    }

    public var summary: ReceivablesSummaryDTO?
    public var dunningPlan: DunningPlanDTO?
    public var dunningResult: SmartDunningRunResponse?

    public var statusFilter: StatusFilter = .open
    public var selectedAgingBucket: String? // "CURRENT" | "1_30" | "31_60" | "60_PLUS"
    public var searchQuery: String = ""
    public var autoGeneratePaykuInDunning: Bool = true

    public var isLoading: Bool = false
    public var isBusy: Bool = false
    public var isRunningDunning: Bool = false
    public var isSyncingPayku: Bool = false
    public var paykuLoadingDocId: String?
    public var errorMessage: String?

    public var activeCheckout: ActivePaykuCheckout?
    public var reminderPreview: ReminderPreviewPayload?

    // MARK: - Filtered Items

    public var filteredItems: [ArItemDTO] {
        guard let items = summary?.items else { return [] }
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        return items.filter { item in
            switch statusFilter {
            case .open:
                if item.status == "PAID" || item.remainingAmount <= 0 { return false }
            case .overdue:
                if item.status == "PAID" || item.daysOverdue <= 0 { return false }
            case .paid:
                if item.status != "PAID" && item.remainingAmount > 0 { return false }
            case .all:
                break
            }

            if let bucket = selectedAgingBucket {
                if item.agingBucket != bucket { return false }
            }

            guard !q.isEmpty else { return true }
            let hay = "\(item.counterparty.name) \(item.counterparty.rut) \(item.folio ?? "")".lowercased()
            return hay.contains(q)
        }
    }

    // MARK: - Networking

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            async let recReq: ReceivablesResponse = appState.apiClient.request("/api/receivables")
            async let autoReq: AutomationsOverviewResponse? = try? await appState.apiClient.request("/api/automations")

            let recRes = try await recReq
            summary = recRes.summary
            if let plan = await autoReq?.dunningPlan {
                dunningPlan = plan
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func runSmartDunning(appState: AppState) async {
        isRunningDunning = true
        defer { isRunningDunning = false }

        do {
            let res: SmartDunningRunResponse = try await appState.apiClient.request(
                "/api/automations",
                method: .post,
                body: RunSmartDunningBody(generatePaykuLinks: autoGeneratePaykuInDunning)
            )
            dunningResult = res
            appState.showToast(
                "Cobranza inteligente: \(res.summary.sentCount) enviada(s), \(res.summary.pausedCount) pausada(s)."
            )
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func generatePaykuCheckout(for item: ArItemDTO, appState: AppState) async {
        paykuLoadingDocId = item.id
        defer { paykuLoadingDocId = nil }

        do {
            let body = CreatePaykuCheckoutBody(
                documentId: item.id,
                amount: item.remainingAmount,
                mobileReturnUrl: "kairo://payku/return"
            )
            let res: PaykuCheckoutResponse = try await appState.apiClient.request(
                "/api/payku/checkout",
                method: .post,
                body: body
            )
            activeCheckout = ActivePaykuCheckout(
                customerName: item.counterparty.name,
                folio: item.folio ?? "S/N",
                amount: res.payment.amount,
                paymentId: res.payment.id,
                orderId: res.payment.orderId,
                paymentUrl: res.paymentUrl,
                reminderMessage: res.reminderMessage
            )
            appState.showToast("Link de cobro Payku generado")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func syncPayku(paymentId: String? = nil, orderId: String? = nil, appState: AppState) async {
        isSyncingPayku = true
        defer { isSyncingPayku = false }

        do {
            let res: PaykuSyncResponse = try await appState.apiClient.request(
                "/api/payku/sync",
                method: .post,
                body: PaykuSyncRequestBody(paymentId: paymentId, orderId: orderId)
            )
            if res.settled > 0 {
                appState.showToast("¡Pago Payku confirmado! Factura conciliada y contabilizada.")
            } else {
                appState.showToast("Payku verificado (\(res.checked) operación(es)).")
            }
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func sendReminder(for item: ArItemDTO, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        do {
            let res: ReceivablesReminderResponse = try await appState.apiClient.request(
                "/api/receivables",
                method: .post,
                body: SendArReminderBody(documentId: item.id)
            )
            reminderPreview = ReminderPreviewPayload(
                customerName: item.counterparty.name,
                message: res.message
            )
            appState.showToast("Recordatorio de cobranza registrado")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func recordPromise(
        for item: ArItemDTO,
        date: Date,
        notes: String,
        appState: AppState
    ) async -> Bool {
        isBusy = true
        defer { isBusy = false }

        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"

        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/receivables",
                method: .post,
                body: PromiseToPayBody(
                    documentId: item.id,
                    promisedPayDate: formatter.string(from: date),
                    notes: notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : notes
                )
            )
            appState.showToast("Promesa de pago registrada")
            appState.triggerRefresh()
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }

    public func registerPayment(
        for item: ArItemDTO,
        amount: Int,
        notes: String,
        appState: AppState
    ) async -> Bool {
        isBusy = true
        defer { isBusy = false }

        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/receivables",
                method: .post,
                body: RegisterArPaymentBody(
                    documentId: item.id,
                    amount: amount,
                    notes: notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : notes
                )
            )
            appState.showToast("Abono de \(CLPFormatter.formatCLP(amount)) registrado")
            appState.triggerRefresh()
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }

    public func createInvoice(
        rut: String,
        customerName: String,
        contactEmail: String,
        folio: String,
        totalAmount: Int,
        dueDate: Date,
        appState: AppState
    ) async -> Bool {
        isBusy = true
        defer { isBusy = false }

        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"

        do {
            let _: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/receivables",
                method: .post,
                body: CreateArInvoiceBody(
                    rut: ChileanRut.format(rut),
                    customerName: customerName.trimmingCharacters(in: .whitespacesAndNewlines),
                    contactEmail: contactEmail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : contactEmail,
                    folio: folio.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : folio,
                    totalAmount: totalAmount,
                    dueDate: formatter.string(from: dueDate)
                )
            )
            appState.showToast("Factura de venta emitida correctamente")
            appState.triggerRefresh()
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }
}
