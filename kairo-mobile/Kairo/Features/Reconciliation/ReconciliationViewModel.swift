import Foundation
import KairoDomain
import KairoNetworking
import Observation

// MARK: - Reconciliation API Request Payloads

struct RecRunAutoBody: Encodable, Sendable {
    let action = "RUN_AUTO"
    let bankAccountId: String?
    let periodKey: String?
}

struct RecSuggestionItemPayload: Encodable, Sendable {
    let bankTransactionId: String
    let documentIds: [String]
    let level: Int
    let confidence: Double
    let reason: String
}

struct RecApproveSuggestionsBody: Encodable, Sendable {
    let action = "APPROVE_SUGGESTIONS"
    let items: [RecSuggestionItemPayload]
}

struct RecAllocationPayload: Encodable, Sendable {
    let documentId: String
    let amount: Int
}

struct RecLearnRulePayload: Encodable, Sendable {
    let pattern: String
    let counterpartyRut: String
    let description: String
}

struct RecConfirmMatchBody: Encodable, Sendable {
    let action = "CONFIRM_MATCH"
    let bankTransactionIds: [String]
    let documentIds: [String]
    let allocations: [RecAllocationPayload]
    let level: Int
    let confidence: Double
    let reason: String
    let adjustmentAmount: Int
    let adjustmentReason: String?
    let note: String?
    let learnRule: RecLearnRulePayload?
}

struct RecUnmatchBody: Encodable, Sendable {
    let action = "UNMATCH"
    let bankTransactionId: String
    let reason: String?
}

struct RecExecuteNettingBody: Encodable, Sendable {
    let action = "EXECUTE_NETTING"
    let apDocIds: [String]
    let arDocIds: [String]
    let counterpartyName: String
    let cashSaved: Int
}

struct RecClassifyBody: Encodable, Sendable {
    let action: String // CLASSIFY_EXPENSE | CLASSIFY_INCOME
    let bankTransactionId: String
    let category: String
    let note: String
}

struct RecSelfTransferBody: Encodable, Sendable {
    let action = "MARK_SELF_TRANSFER"
    let bankTransactionId: String
    let note: String
}

struct RecDeleteRuleBody: Encodable, Sendable {
    let action = "DELETE_RULE"
    let ruleId: String
}

struct RecUpdateRuleBody: Encodable, Sendable {
    let action = "UPDATE_RULE"
    let ruleId: String
    let pattern: String
    let description: String
}

struct RecPeriodBalanceBody: Encodable, Sendable {
    let action = "UPDATE_PERIOD_BALANCE"
    let bankAccountId: String
    let periodKey: String
    let statementBalance: Int
}

struct RecPeriodStateBody: Encodable, Sendable {
    let action: String // CLOSE_PERIOD | REOPEN_PERIOD
    let bankAccountId: String
    let periodKey: String
    let notes: String?
}

struct RecAssistBody: Encodable, Sendable {
    let bankTransactionId: String
}

struct RecPreviewStatementBody: Encodable, Sendable {
    let action = "PREVIEW_RAW_CSV"
    let csvText: String?
    let fileBase64: String?
    let fileName: String
    let bankAccountId: String?
    let bankStrategyId: String?
}

struct RecUploadRowPayload: Encodable, Sendable {
    let date: String
    let description: String
    let amount: Int
    let isSelfTransfer: Bool
}

struct RecUploadStatementBody: Encodable, Sendable {
    let action = "UPLOAD_RAW_CSV"
    let parsedRows: [RecUploadRowPayload]
    let statementMeta: StatementMetadataDTO?
    let bankAccountId: String?
    let skipDuplicates: Bool
    let replaceExisting: Bool
}

// MARK: - ViewModel

@MainActor
@Observable
public final class ReconciliationViewModel {
    public enum ListTab: String, CaseIterable {
        case pending = "Por conciliar"
        case matched = "Conciliados"
    }

    public enum DirectionFilter: String, CaseIterable {
        case all = "Todos"
        case credits = "Abonos"
        case debits = "Cargos"
        case suggested = "Sugeridos"
    }

    public enum SortOrder: String, CaseIterable {
        case newest = "Más recientes"
        case oldest = "Más antiguos"
        case largest = "Mayor monto"
    }

    public enum MatchMode: String, CaseIterable {
        case invoices = "Facturas"
        case expense = "Gasto sin factura"
        case income = "Ingreso sin factura"
        case selfTransfer = "Traspaso propio"
    }

    public static let adjustmentReasons: [String] = [
        "Comisión bancaria",
        "Diferencia de cambio / UF",
        "Descuento pronto pago",
        "Redondeo / Ajuste menor",
        "Retención / Impuesto",
    ]

    public static let expenseCategories: [String] = [
        "Comisiones Bancarias",
        "Intereses y Mantención",
        "Impuestos / F29",
        "Remuneraciones / Previred",
        "Servicios Básicos",
        "Gastos Generales",
    ]

    public static let incomeCategories: [String] = [
        "Intereses Ganados",
        "Devolución / Reembolso",
        "Aporte de Capital",
        "Otros Ingresos",
    ]

    // Raw server payload
    public var bankAccounts: [BankAccountDTO] = []
    public var periods: [ReconciliationPeriodDTO] = []
    public var transactions: [BankTransactionDTO] = []
    public var documents: [ReconciliationDocDTO] = []
    public var memoryRules: [AgentMemoryRuleDTO] = []
    public var proposals: [ReconciliationProposalDTO] = []
    public var netting: [NettingSummaryDTO] = []
    public var activeUserName: String = "Tesorería"

    // Context & filters
    public var selectedAccountId: String = "ALL"
    public var selectedPeriodKey: String = "ALL"
    public var activeTab: ListTab = .pending
    public var searchQuery: String = ""
    public var directionFilter: DirectionFilter = .all
    public var sortOrder: SortOrder = .newest
    public var hideSelfTransfers: Bool = false

    // Selection & Matcher State (supports 1:1, 1:N, N:1)
    public var selectedTxIds: [String] = []
    public var matchMode: MatchMode = .invoices
    public var docSearchQuery: String = ""
    public var selectedDocIds: Set<String> = []
    public var allocations: [String: Int] = [:]
    public var adjustmentReason: String = ""
    public var matchNote: String = ""
    public var classifyCategory: String = "Comisiones Bancarias"
    public var shouldLearnRule: Bool = false
    public var learnRulePattern: String = ""

    // Gemini AI Assist (with clean Task cancellation)
    public var aiSuggestion: ReconciliationAssistSuggestionDTO?
    public var isLoadingAiAssist: Bool = false
    private var aiAssistTask: Task<Void, Never>?

    // Loading & feedback
    public var isLoading: Bool = false
    public var isBusy: Bool = false
    public var errorMessage: String?

    // MARK: - Derived Context & Balance Cuadratura

    public var availablePeriodKeys: [String] {
        var keys = Set(periods.map(\.periodKey))
        for tx in transactions {
            let pk = String(tx.date.prefix(7))
            if pk.count == 7 { keys.insert(pk) }
        }
        return keys.sorted(by: >)
    }

    public var activePeriodRecord: ReconciliationPeriodDTO? {
        guard selectedAccountId != "ALL", selectedPeriodKey != "ALL" else { return nil }
        return periods.first {
            $0.bankAccountId == selectedAccountId && $0.periodKey == selectedPeriodKey
        }
    }

    public var isCurrentPeriodClosed: Bool {
        activePeriodRecord?.status == "CLOSED"
    }

    public var scopedTransactions: [BankTransactionDTO] {
        transactions.filter { tx in
            if selectedAccountId != "ALL" && tx.bankAccountId != selectedAccountId {
                return false
            }
            if selectedPeriodKey != "ALL" && String(tx.date.prefix(7)) != selectedPeriodKey {
                return false
            }
            if hideSelfTransfers && tx.txType == "SELF_TRANSFER" {
                return false
            }
            return true
        }
    }

    public var openingBalanceClp: Int {
        if selectedAccountId == "ALL" {
            return bankAccounts.reduce(0) { $0 + $1.openingBalance }
        }
        return bankAccounts.first(where: { $0.id == selectedAccountId })?.openingBalance ?? 0
    }

    public var totalCreditsClp: Int {
        scopedTransactions.filter { $0.amount > 0 }.reduce(0) { $0 + $1.amount }
    }

    public var totalDebitsClp: Int {
        scopedTransactions.filter { $0.amount < 0 }.reduce(0) { $0 + abs($1.amount) }
    }

    public var bookBalanceClp: Int {
        openingBalanceClp + totalCreditsClp - totalDebitsClp
    }

    public var statementBalanceClp: Int? {
        if let periodBal = activePeriodRecord?.statementBalance {
            return periodBal
        }
        if selectedAccountId != "ALL" {
            return bankAccounts.first(where: { $0.id == selectedAccountId })?.statementEndingBalance
        }
        let known = bankAccounts.compactMap(\.statementEndingBalance)
        guard !known.isEmpty else { return nil }
        return known.reduce(0, +)
    }

    public var balanceDiffClp: Int? {
        guard let stmt = statementBalanceClp else { return nil }
        return bookBalanceClp - stmt
    }

    public var matchedCount: Int {
        scopedTransactions.filter { $0.status == "MATCHED" }.count
    }

    public var pendingCount: Int {
        scopedTransactions.filter { $0.status != "MATCHED" }.count
    }

    public var reconciliationProgress: Double {
        let total = scopedTransactions.count
        guard total > 0 else { return 1.0 }
        return Double(matchedCount) / Double(total)
    }

    public var filteredTransactions: [BankTransactionDTO] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        let base = scopedTransactions.filter { tx in
            let isMatched = tx.status == "MATCHED"
            if activeTab == .pending && isMatched { return false }
            if activeTab == .matched && !isMatched { return false }

            switch directionFilter {
            case .all: break
            case .credits: if tx.amount <= 0 { return false }
            case .debits: if tx.amount >= 0 { return false }
            case .suggested:
                if tx.status != "SUGGESTED" && proposal(for: tx.id) == nil { return false }
            }

            guard !q.isEmpty else { return true }
            let matchNames = tx.matches.map(\.document.counterparty.name).joined(separator: " ")
            let text = "\(tx.description) \(tx.notes ?? "") \(matchNames) \(tx.amount)".lowercased()
            return text.contains(q)
        }

        switch sortOrder {
        case .newest:
            return base.sorted { $0.date > $1.date }
        case .oldest:
            return base.sorted { $0.date < $1.date }
        case .largest:
            return base.sorted { abs($0.amount) > abs($1.amount) }
        }
    }

    public var pendingProposals: [ReconciliationProposalDTO] {
        let scopedIds = Set(scopedTransactions.filter { $0.status != "MATCHED" }.map(\.id))
        return proposals.filter { scopedIds.contains($0.bankTransactionId) }
    }

    public func proposal(for txId: String) -> ReconciliationProposalDTO? {
        proposals.first { $0.bankTransactionId == txId }
    }

    // MARK: - Selection & Matcher Computations

    public var selectedTransactions: [BankTransactionDTO] {
        let map = Dictionary(uniqueKeysWithValues: transactions.map { ($0.id, $0) })
        return selectedTxIds.compactMap { map[$0] }
    }

    public var primarySelectedTransaction: BankTransactionDTO? {
        selectedTransactions.first
    }

    public var selectedIsCredit: Bool {
        (primarySelectedTransaction?.amount ?? 0) > 0
    }

    public var selectedBankAbsTotal: Int {
        selectedTransactions.reduce(0) { $0 + abs($1.amount) }
    }

    public var eligibleDocumentsForSelection: [ReconciliationDocDTO] {
        guard !selectedTransactions.isEmpty else { return [] }
        let isCredit = selectedIsCredit
        let q = docSearchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        return documents.filter { doc in
            guard doc.remainingAmount > 0,
                  doc.status != "PAID",
                  doc.status != "BLOCKED",
                  doc.status != "REJECTED",
                  (doc.duplicateStatus ?? "NONE") == "NONE" else {
                return false
            }
            if isCredit {
                guard doc.direction == "AR" else { return false }
            } else {
                guard doc.direction == "AP" || doc.direction == "EXPENSE" else { return false }
            }
            guard !q.isEmpty else { return true }
            let hay = "\(doc.counterparty.name) \(doc.counterparty.rut) \(doc.folio ?? "") \(doc.remainingAmount)".lowercased()
            return hay.contains(q)
        }
    }

    public var selectedDocuments: [ReconciliationDocDTO] {
        documents.filter { selectedDocIds.contains($0.id) }
    }

    public var allocatedDocsSum: Int {
        selectedDocuments.reduce(0) { sum, doc in
            sum + (allocations[doc.id] ?? doc.remainingAmount)
        }
    }

    public var matchDifferenceClp: Int {
        selectedBankAbsTotal - allocatedDocsSum
    }

    public var canConfirmCurrentMode: Bool {
        guard !selectedTransactions.isEmpty, !isBusy, !isCurrentPeriodClosed else { return false }
        switch matchMode {
        case .invoices:
            return !selectedDocIds.isEmpty && allocatedDocsSum > 0
        case .expense:
            return selectedTransactions.count == 1 && !selectedIsCredit
        case .income:
            return selectedTransactions.count == 1 && selectedIsCredit
        case .selfTransfer:
            return selectedTransactions.count == 1
        }
    }

    // MARK: - Selection Actions

    public func selectSingleTransaction(_ tx: BankTransactionDTO) {
        aiAssistTask?.cancel()
        aiSuggestion = nil
        isLoadingAiAssist = false

        selectedTxIds = [tx.id]
        resetMatcherInputs(for: tx)

        if let p = proposal(for: tx.id) {
            selectedDocIds = Set(p.documentIds)
            for id in p.documentIds {
                if let doc = documents.first(where: { $0.id == id }) {
                    allocations[id] = doc.remainingAmount
                }
            }
        }
    }

    public func toggleMultiSelectTransaction(_ tx: BankTransactionDTO, appState: AppState) {
        if let idx = selectedTxIds.firstIndex(of: tx.id) {
            selectedTxIds.remove(at: idx)
            if selectedTxIds.isEmpty {
                clearSelection()
            }
            return
        }

        if let first = primarySelectedTransaction {
            let firstIsCredit = first.amount > 0
            if (tx.amount > 0) != firstIsCredit {
                appState.showToast("No puedes mezclar abonos y cargos en un cruce N:1.", isError: true)
                return
            }
            selectedTxIds.append(tx.id)
            matchMode = .invoices
        } else {
            selectSingleTransaction(tx)
        }
    }

    public func clearSelection() {
        aiAssistTask?.cancel()
        aiSuggestion = nil
        isLoadingAiAssist = false
        selectedTxIds = []
        selectedDocIds = []
        allocations = [:]
        adjustmentReason = ""
        matchNote = ""
        shouldLearnRule = false
        learnRulePattern = ""
    }

    private func resetMatcherInputs(for tx: BankTransactionDTO) {
        matchMode = .invoices
        selectedDocIds = []
        allocations = [:]
        adjustmentReason = ""
        matchNote = ""
        classifyCategory = tx.amount > 0 ? Self.incomeCategories[0] : Self.expenseCategories[0]
        shouldLearnRule = false
        learnRulePattern = Self.suggestPattern(from: tx.description)
    }

    public func toggleDocumentSelection(_ doc: ReconciliationDocDTO) {
        if selectedDocIds.contains(doc.id) {
            selectedDocIds.remove(doc.id)
            allocations.removeValue(forKey: doc.id)
        } else {
            selectedDocIds.insert(doc.id)
            allocations[doc.id] = doc.remainingAmount
        }
    }

    public func updateAllocation(for doc: ReconciliationDocDTO, amount: Int) {
        let clamped = min(max(0, amount), doc.remainingAmount)
        allocations[doc.id] = clamped
    }

    public static func suggestPattern(from description: String) -> String {
        let words = description
            .replacingOccurrences(of: "TRASPASO", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "TEF", with: "", options: .caseInsensitive)
            .split(whereSeparator: { $0.isWhitespace || $0 == "/" || $0 == "-" })
            .map(String.init)
            .filter { $0.count >= 4 }
        return words.prefix(2).joined(separator: " ")
    }

    // MARK: - Networking

    public func load(appState: AppState) async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }

        do {
            let res: ReconciliationResponse = try await appState.apiClient.request("/api/reconciliation")
            bankAccounts = res.bankAccounts
            periods = res.periods
            transactions = res.transactions
            documents = res.documents
            memoryRules = res.memoryRules
            proposals = res.proposals
            netting = res.netting
            if let user = res.activeUserName, !user.isEmpty {
                activeUserName = user
            }

            // Keep selection valid after reload
            let pendingIds = Set(transactions.filter { $0.status != "MATCHED" }.map(\.id))
            selectedTxIds = selectedTxIds.filter { pendingIds.contains($0) }
            if selectedTxIds.isEmpty {
                selectedDocIds = []
                allocations = [:]
                aiSuggestion = nil
            }
        } catch APIError.unauthorized {
            await appState.logout()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func runAutoReconcile(appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        do {
            let res: ReconciliationRunAutoResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecRunAutoBody(
                    bankAccountId: selectedAccountId == "ALL" ? nil : selectedAccountId,
                    periodKey: selectedPeriodKey == "ALL" ? nil : selectedPeriodKey
                )
            )
            appState.showToast("Motor automático: \(res.autoMatched) conciliado(s) y \(res.suggestedCount) sugerido(s).")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func approveSuggestions(_ items: [ReconciliationProposalDTO], appState: AppState) async {
        guard !items.isEmpty else { return }
        isBusy = true
        defer { isBusy = false }

        do {
            let payload = items.map {
                RecSuggestionItemPayload(
                    bankTransactionId: $0.bankTransactionId,
                    documentIds: $0.documentIds,
                    level: $0.level,
                    confidence: $0.confidence,
                    reason: $0.reason
                )
            }
            let res: ReconciliationApproveSuggestionsResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecApproveSuggestionsBody(items: payload)
            )
            appState.showToast("\(res.approved) sugerencia(s) conciliada(s) en lote.")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func confirmCurrentMode(appState: AppState) async -> Bool {
        guard canConfirmCurrentMode, let primaryTx = primarySelectedTransaction else { return false }
        isBusy = true
        defer { isBusy = false }

        do {
            switch matchMode {
            case .invoices:
                let allocList = selectedDocuments.map {
                    RecAllocationPayload(documentId: $0.id, amount: allocations[$0.id] ?? $0.remainingAmount)
                }
                let diff = matchDifferenceClp
                let trimmedReason = adjustmentReason.trimmingCharacters(in: .whitespacesAndNewlines)
                let trimmedNote = matchNote.trimmingCharacters(in: .whitespacesAndNewlines)

                var rulePayload: RecLearnRulePayload?
                if shouldLearnRule,
                   let firstDoc = selectedDocuments.first,
                   !learnRulePattern.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    rulePayload = RecLearnRulePayload(
                        pattern: learnRulePattern.trimmingCharacters(in: .whitespacesAndNewlines),
                        counterpartyRut: firstDoc.counterparty.rut,
                        description: "Glosa \"\(learnRulePattern.trimmingCharacters(in: .whitespacesAndNewlines))\" → \(firstDoc.counterparty.name)"
                    )
                }

                let body = RecConfirmMatchBody(
                    bankTransactionIds: selectedTxIds,
                    documentIds: Array(selectedDocIds),
                    allocations: allocList,
                    level: selectedTxIds.count > 1 || selectedDocIds.count > 1 ? 3 : 4,
                    confidence: 1.0,
                    reason: selectedTxIds.count > 1
                        ? "Conciliación N:1 (\(selectedTxIds.count) movimientos)"
                        : (selectedDocIds.count > 1 ? "Conciliación 1:N (\(selectedDocIds.count) facturas)" : "Conciliación confirmada desde iOS"),
                    adjustmentAmount: diff,
                    adjustmentReason: diff != 0 && !trimmedReason.isEmpty ? trimmedReason : nil,
                    note: trimmedNote.isEmpty ? nil : trimmedNote,
                    learnRule: rulePayload
                )
                let res: ReconciliationConfirmResponse = try await appState.apiClient.request(
                    "/api/reconciliation",
                    method: .post,
                    body: body
                )
                let ruleMsg = res.createdRule != nil ? " + regla guardada en memoria" : ""
                appState.showToast("Conciliación confirmada\(ruleMsg)")

            case .expense:
                let _: OKResponse = try await appState.apiClient.request(
                    "/api/reconciliation",
                    method: .post,
                    body: RecClassifyBody(
                        action: "CLASSIFY_EXPENSE",
                        bankTransactionId: primaryTx.id,
                        category: classifyCategory,
                        note: matchNote
                    )
                )
                appState.showToast("Cargo clasificado como \(classifyCategory)")

            case .income:
                let _: OKResponse = try await appState.apiClient.request(
                    "/api/reconciliation",
                    method: .post,
                    body: RecClassifyBody(
                        action: "CLASSIFY_INCOME",
                        bankTransactionId: primaryTx.id,
                        category: classifyCategory,
                        note: matchNote
                    )
                )
                appState.showToast("Abono clasificado como \(classifyCategory)")

            case .selfTransfer:
                let _: OKResponse = try await appState.apiClient.request(
                    "/api/reconciliation",
                    method: .post,
                    body: RecSelfTransferBody(
                        bankTransactionId: primaryTx.id,
                        note: matchNote
                    )
                )
                appState.showToast("Marcado como traspaso entre cuentas propias")
            }

            clearSelection()
            appState.triggerRefresh()
            await load(appState: appState)
            return true
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return false
        }
    }

    public func unmatch(tx: BankTransactionDTO, reason: String?, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }

        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecUnmatchBody(bankTransactionId: tx.id, reason: reason)
            )
            appState.showToast("Movimiento desconciliado correctamente")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func executeNetting(_ item: NettingSummaryDTO, appState: AppState) async {
        guard let apIds = item.apDocIds, let arIds = item.arDocIds else { return }
        isBusy = true
        defer { isBusy = false }

        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecExecuteNettingBody(
                    apDocIds: apIds,
                    arDocIds: arIds,
                    counterpartyName: item.counterpartyName,
                    cashSaved: item.cashSaved
                )
            )
            appState.showToast("Cruce de saldos ejecutado con \(item.counterpartyName) (\(CLPFormatter.formatCLP(item.cashSaved)) ahorrados)")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func requestAiAssist(appState: AppState) {
        guard let tx = primarySelectedTransaction else { return }
        aiAssistTask?.cancel()
        aiSuggestion = nil
        isLoadingAiAssist = true

        let targetTxId = tx.id
        aiAssistTask = Task { [weak self] in
            guard let self else { return }
            do {
                let res: ReconciliationAssistResponse = try await appState.apiClient.request(
                    "/api/reconciliation/assist",
                    method: .post,
                    body: RecAssistBody(bankTransactionId: targetTxId)
                )
                guard !Task.isCancelled, self.primarySelectedTransaction?.id == targetTxId else {
                    return
                }
                self.aiSuggestion = res.suggestion
                self.isLoadingAiAssist = false
            } catch {
                guard !Task.isCancelled else { return }
                self.isLoadingAiAssist = false
                appState.showToast(error.localizedDescription, isError: true)
            }
        }
    }

    public func applyAiSuggestion() {
        guard let suggestion = aiSuggestion else { return }
        switch suggestion.recommendedAction {
        case "MATCH_DOCUMENTS":
            matchMode = .invoices
            selectedDocIds = Set(suggestion.documentIds)
            for id in suggestion.documentIds {
                if let doc = documents.first(where: { $0.id == id }) {
                    allocations[id] = doc.remainingAmount
                }
            }
            if !suggestion.suggestedRulePattern.isEmpty {
                learnRulePattern = suggestion.suggestedRulePattern
            }
        case "CLASSIFY_EXPENSE":
            matchMode = .expense
            if !suggestion.suggestedCategory.isEmpty {
                classifyCategory = suggestion.suggestedCategory
            }
        case "CLASSIFY_INCOME":
            matchMode = .income
            if !suggestion.suggestedCategory.isEmpty {
                classifyCategory = suggestion.suggestedCategory
            }
        case "SELF_TRANSFER":
            matchMode = .selfTransfer
        default:
            break
        }
    }

    public func updateStatementBalance(_ newBalance: Int, appState: AppState) async {
        guard selectedAccountId != "ALL", selectedPeriodKey != "ALL" else {
            appState.showToast("Selecciona una cuenta y un período específico para editar el saldo cartola.", isError: true)
            return
        }
        isBusy = true
        defer { isBusy = false }

        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecPeriodBalanceBody(
                    bankAccountId: selectedAccountId,
                    periodKey: selectedPeriodKey,
                    statementBalance: newBalance
                )
            )
            appState.showToast("Saldo cartola actualizado a \(CLPFormatter.formatCLP(newBalance))")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func togglePeriodClosed(appState: AppState) async {
        guard selectedAccountId != "ALL", selectedPeriodKey != "ALL" else {
            appState.showToast("Selecciona una cuenta bancaria y un período contable primero.", isError: true)
            return
        }
        isBusy = true
        defer { isBusy = false }

        let action = isCurrentPeriodClosed ? "REOPEN_PERIOD" : "CLOSE_PERIOD"
        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecPeriodStateBody(
                    action: action,
                    bankAccountId: selectedAccountId,
                    periodKey: selectedPeriodKey,
                    notes: nil
                )
            )
            appState.showToast(action == "CLOSE_PERIOD" ? "Período \(selectedPeriodKey) cerrado." : "Período \(selectedPeriodKey) reabierto.")
            appState.triggerRefresh()
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func updateRule(ruleId: String, pattern: String, description: String, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecUpdateRuleBody(ruleId: ruleId, pattern: pattern, description: description)
            )
            appState.showToast("Regla actualizada")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    public func deleteRule(ruleId: String, appState: AppState) async {
        isBusy = true
        defer { isBusy = false }
        do {
            let _: OKResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: RecDeleteRuleBody(ruleId: ruleId)
            )
            appState.showToast("Regla eliminada")
            await load(appState: appState)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
        }
    }

    /// Generates an instant CSV reconciliation report file URL for native `ShareLink`.
    public func generateReportCSV() throws -> URL {
        var lines = ["Fecha;Descripción;Monto CLP;Estado;Tipo;Contraparte;Conciliado por"]
        for tx in scopedTransactions {
            let safeDesc = tx.description.replacingOccurrences(of: ";", with: ",")
            let counter = tx.matches.map(\.document.counterparty.name).joined(separator: " / ")
                .replacingOccurrences(of: ";", with: ",")
            let dateStr = String(tx.date.prefix(10))
            lines.append("\(dateStr);\(safeDesc);\(tx.amount);\(tx.status);\(tx.txType ?? "NORMAL");\(counter);\(tx.reconciledBy ?? "")")
        }
        let csvData = Data(lines.joined(separator: "\n").utf8)
        let suffix = selectedPeriodKey == "ALL" ? "completo" : selectedPeriodKey
        let file = DownloadedFile(
            data: csvData,
            filename: "conciliacion-kairo-\(suffix).csv",
            mimeType: "text/csv"
        )
        return try FileExportService.writeTemporaryExport(file)
    }
}
