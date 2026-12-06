import KairoDomain
import KairoNetworking
import SwiftUI

struct DashboardView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    @State private var viewModel = DashboardViewModel()
    @State private var isMovementsPresented = false
    @State private var isHistoryPresented = false
    @State private var isProfileSheetPresented = false
    @State private var isAlertsSheetPresented = false

    let onNavigateToTab: (KairoDestination) -> Void

    var body: some View {
        NavigationStack {
            Group {
                if horizontalSizeClass == .regular {
                    // iPhone Duo Unfolded (Flat, Book, Tabletop):
                    // Primary = Balance, KPIs & Attention Inbox; Secondary = Live Document Inspector or Activity.
                    ArrangementView {
                        primaryDashboardScroll
                    } secondary: {
                        duoSecondaryPane
                            .splitArrangementLayoutRatio(0.44)
                    }
                    .arrangementViewStyle(.split)
                } else {
                    // Folded iPhone Duo Outer Display & Standard iPhone
                    primaryDashboardScroll
                }
            }
            .navigationTitle("Panel de tesorería")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isHistoryPresented = true
                    } label: {
                        Label("Historial", systemImage: "clock.arrow.trianglehead.counterclockwise.rotate.90")
                    }
                }
                .axisBehavior(.verticalPreferred)

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await viewModel.load(appState: appState) }
                    } label: {
                        Label("Actualizar", systemImage: "arrow.clockwise")
                    }
                }
                .axisBehavior(.verticalPreferred)

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isProfileSheetPresented = true
                    } label: {
                        Label(appState.user?.name ?? "Perfil", systemImage: "person.crop.circle")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
            .sheet(isPresented: $isMovementsPresented) {
                RecentMovementsSheet(
                    availableCash: viewModel.kpis?.availableCash,
                    transactions: viewModel.recentTransactions
                )
            }
            .sheet(isPresented: $isHistoryPresented) {
                ActivityHistorySheet(traces: viewModel.traces) { docId in
                    isHistoryPresented = false
                    Task { await appState.openDocument(id: docId) }
                }
            }
            .sheet(isPresented: $isProfileSheetPresented) {
                AccountProfileSheet(appState: appState)
            }
            .sheet(isPresented: $isAlertsSheetPresented) {
                TreasuryAlertsSheet(alerts: appState.pendingAlerts) { doc in
                    isAlertsSheetPresented = false
                    appState.openDocument(doc)
                }
            }
            .task(id: appState.refreshVersion) {
                await viewModel.load(appState: appState)
            }
        }
    }

    // MARK: - Primary Column

    private var primaryDashboardScroll: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if let kpis = viewModel.kpis {
                    Text("\(kpis.processedCount) documentos revisados automáticamente · \(kpis.pendingExceptionsCount) requieren tu visto bueno.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                balanceHeroCard

                kpiSection

                if let firstNetting = viewModel.netting.first {
                    nettingBanner(firstNetting)
                }

                if let incomplete = viewModel.kpis?.incompleteCapturesCount, incomplete > 0 {
                    whatsappCapturesBanner(count: incomplete)
                }

                if let err = viewModel.errorMessage {
                    errorBanner(err)
                }

                attentionPanel

                if horizontalSizeClass != .regular {
                    recentActivityCard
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

    // MARK: - iPhone Duo Secondary Column (Live Inspector or Activity)

    @ViewBuilder
    private var duoSecondaryPane: some View {
        if let selectedDoc = viewModel.selectedSplitDocument {
            let list = viewModel.filteredExceptions
            let idx = list.firstIndex(where: { $0.id == selectedDoc.id })
            DocumentInspectorView(
                document: selectedDoc,
                ocThresholdClp: viewModel.ocThresholdClp,
                isEmbeddedInSplit: true,
                onUpdated: { _ in
                    Task { await viewModel.load(appState: appState) }
                },
                onPrev: {
                    if let idx, idx > 0 {
                        viewModel.selectedSplitDocumentId = list[idx - 1].id
                    }
                },
                onNext: {
                    if let idx, idx + 1 < list.count {
                        viewModel.selectedSplitDocumentId = list[idx + 1].id
                    }
                },
                hasPrev: (idx ?? 0) > 0,
                hasNext: idx != nil && (idx! + 1) < list.count,
                positionLabel: idx.map { "\($0 + 1) de \(list.count)" }
            )
            .id(selectedDoc.id)
        } else {
            ScrollView {
                VStack(spacing: KairoSpacing.md) {
                    recentActivityCard
                }
                .padding(KairoSpacing.md)
            }
            .background(Color.kairoCanvas)
            .scrollEdgeEffectStyle(.soft, for: .all)
        }
    }

    // MARK: - Balance Hero Card (Safe Width, Background Image, Liquid Glass Controls)

    private var balanceHeroCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Label("Caja disponible", systemImage: "wallet.bifold.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.92))
                    .lineLimit(1)

                Spacer(minLength: 8)

                Button {
                    Task { await appState.toggleBalanceVisibility() }
                } label: {
                    Image(systemName: appState.isBalanceVisible ? "eye" : "eye.slash")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(minWidth: 34, minHeight: 34)
                }
                .glassEffect(.clear.interactive(), in: .circle)
                .accessibilityLabel(appState.isBalanceVisible ? "Ocultar saldo" : "Mostrar saldo")
            }

            MaskedCLPBalanceText(
                amount: viewModel.kpis?.availableCash,
                isVisible: appState.isBalanceVisible
            )
            .foregroundStyle(.white)
            .kairoSkeleton(viewModel.isLoading && viewModel.kpis == nil)

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    accountLivePill
                    Spacer(minLength: 8)
                    movementsPillButton
                }
                VStack(alignment: .leading, spacing: 10) {
                    accountLivePill
                    movementsPillButton
                }
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, minHeight: 196, alignment: .bottomLeading)
        .background {
            Image("cordillera")
                .resizable()
                .scaledToFill()
                .kairoHingeParallax(maxOffset: 10)
                .overlay(
                    LinearGradient(
                        colors: [.black.opacity(0.28), .black.opacity(0.76)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )
        }
        .clipShape(RoundedRectangle(cornerRadius: KairoRadius.lg, style: .continuous))
    }

    private var accountLivePill: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(Color.kairoEmerald)
                .frame(width: 7, height: 7)
            Text("Cuenta Corriente · En vivo")
                .font(.caption.weight(.medium))
                .foregroundStyle(.white.opacity(0.9))
                .lineLimit(1)
        }
    }

    private var movementsPillButton: some View {
        Button {
            isMovementsPresented = true
        } label: {
            Label("Ver movimientos", systemImage: "arrow.up.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
        }
        .glassEffect(.clear.interactive(), in: .capsule)
    }

    // MARK: - 3 KPI Cards

    private var kpiSection: some View {
        let kpis = viewModel.kpis
        let rate = kpis?.autoReconcileRate ?? 0
        let loading = viewModel.isLoading && kpis == nil

        return LazyVGrid(
            columns: [GridItem(.adaptive(minimum: 155), spacing: 10)],
            spacing: 10
        ) {
            kpiCard(
                title: "Cuentas por pagar",
                icon: "square.stack.3d.up.fill",
                tint: .kairoCobalt,
                value: kpis.map { CLPFormatter.formatCLP($0.approvedApTotal) } ?? "$2.635.000",
                subtitle: kpis.map { "\($0.openApCount ?? 0) abiertas · aprobadas" } ?? "Cargando…",
                loading: loading
            ) {
                onNavigateToTab(.payables)
            }

            kpiCard(
                title: "Conciliación",
                icon: "checkmark.circle.fill",
                tint: .kairoEmerald,
                value: "\(rate)%",
                subtitle: kpis.map { "\($0.matchedTransactions) de \($0.totalTransactions) mov." } ?? "Cargando…",
                progress: Double(rate) / 100.0,
                loading: loading
            ) {
                if appState.user?.role != .submitter {
                    onNavigateToTab(.reconciliation)
                }
            }

            kpiCard(
                title: "Bloqueado riesgo",
                icon: "lock.shield.fill",
                tint: .kairoCrimson,
                value: kpis.map { CLPFormatter.formatCLP($0.blockedRiskTotal) } ?? "$2.145.000",
                subtitle: (kpis?.nettingSavings ?? 0) > 0
                    ? "Cruce: \(CLPFormatter.formatCLP(kpis?.nettingSavings ?? 0))"
                    : "\(kpis?.blockedCount ?? 0) alertas activas",
                loading: loading
            ) {
                if let first = viewModel.firstBlockedDocument {
                    openDocumentAdaptively(first)
                } else {
                    onNavigateToTab(.payables)
                }
            }
        }
    }

    private func kpiCard(
        title: String,
        icon: String,
        tint: Color,
        value: String,
        subtitle: String,
        progress: Double? = nil,
        loading: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: icon)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(tint)
                        .frame(width: 24, height: 24)
                        .background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 7, style: .continuous))

                    Text(title)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)

                    Spacer(minLength: 2)

                    Image(systemName: "arrow.up.right")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }

                Text(value)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.primary)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)

                if let progress {
                    ProgressView(value: min(max(progress, 0), 1))
                        .tint(tint)
                }

                Text(subtitle)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        }
        .buttonStyle(.plain)
        .kairoSkeleton(loading)
    }

    // MARK: - Banners

    private func nettingBanner(_ item: NettingSummaryDTO) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "arrow.left.arrow.right.circle.fill")
                    .foregroundStyle(Color.kairoEmerald)
                Text("Ahorro en transferencias: \(item.counterpartyName) es cliente y proveedor — cruza \(CLPFormatter.formatCLP(item.cashSaved)) y paga solo la diferencia.")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.white)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if appState.user?.role != .submitter {
                Button {
                    onNavigateToTab(.reconciliation)
                } label: {
                    Label("Cruzar saldos", systemImage: "arrow.right")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
                .tint(.white)
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoInk, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private func whatsappCapturesBanner(count: Int) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "message.badge.filled.fill")
                .foregroundStyle(Color.kairoAmber)
            Text("Hay \(count) \(count == 1 ? "captura incompleta" : "capturas incompletas") recibidas por WhatsApp.")
                .font(.footnote)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            Button("Completar") {
                onNavigateToTab(.payables)
            }
            .font(.caption.weight(.semibold))
            .buttonStyle(.glassProminent)
            .tint(.kairoCobalt)
        }
        .padding(12)
        .background(Color.kairoAmber.opacity(0.11), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private func errorBanner(_ message: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Color.kairoCrimson)
            Text(message)
                .font(.footnote)
                .foregroundStyle(Color.kairoCrimson)
            Spacer()
            Button {
                viewModel.errorMessage = nil
            } label: {
                Image(systemName: "xmark")
                    .font(.caption.weight(.semibold))
            }
            .accessibilityLabel("Cerrar error")
        }
        .padding(12)
        .background(Color.kairoCrimson.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
    }

    // MARK: - Bandeja de Atención

    private var attentionPanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Bandeja de atención", systemImage: "tray.full.fill")
                    .font(.headline.weight(.semibold))
                Text("\(viewModel.exceptions.count)")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.kairoCobalt)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.kairoCobalt.opacity(0.14), in: Capsule())
                    .monospacedDigit()
                Spacer()
                Button("Ver todas") {
                    onNavigateToTab(.payables)
                }
                .font(.footnote.weight(.semibold))
            }

            Picker("Filtrar pendientes", selection: $viewModel.attentionFilter) {
                ForEach(DashboardViewModel.AttentionFilter.allCases, id: \.self) { f in
                    Text(f.rawValue).tag(f)
                }
            }
            .pickerStyle(.segmented)

            if viewModel.isLoading && viewModel.exceptions.isEmpty {
                VStack(spacing: 10) {
                    ForEach(0..<3, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: KairoRadius.sm)
                            .fill(Color.kairoCanvas)
                            .frame(height: 68)
                    }
                }
                .kairoSkeleton(true)
            } else if viewModel.filteredExceptions.isEmpty {
                KairoEmptyStateView(
                    title: "Sin pendientes",
                    systemImage: "checkmark.seal.fill",
                    description: "Todo validado al día en este filtro."
                )
                .frame(minHeight: 150)
            } else {
                LazyVStack(spacing: 8) {
                    ForEach(viewModel.visibleExceptions) { doc in
                        attentionRow(doc)
                    }
                }

                if viewModel.filteredExceptions.count > 5 {
                    Button {
                        withAnimation {
                            viewModel.showAllExceptions.toggle()
                        }
                    } label: {
                        Text(viewModel.showAllExceptions ? "Ver menos" : "Ver los \(viewModel.filteredExceptions.count) pendientes")
                            .font(.footnote.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 36)
                    }
                    .buttonStyle(.glass)
                }
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private func attentionRow(_ doc: DocumentDTO) -> some View {
        let blocked = viewModel.isBlock(doc)
        let isSelectedInSplit = horizontalSizeClass == .regular && viewModel.selectedSplitDocumentId == doc.id
        let role = appState.user?.role
        let canApprove = viewModel.canQuickApprove(doc, role: role)
        let canDiscard = viewModel.canQuickDiscard(doc, role: role)
        let isActing = viewModel.actingDocumentId == doc.id

        return VStack(alignment: .leading, spacing: 10) {
            Button {
                openDocumentAdaptively(doc)
            } label: {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: blocked ? "exclamationmark.shield.fill" : "doc.viewfinder.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(blocked ? Color.kairoAmber : Color.kairoCobalt)
                        .frame(width: 34, height: 34)
                        .background(
                            (blocked ? Color.kairoAmber : Color.kairoCobalt).opacity(0.14),
                            in: RoundedRectangle(cornerRadius: 9, style: .continuous)
                        )

                    VStack(alignment: .leading, spacing: 3) {
                        Text(viewModel.headline(for: doc))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)

                        Text("\(doc.counterparty.name) · #\(doc.folio ?? "S/N") · \(CLPFormatter.formatDateCL(doc.issueDate))")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }

                    Spacer(minLength: 6)

                    VStack(alignment: .trailing, spacing: 4) {
                        CLPAmountText(amount: doc.totalAmount)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(.primary)
                        Image(systemName: "chevron.right")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.tertiary)
                    }
                }
            }
            .buttonStyle(.plain)

            if canApprove || canDiscard {
                HStack(spacing: 8) {
                    Spacer()
                    if canDiscard {
                        Button(role: .destructive) {
                            Task { await viewModel.quickDiscardDuplicate(doc, appState: appState) }
                        } label: {
                            Text(isActing ? "…" : "Descartar duplicado")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glass)
                        .tint(.kairoCrimson)
                        .disabled(isActing)
                    }
                    if canApprove {
                        Button {
                            Task { await viewModel.quickApprove(doc, appState: appState) }
                        } label: {
                            Text(isActing ? "…" : "Aprobar")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoEmerald)
                        .disabled(isActing)
                    }
                }
            }
        }
        .padding(12)
        .background(
            isSelectedInSplit ? Color.kairoCobalt.opacity(0.10) : Color.kairoCanvas,
            in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                .stroke(isSelectedInSplit ? Color.kairoCobalt : Color.clear, lineWidth: 1.5)
        )
    }

    // MARK: - Actividad Reciente

    private var recentActivityCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Actividad reciente", systemImage: "bolt.horizontal.circle.fill")
                    .font(.headline.weight(.semibold))
                Spacer()
                Button("Ver todo") {
                    isHistoryPresented = true
                }
                .font(.footnote.weight(.semibold))
            }

            if viewModel.traces.isEmpty {
                Text("Sin actividad registrada aún.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(Array(viewModel.traces.prefix(5))) { trace in
                    Button {
                        if let docId = trace.documentId {
                            Task { await appState.openDocument(id: docId) }
                        }
                    } label: {
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: traceIcon(trace))
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(traceColor(trace))
                                .frame(width: 28, height: 28)
                                .background(traceColor(trace).opacity(0.14), in: Circle())

                            VStack(alignment: .leading, spacing: 2) {
                                Text(traceTitle(trace))
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.primary)
                                Text(trace.summary)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                                Text(CLPFormatter.formatDateCL(trace.createdAt))
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                            }
                            Spacer(minLength: 4)
                        }
                        .padding(.vertical, 4)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private func openDocumentAdaptively(_ doc: DocumentDTO) {
        if horizontalSizeClass == .regular {
            viewModel.selectedSplitDocumentId = doc.id
        } else {
            appState.openDocument(doc)
        }
    }

    private func traceIcon(_ t: AgentTraceDTO) -> String {
        if t.decision == "BLOCK" || t.decision == "WARN" { return "exclamationmark.shield.fill" }
        if t.decision == "LEARNED" { return "brain.head.profile" }
        if t.agentName == "AUDITOR" { return "checkmark.shield.fill" }
        return "doc.text.fill"
    }

    private func traceColor(_ t: AgentTraceDTO) -> Color {
        if t.decision == "BLOCK" { return .kairoCrimson }
        if t.decision == "WARN" { return .kairoAmber }
        if t.decision == "LEARNED" { return .kairoCobalt }
        return .kairoEmerald
    }

    private func traceTitle(_ t: AgentTraceDTO) -> String {
        if t.agentName == "AUDITOR" { return "Verificación de proveedor" }
        if t.agentName == "REVIEWER" { return "Revisión de documento" }
        return "Regla y seguimiento"
    }
}

// MARK: - Supporting Dashboard & Shell Sheets

struct RecentMovementsSheet: View {
    @Environment(\.dismiss) private var dismiss
    let availableCash: Int?
    let transactions: [RecentBankTxDTO]

    var body: some View {
        NavigationStack {
            List {
                if let availableCash {
                    Section {
                        HStack {
                            Label("Caja disponible", systemImage: "wallet.bifold.fill")
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            CLPAmountText(amount: availableCash, showCurrencySuffix: true)
                                .font(.headline.weight(.bold))
                        }
                    }
                }

                Section("Últimos movimientos bancarios") {
                    if transactions.isEmpty {
                        Text("No hay movimientos bancarios registrados.")
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(transactions) { tx in
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: tx.amount > 0 ? "arrow.down.left.circle.fill" : "arrow.up.right.circle.fill")
                                    .foregroundStyle(tx.amount > 0 ? Color.kairoEmerald : .secondary)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(tx.description)
                                        .font(.subheadline.weight(.medium))
                                        .lineLimit(2)
                                    HStack(spacing: 6) {
                                        Text(CLPFormatter.formatDateCL(tx.date))
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                        StatusBadge(status: tx.status)
                                    }
                                }
                                Spacer(minLength: 6)
                                CLPAmountText(amount: tx.amount, showPlusSign: true)
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(tx.amount > 0 ? Color.kairoEmerald : .primary)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Movimientos de cuenta")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Listo") { dismiss() }
                }
            }
        }
    }
}

struct ActivityHistorySheet: View {
    @Environment(\.dismiss) private var dismiss
    let traces: [AgentTraceDTO]
    let onSelectDocument: (String) -> Void

    var body: some View {
        NavigationStack {
            List {
                if traces.isEmpty {
                    KairoEmptyStateView(
                        title: "Sin historial",
                        systemImage: "clock",
                        description: "Aún no hay revisiones automáticas registradas."
                    )
                } else {
                    ForEach(traces) { trace in
                        Button {
                            if let docId = trace.documentId {
                                onSelectDocument(docId)
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(trace.agentName == "AUDITOR" ? "Verificación de proveedor" : trace.agentName == "REVIEWER" ? "Revisión de documento" : "Regla y seguimiento")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.primary)
                                    Spacer()
                                    Text(CLPFormatter.formatDateCL(trace.createdAt))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Text(trace.summary)
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Historial de revisiones")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }
}

struct TreasuryAlertsSheet: View {
    @Environment(\.dismiss) private var dismiss
    let alerts: [DocumentDTO]
    let onSelect: (DocumentDTO) -> Void

    var body: some View {
        NavigationStack {
            List {
                if alerts.isEmpty {
                    KairoEmptyStateView(
                        title: "Sin avisos pendientes",
                        systemImage: "checkmark.shield.fill",
                        description: "No hay documentos que requieran intervención."
                    )
                } else {
                    ForEach(alerts) { doc in
                        Button {
                            onSelect(doc)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(doc.counterparty.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.primary)
                                    Text("\(doc.docType) #\(doc.folio ?? "S/N")")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                VStack(alignment: .trailing, spacing: 4) {
                                    CLPAmountText(amount: doc.totalAmount)
                                        .font(.subheadline.weight(.bold))
                                        .foregroundStyle(.primary)
                                    StatusBadge(status: doc.status)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("Avisos de tesorería")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }
}

struct AccountProfileSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Bindable var appState: AppState
    @State private var isServerSheetPresented = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Usuario activo") {
                    LabeledContent("Nombre", value: appState.user?.name ?? "—")
                    LabeledContent("Correo", value: appState.user?.email ?? "—")
                    if let role = appState.user?.role {
                        LabeledContent("Rol") {
                            RolePill(role: role)
                        }
                    }
                }

                Section("Empresa") {
                    LabeledContent("Razón social", value: appState.organization?.name ?? "—")
                    LabeledContent("RUT", value: appState.organization?.rut ?? "—")
                    LabeledContent("WhatsApp", value: appState.waConnected ? "Conectado" : "Croma & Gemini")
                }

                Section("Privacidad y seguridad") {
                    Toggle("Pedir \(BiometricAuthService.biometryLabel()) al revelar saldo", isOn: $appState.requireBiometricsForBalance)
                    Button {
                        isServerSheetPresented = true
                    } label: {
                        LabeledContent("Servidor backend", value: appState.serverURLString)
                    }
                }

                Section {
                    Button(role: .destructive) {
                        Task {
                            dismiss()
                            await appState.logout()
                        }
                    } label: {
                        Label("Cerrar sesión", systemImage: "rectangle.portrait.and.arrow.right")
                    }
                }
            }
            .navigationTitle("Perfil y empresa")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Listo") { dismiss() }
                }
            }
            .sheet(isPresented: $isServerSheetPresented) {
                ServerConfigSheet(appState: appState)
            }
        }
    }
}
