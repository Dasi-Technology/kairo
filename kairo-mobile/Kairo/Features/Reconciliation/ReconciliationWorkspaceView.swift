import KairoDomain
import KairoNetworking
import SwiftUI

struct ReconciliationWorkspaceView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    @State private var viewModel = ReconciliationViewModel()

    @State private var isCompactMatcherPresented = false
    @State private var isCuadraturaExpanded = false
    @State private var isStatementImportPresented = false
    @State private var isSuggestionsBatchPresented = false
    @State private var isRulesManagerPresented = false
    @State private var nettingToConfirm: NettingSummaryDTO?
    @State private var editingStatementBalance = false
    @State private var statementBalanceInput = ""
    @State private var matchedTxAudit: BankTransactionDTO?
    @State private var exportedCSVURL: URL?

    private var canReconcile: Bool {
        appState.effectivePermissions.canReconcile
    }

    private var canClosePeriods: Bool {
        appState.effectivePermissions.canClosePeriods
    }

    var body: some View {
        NavigationStack {
            DuoSplitContainer(
                splitRatio: 0.48,
                isCompactSecondaryPresented: $isCompactMatcherPresented
            ) {
                bankMovementsPane
            } secondary: {
                matcherWorkbenchPane
            }
            .navigationTitle("Conciliación")
            .toolbar {
                if canReconcile {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            Task { await viewModel.runAutoReconcile(appState: appState) }
                        } label: {
                            Label("Auto", systemImage: "wand.and.stars")
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                        .disabled(viewModel.isBusy || viewModel.isCurrentPeriodClosed)
                    }
                    .axisBehavior(.verticalPreferred)

                    ToolbarSpacer(.fixed, placement: .topBarTrailing)
                }

                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if canReconcile {
                            Button {
                                isStatementImportPresented = true
                            } label: {
                                Label("Importar cartola CSV / Excel", systemImage: "square.and.arrow.down")
                            }

                            if !viewModel.pendingProposals.isEmpty {
                                Button {
                                    isSuggestionsBatchPresented = true
                                } label: {
                                    Label(
                                        "Revisar sugerencias (\(viewModel.pendingProposals.count))",
                                        systemImage: "sparkles"
                                    )
                                }
                            }

                            Button {
                                isRulesManagerPresented = true
                            } label: {
                                Label(
                                    "Reglas recordadas (\(viewModel.memoryRules.count))",
                                    systemImage: "brain"
                                )
                            }
                        }

                        if canClosePeriods && viewModel.selectedAccountId != "ALL" && viewModel.selectedPeriodKey != "ALL" {
                            Divider()
                            Button {
                                Task { await viewModel.togglePeriodClosed(appState: appState) }
                            } label: {
                                Label(
                                    viewModel.isCurrentPeriodClosed ? "Reabrir período \(viewModel.selectedPeriodKey)" : "Cerrar período \(viewModel.selectedPeriodKey)",
                                    systemImage: viewModel.isCurrentPeriodClosed ? "lock.open" : "lock"
                                )
                            }
                        }

                        Divider()

                        Button {
                            if let url = try? viewModel.generateReportCSV() {
                                exportedCSVURL = url
                            }
                        } label: {
                            Label("Preparar reporte CSV", systemImage: "arrow.up.doc")
                        }
                    } label: {
                        Label("Herramientas", systemImage: "ellipsis.circle")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
            .sheet(isPresented: $isStatementImportPresented) {
                StatementImportSheet(appState: appState, viewModel: viewModel)
            }
            .sheet(isPresented: $isSuggestionsBatchPresented) {
                BatchSuggestionsSheet(appState: appState, viewModel: viewModel)
            }
            .sheet(isPresented: $isRulesManagerPresented) {
                RulesManagerSheet(appState: appState, viewModel: viewModel)
            }
            .sheet(item: $nettingToConfirm) { item in
                NettingConfirmSheet(appState: appState, viewModel: viewModel, item: item)
            }
            .sheet(item: $matchedTxAudit) { tx in
                MatchedTransactionDetailSheet(
                    tx: tx,
                    canUnmatch: canReconcile && !viewModel.isCurrentPeriodClosed
                ) {
                    Task {
                        await viewModel.unmatch(tx: tx, reason: "Desconciliado desde iOS", appState: appState)
                        matchedTxAudit = nil
                    }
                }
            }
            .alert("Editar saldo cartola (\(viewModel.selectedPeriodKey))", isPresented: $editingStatementBalance) {
                TextField("Saldo final CLP", text: $statementBalanceInput)
                    .keyboardType(.numbersAndPunctuation)
                Button("Guardar") {
                    let cleaned = statementBalanceInput.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: "$", with: "").trimmingCharacters(in: .whitespaces)
                    if let val = Int(cleaned) {
                        Task { await viewModel.updateStatementBalance(val, appState: appState) }
                    }
                }
                Button("Cancelar", role: .cancel) {}
            }
            .task(id: appState.refreshVersion) {
                await viewModel.load(appState: appState)
            }
        }
    }

    // MARK: - Primary Pane: Bank Movements

    private var bankMovementsPane: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                contextFiltersBar
                cuadraturaCard

                if let exportedCSVURL {
                    HStack {
                        Label("Reporte CSV listo", systemImage: "doc.text")
                            .font(.caption.weight(.semibold))
                        Spacer()
                        ShareLink(item: exportedCSVURL) {
                            Label("Compartir", systemImage: "square.and.arrow.up")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                    }
                    .padding(12)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md))
                }

                if !viewModel.netting.isEmpty && canReconcile {
                    nettingBanner
                }

                if viewModel.isCurrentPeriodClosed {
                    HStack(spacing: 8) {
                        Image(systemName: "lock.fill")
                            .foregroundStyle(Color.kairoAmber)
                        Text("Período \(viewModel.selectedPeriodKey) cerrado. Reábrelo para modificar conciliaciones.")
                            .font(.caption.weight(.medium))
                        Spacer()
                    }
                    .padding(10)
                    .background(Color.kairoAmber.opacity(0.12), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }

                Picker("Estado", selection: $viewModel.activeTab) {
                    Text("Por conciliar (\(viewModel.pendingCount))").tag(ReconciliationViewModel.ListTab.pending)
                    Text("Conciliados (\(viewModel.matchedCount))").tag(ReconciliationViewModel.ListTab.matched)
                }
                .pickerStyle(.segmented)

                movementFilterBar

                if viewModel.selectedTxIds.count > 1 {
                    multiSelectBanner
                }

                if viewModel.isLoading && viewModel.transactions.isEmpty {
                    VStack(spacing: 10) {
                        ForEach(0..<4, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: KairoRadius.md)
                                .fill(Color.kairoSurface)
                                .frame(height: 76)
                        }
                    }
                    .kairoSkeleton(true)
                } else if viewModel.filteredTransactions.isEmpty {
                    KairoEmptyStateView(
                        title: viewModel.activeTab == .pending ? "¡Cartola conciliada!" : "Sin movimientos conciliados",
                        systemImage: viewModel.activeTab == .pending ? "checkmark.seal.fill" : "tray",
                        description: viewModel.activeTab == .pending
                            ? "No quedan movimientos bancarios pendientes para los filtros seleccionados."
                            : "Los movimientos conciliados aparecerán aquí con su traza de auditoría."
                    )
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(viewModel.filteredTransactions) { tx in
                            bankTransactionRow(tx)
                        }
                    }
                }
            }
            .padding(KairoSpacing.md)
            .frame(maxWidth: .infinity)
        }
        .background(Color.kairoCanvas)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .refreshable {
            await viewModel.load(appState: appState)
        }
    }

    private var contextFiltersBar: some View {
        KairoFlowLayout(spacing: 8, lineSpacing: 8) {
            Menu {
                Picker("Cuenta bancaria", selection: $viewModel.selectedAccountId) {
                    Text("Todas las cuentas").tag("ALL")
                    ForEach(viewModel.bankAccounts) { acc in
                        Text("\(acc.bankName) · \(acc.accountNumber)").tag(acc.id)
                    }
                }
            } label: {
                let title = viewModel.selectedAccountId == "ALL"
                    ? "Todas las cuentas"
                    : (viewModel.bankAccounts.first(where: { $0.id == viewModel.selectedAccountId })?.bankName ?? "Cuenta")
                Label(title, systemImage: "building.columns")
                    .font(.caption.weight(.semibold))
            }
            .buttonStyle(.glass)

            Menu {
                Picker("Período", selection: $viewModel.selectedPeriodKey) {
                    Text("Todos los períodos").tag("ALL")
                    ForEach(viewModel.availablePeriodKeys, id: \.self) { pk in
                        Text(CLPFormatter.formatPeriodLabel(pk)).tag(pk)
                    }
                }
            } label: {
                let label = viewModel.selectedPeriodKey == "ALL"
                    ? "Todos los períodos"
                    : CLPFormatter.formatPeriodLabel(viewModel.selectedPeriodKey)
                Label(label, systemImage: "calendar")
                    .font(.caption.weight(.semibold))
            }
            .buttonStyle(.glass)

            if !viewModel.pendingProposals.isEmpty && canReconcile {
                Button {
                    isSuggestionsBatchPresented = true
                } label: {
                    Label("\(viewModel.pendingProposals.count) sugerida(s)", systemImage: "sparkles")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var cuadraturaCard: some View {
        let diff = viewModel.balanceDiffClp
        let isCuadrado = diff == 0

        return VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(.spring(duration: 0.24)) {
                    isCuadraturaExpanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Cuadratura de saldos")
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(.primary)
                        Text("\(viewModel.matchedCount)/\(viewModel.scopedTransactions.count) conciliados (\(Int((viewModel.reconciliationProgress * 100).rounded()))%)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                    Spacer()

                    if let diff {
                        Text(isCuadrado ? "Cuadrado $0 ✓" : "Dif. \(CLPFormatter.formatCLP(diff))")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(isCuadrado ? Color.kairoEmerald : Color.kairoAmber)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background((isCuadrado ? Color.kairoEmerald : Color.kairoAmber).opacity(0.14), in: Capsule())
                            .monospacedDigit()
                    }

                    Image(systemName: isCuadraturaExpanded ? "chevron.up" : "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
            }
            .buttonStyle(.plain)

            ProgressView(value: viewModel.reconciliationProgress)
                .tint(Color.kairoEmerald)

            if isCuadraturaExpanded {
                Divider()
                VStack(spacing: 6) {
                    balanceRow("Saldo inicial", amount: viewModel.openingBalanceClp)
                    balanceRow("Abonos (+)", amount: viewModel.totalCreditsClp, tint: .kairoEmerald)
                    balanceRow("Cargos (−)", amount: -viewModel.totalDebitsClp, tint: .kairoCrimson)
                    balanceRow("Saldo libro", amount: viewModel.bookBalanceClp, bold: true)

                    HStack {
                        Text("Saldo cartola")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        Spacer()
                        if let stmt = viewModel.statementBalanceClp {
                            CLPAmountText(amount: stmt)
                                .font(.caption.weight(.bold))
                        } else {
                            Text("Sin registrar")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                        }
                        if canReconcile && viewModel.selectedAccountId != "ALL" && viewModel.selectedPeriodKey != "ALL" {
                            Button {
                                statementBalanceInput = viewModel.statementBalanceClp.map(String.init) ?? String(viewModel.bookBalanceClp)
                                editingStatementBalance = true
                            } label: {
                                Image(systemName: "pencil.circle.fill")
                                    .foregroundStyle(Color.kairoCobalt)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private func balanceRow(_ label: String, amount: Int, tint: Color? = nil, bold: Bool = false) -> some View {
        HStack {
            Text(label)
                .font(bold ? .caption.weight(.bold) : .caption)
                .foregroundStyle(bold ? .primary : .secondary)
            Spacer()
            CLPAmountText(amount: amount)
                .font(bold ? .caption.weight(.bold) : .caption.weight(.medium))
                .foregroundStyle(tint ?? .primary)
        }
    }

    private var nettingBanner: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(viewModel.netting, id: \.counterpartyName) { item in
                HStack(spacing: 10) {
                    Image(systemName: "arrow.triangle.2.circlepath.circle.fill")
                        .font(.title3)
                        .foregroundStyle(Color.kairoCobalt)

                    VStack(alignment: .leading, spacing: 2) {
                        Text("Cruce de saldos · \(item.counterpartyName)")
                            .font(.caption.weight(.bold))
                        Text("Ahorra \(CLPFormatter.formatCLP(item.cashSaved)) compensando AP vs AR")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                    Spacer()
                    Button("Cruzar") {
                        nettingToConfirm = item
                    }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
                .padding(10)
                .background(Color.kairoCobalt.opacity(0.09), in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
            }
        }
    }

    private var movementFilterBar: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("Buscar glosa o monto", text: $viewModel.searchQuery)
                        .font(.subheadline)
                        .autocorrectionDisabled()
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))

                Menu {
                    Picker("Orden", selection: $viewModel.sortOrder) {
                        ForEach(ReconciliationViewModel.SortOrder.allCases, id: \.self) { order in
                            Text(order.rawValue).tag(order)
                        }
                    }
                    Divider()
                    Toggle("Ocultar traspasos propios", isOn: $viewModel.hideSelfTransfers)
                } label: {
                    Image(systemName: "arrow.up.arrow.down.circle")
                        .font(.title3)
                        .frame(minWidth: KairoSpacing.minTouchTarget, minHeight: KairoSpacing.minTouchTarget)
                }
                .buttonStyle(.glass)
            }

            KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                ForEach(ReconciliationViewModel.DirectionFilter.allCases, id: \.self) { filter in
                    let active = viewModel.directionFilter == filter
                    Button {
                        viewModel.directionFilter = filter
                    } label: {
                        Text(filter.rawValue)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(active ? .white : .primary)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(active ? Color.kairoCobalt : Color.kairoSurface, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var multiSelectBanner: some View {
        HStack {
            Label(
                "Cruce N:1 · \(viewModel.selectedTxIds.count) movimientos (\(CLPFormatter.formatCLP(viewModel.selectedBankAbsTotal)))",
                systemImage: "square.stack.3d.up.fill"
            )
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color.kairoCobalt)
            .monospacedDigit()
            Spacer()
            if horizontalSizeClass != .regular {
                Button("Conciliar") {
                    isCompactMatcherPresented = true
                }
                .font(.caption.weight(.semibold))
                .buttonStyle(.glassProminent)
                .tint(.kairoCobalt)
            }
        }
        .padding(10)
        .background(Color.kairoCobalt.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
    }

    private func bankTransactionRow(_ tx: BankTransactionDTO) -> some View {
        let isSelected = viewModel.selectedTxIds.contains(tx.id)
        let isCredit = tx.amount > 0
        let proposal = viewModel.proposal(for: tx.id)

        return HStack(alignment: .top, spacing: 10) {
            if viewModel.activeTab == .pending && canReconcile {
                Button {
                    viewModel.toggleMultiSelectTransaction(tx, appState: appState)
                } label: {
                    Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(isSelected ? Color.kairoCobalt : .secondary)
                        .frame(minWidth: 32, minHeight: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isSelected ? "Quitar movimiento" : "Seleccionar para cruce N:1")
            }

            Button {
                if tx.status == "MATCHED" {
                    matchedTxAudit = tx
                } else {
                    viewModel.selectSingleTransaction(tx)
                    if horizontalSizeClass != .regular {
                        isCompactMatcherPresented = true
                    }
                }
            } label: {
                VStack(alignment: .leading, spacing: 5) {
                    HStack(alignment: .top, spacing: 8) {
                        Text(tx.description)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)

                        Spacer(minLength: 4)

                        CLPAmountText(amount: tx.amount, showPlusSign: true)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(isCredit ? Color.kairoEmerald : Color.primary)
                    }

                    KairoFlowLayout(spacing: 6, lineSpacing: 4) {
                        Text(CLPFormatter.formatDateCL(tx.date))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()

                        if tx.txType == "SELF_TRANSFER" {
                            Text("Traspaso propio")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(Color.kairoCobalt)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                        } else if tx.status == "MATCHED" {
                            StatusBadge(status: "MATCHED")
                        } else if proposal != nil || tx.status == "SUGGESTED" {
                            Label("Sugerido IA", systemImage: "sparkles")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(Color.kairoCobalt)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                        }
                    }

                    if !tx.matches.isEmpty {
                        Text(tx.matches.map { "\($0.document.counterparty.name) #\($0.document.folio ?? "S/N")" }.joined(separator: " + "))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
        }
        .padding(12)
        .background(
            isSelected ? Color.kairoCobalt.opacity(0.09) : Color.kairoSurface,
            in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(isSelected ? Color.kairoCobalt : Color.clear, lineWidth: 1.5)
        )
    }

    // MARK: - Secondary Pane: Dual-Pane Matcher Workbench (Right on Duo / Sheet on Phone)

    @ViewBuilder
    private var matcherWorkbenchPane: some View {
        if let primaryTx = viewModel.primarySelectedTransaction {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: KairoSpacing.md) {
                        // Selected Bank Movement Header
                        matcherHeader(primaryTx)

                        // Gemini AI Assist Card
                        if canReconcile && viewModel.selectedTransactions.count == 1 {
                            geminiAssistCard
                        }

                        // 4 Sign-Aware Matching Modes
                        modePicker

                        switch viewModel.matchMode {
                        case .invoices:
                            invoicesMatcherSection
                        case .expense:
                            classifySection(isIncome: false)
                        case .income:
                            classifySection(isIncome: true)
                        case .selfTransfer:
                            selfTransferSection
                        }

                        if canReconcile {
                            noteAndRuleSection
                        }
                    }
                    .padding(KairoSpacing.md)
                    .padding(.bottom, 90)
                }
                .background(Color.kairoCanvas)
                .scrollEdgeEffectStyle(.soft, for: .all)
            }
            .safeAreaInset(edge: .bottom) {
                if canReconcile {
                    if viewModel.matchMode == .invoices {
                        KairoGlassDiffHUD(
                            bankAbsAmount: viewModel.selectedBankAbsTotal,
                            docsSum: viewModel.allocatedDocsSum,
                            isActionEnabled: viewModel.canConfirmCurrentMode
                        ) {
                            Task {
                                let ok = await viewModel.confirmCurrentMode(appState: appState)
                                if ok && horizontalSizeClass != .regular {
                                    isCompactMatcherPresented = false
                                }
                            }
                        }
                        .padding(.bottom, 10)
                    } else {
                        Button {
                            Task {
                                let ok = await viewModel.confirmCurrentMode(appState: appState)
                                if ok && horizontalSizeClass != .regular {
                                    isCompactMatcherPresented = false
                                }
                            }
                        } label: {
                            Label("Confirmar clasificación", systemImage: "checkmark.circle.fill")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                        .disabled(!viewModel.canConfirmCurrentMode)
                        .padding(.horizontal, KairoSpacing.md)
                        .padding(.bottom, 10)
                    }
                }
            }
        } else {
            KairoEmptyStateView(
                title: "Selecciona un movimiento",
                systemImage: "arrow.left.arrow.right.square",
                description: "Toca un movimiento bancario en la izquierda para cruzarlo con facturas 1:1 / 1:N / N:1, pedir ayuda a Gemini IA o clasificarlo."
            )
            .background(Color.kairoCanvas)
        }
    }

    private func matcherHeader(_ primaryTx: BankTransactionDTO) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(
                    viewModel.selectedTransactions.count > 1
                        ? "N:1 (\(viewModel.selectedTransactions.count) movimientos)"
                        : (viewModel.selectedIsCredit ? "Abono bancario" : "Cargo bancario"),
                    systemImage: viewModel.selectedIsCredit ? "arrow.down.left.circle.fill" : "arrow.up.right.circle.fill"
                )
                .font(.caption.weight(.bold))
                .foregroundStyle(viewModel.selectedIsCredit ? Color.kairoEmerald : Color.kairoCobalt)

                Spacer()

                if horizontalSizeClass != .regular {
                    Button("Cerrar") {
                        isCompactMatcherPresented = false
                    }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.glass)
                }
            }

            Text(primaryTx.description)
                .font(.headline.weight(.bold))
                .lineLimit(2)

            HStack {
                Text(CLPFormatter.formatDateCL(primaryTx.date))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
                Spacer()
                CLPAmountText(amount: viewModel.selectedBankAbsTotal)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(viewModel.selectedIsCredit ? Color.kairoEmerald : .primary)
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var geminiAssistCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("Asistente Gemini IA", systemImage: "sparkles")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.kairoCobalt)
                Spacer()
                Button {
                    viewModel.requestAiAssist(appState: appState)
                } label: {
                    if viewModel.isLoadingAiAssist {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("Sugerir IA")
                            .font(.caption.weight(.semibold))
                    }
                }
                .buttonStyle(.glass)
                .disabled(viewModel.isLoadingAiAssist)
            }

            if let suggestion = viewModel.aiSuggestion {
                Text(suggestion.explanation)
                    .font(.caption)
                    .foregroundStyle(.secondary)

                HStack {
                    Text("Acción: \(suggestion.recommendedAction)")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Color.kairoCobalt)
                    Spacer()
                    Button("Aplicar sugerencia") {
                        viewModel.applyAiSuggestion()
                    }
                    .font(.caption.weight(.semibold))
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
            }
        }
        .padding(12)
        .background(Color.kairoCobalt.opacity(0.08), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var modePicker: some View {
        KairoFlowLayout(spacing: 6, lineSpacing: 6) {
            modePill(.invoices, title: "Facturas")
            if viewModel.selectedTransactions.count == 1 {
                if viewModel.selectedIsCredit {
                    modePill(.income, title: "Ingreso sin factura")
                } else {
                    modePill(.expense, title: "Gasto sin factura")
                }
                modePill(.selfTransfer, title: "Traspaso propio")
            }
        }
    }

    private func modePill(_ mode: ReconciliationViewModel.MatchMode, title: String) -> some View {
        let active = viewModel.matchMode == mode
        return Button {
            viewModel.matchMode = mode
        } label: {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(active ? .white : .primary)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(active ? Color.kairoCobalt : Color.kairoSurface, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private var invoicesMatcherSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                TextField("Buscar factura por proveedor, RUT o folio", text: $viewModel.docSearchQuery)
                    .font(.subheadline)
                    .autocorrectionDisabled()
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))

            if viewModel.eligibleDocumentsForSelection.isEmpty {
                Text("No hay documentos abiertos del mismo sentido (\(viewModel.selectedIsCredit ? "AR" : "AP/Gastos")).")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(12)
            } else {
                ForEach(viewModel.eligibleDocumentsForSelection) { doc in
                    let isChosen = viewModel.selectedDocIds.contains(doc.id)
                    let allocAmount = viewModel.allocations[doc.id] ?? doc.remainingAmount

                    VStack(alignment: .leading, spacing: 6) {
                        Button {
                            viewModel.toggleDocumentSelection(doc)
                        } label: {
                            HStack(alignment: .top, spacing: 8) {
                                Image(systemName: isChosen ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(isChosen ? Color.kairoCobalt : .secondary)
                                    .font(.title3)

                                VStack(alignment: .leading, spacing: 2) {
                                    Text(doc.counterparty.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.primary)
                                        .multilineTextAlignment(.leading)
                                    Text("\(doc.docType) #\(doc.folio ?? "S/N") · \(doc.counterparty.rut)")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .monospacedDigit()
                                }

                                Spacer()

                                VStack(alignment: .trailing, spacing: 2) {
                                    CLPAmountText(amount: doc.remainingAmount)
                                        .font(.subheadline.weight(.bold))
                                        .foregroundStyle(.primary)
                                    if doc.paidAmount > 0 {
                                        Text("Saldo")
                                            .font(.caption2)
                                            .foregroundStyle(Color.kairoAmber)
                                    }
                                }
                            }
                        }
                        .buttonStyle(.plain)

                        if isChosen {
                            HStack(spacing: 8) {
                                Text("Asignar (abono parcial):")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Spacer()
                                TextField(
                                    "Monto",
                                    value: Binding(
                                        get: { allocAmount },
                                        set: { viewModel.updateAllocation(for: doc, amount: $0) }
                                    ),
                                    format: .number
                                )
                                .keyboardType(.numberPad)
                                .multilineTextAlignment(.trailing)
                                .font(.caption.weight(.bold))
                                .monospacedDigit()
                                .frame(width: 110)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 5)
                                .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: 6))
                            }
                        }
                    }
                    .padding(10)
                    .background(
                        isChosen ? Color.kairoCobalt.opacity(0.08) : Color.kairoSurface,
                        in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                            .stroke(isChosen ? Color.kairoCobalt : Color.clear, lineWidth: 1.2)
                    )
                }
            }

            if !viewModel.selectedDocIds.isEmpty && viewModel.matchDifferenceClp != 0 {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Motivo de diferencia (\(CLPFormatter.formatCLP(viewModel.matchDifferenceClp)))")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.kairoAmber)

                    Picker("Motivo de ajuste", selection: $viewModel.adjustmentReason) {
                        Text("Sin ajuste / Pago parcial").tag("")
                        ForEach(ReconciliationViewModel.adjustmentReasons, id: \.self) { reason in
                            Text(reason).tag(reason)
                        }
                    }
                    .pickerStyle(.menu)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.kairoAmber.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }
        }
    }

    private func classifySection(isIncome: Bool) -> some View {
        let categories = isIncome ? ReconciliationViewModel.incomeCategories : ReconciliationViewModel.expenseCategories
        return VStack(alignment: .leading, spacing: 8) {
            Text(isIncome ? "Clasificar abono sin factura" : "Clasificar cargo sin factura")
                .font(.subheadline.weight(.semibold))
            Text("Se creará un respaldo bancario directo conciliado automáticamente por \(CLPFormatter.formatCLP(viewModel.selectedBankAbsTotal)).")
                .font(.caption)
                .foregroundStyle(.secondary)

            Picker("Categoría contable", selection: $viewModel.classifyCategory) {
                ForEach(categories, id: \.self) { cat in
                    Text(cat).tag(cat)
                }
            }
            .pickerStyle(.menu)
            .padding(8)
            .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md))
    }

    private var selfTransferSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Traspaso entre cuentas propias", systemImage: "arrow.left.arrow.right")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.kairoCobalt)
            Text("Se marcará conciliado sin generar ingreso ni gasto contable.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md))
    }

    private var noteAndRuleSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("Nota de auditoría (opcional)", text: $viewModel.matchNote)
                .font(.subheadline)
                .padding(10)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))

            if viewModel.matchMode == .invoices && !viewModel.selectedDocIds.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Toggle("Recordar esta regla para futuras cartolas", isOn: $viewModel.shouldLearnRule)
                        .font(.caption.weight(.semibold))

                    if viewModel.shouldLearnRule {
                        TextField("Patrón de glosa bancaria", text: $viewModel.learnRulePattern)
                            .font(.caption)
                            .padding(8)
                            .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: 6))
                    }
                }
                .padding(10)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }
        }
    }
}

