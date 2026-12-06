import KairoDomain
import KairoNetworking
import SwiftUI
import UIKit

struct PayablesHubView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    @State private var viewModel = PayablesViewModel()

    @State private var isNewInvoicePresented = false
    @State private var isNewFundPresented = false
    @State private var isPayrollPresented = false
    @State private var payrollTargetIds: [String]?
    @State private var isPaykuPayoutPresented = false
    @State private var paykuTargetIds: [String]?
    @State private var completingCapture: CaptureItemDTO?

    let onOpenFieldPortal: () -> Void

    private var canPayOrExport: Bool {
        appState.effectivePermissions.canExportPayroll
    }

    private var canApprove: Bool {
        appState.effectivePermissions.canApproveDocuments
    }

    var body: some View {
        NavigationStack {
            Group {
                if horizontalSizeClass == .regular {
                    // iPhone Duo Unfolded: Primary list ↔ Secondary Live Document Inspector
                    ArrangementView {
                        primaryHubContent
                    } secondary: {
                        duoInspectorPane
                            .splitArrangementLayoutRatio(0.44)
                    }
                    .arrangementViewStyle(.split)
                } else {
                    primaryHubContent
                }
            }
            .navigationTitle("Facturas y gastos")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isNewInvoicePresented = true
                    } label: {
                        Label("Ingresar factura", systemImage: "plus")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
                .axisBehavior(.verticalPreferred)

                if canPayOrExport {
                    ToolbarSpacer(.fixed, placement: .topBarTrailing)
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu {
                            Button {
                                paykuTargetIds = viewModel.selectedIds.isEmpty ? nil : Array(viewModel.selectedIds)
                                isPaykuPayoutPresented = true
                            } label: {
                                Label(
                                    "Pagar con Payku (\(viewModel.selectedIds.isEmpty ? viewModel.approvedApCount : viewModel.selectedIds.count))",
                                    systemImage: "paperplane.fill"
                                )
                            }
                            .disabled(viewModel.approvedApCount == 0 && viewModel.selectedIds.isEmpty)

                            Button {
                                payrollTargetIds = viewModel.selectedIds.isEmpty ? nil : Array(viewModel.selectedIds)
                                isPayrollPresented = true
                            } label: {
                                Label(
                                    "Exportar nómina bancaria (\(viewModel.selectedIds.isEmpty ? viewModel.approvedApCount : viewModel.selectedIds.count))",
                                    systemImage: "arrow.down.doc"
                                )
                            }
                            .disabled(viewModel.approvedApCount == 0 && viewModel.selectedIds.isEmpty)

                            Divider()

                            Button {
                                isNewFundPresented = true
                            } label: {
                                Label("Asignar fondo por rendir", systemImage: "folder.badge.plus")
                            }

                            Button(action: onOpenFieldPortal) {
                                Label("Abrir Portal Rendiciones", systemImage: "camera.viewfinder")
                            }
                        } label: {
                            Label("Pagos y nómina", systemImage: "ellipsis.circle")
                        }
                    }
                    .axisBehavior(.verticalPreferred)
                }
            }
            .sheet(isPresented: $isNewInvoicePresented) {
                NewInvoiceSheet(appState: appState) {
                    Task { await viewModel.load(appState: appState) }
                }
            }
            .sheet(isPresented: $isNewFundPresented) {
                NewFundSheet(appState: appState) {
                    Task { await viewModel.load(appState: appState) }
                }
            }
            .sheet(isPresented: $isPayrollPresented) {
                PayrollExportSheet(
                    appState: appState,
                    viewModel: viewModel,
                    targetIds: payrollTargetIds
                ) {
                    viewModel.selectedIds.removeAll()
                    Task { await viewModel.load(appState: appState) }
                }
            }
            .sheet(isPresented: $isPaykuPayoutPresented) {
                PaykuPayoutSheet(
                    appState: appState,
                    eligibleDocs: viewModel.eligiblePaykuDocuments(from: paykuTargetIds)
                ) {
                    viewModel.selectedIds.removeAll()
                    Task { await viewModel.load(appState: appState) }
                }
            }
            .sheet(item: $completingCapture) { capture in
                CompleteCaptureSheet(appState: appState, capture: capture) {
                    Task { await viewModel.load(appState: appState) }
                }
            }
            .task(id: appState.refreshVersion) {
                await viewModel.load(appState: appState)
            }
        }
    }

    // MARK: - Primary Scroll Content

    private var primaryHubContent: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if let wallet = viewModel.paykuWallet {
                    paykuWalletBar(wallet)
                }

                Picker("Vista de egresos", selection: $viewModel.activeTab) {
                    Text("Facturas (\(viewModel.apDocuments.count))").tag(PayablesViewModel.SubTab.ap)
                    Text("Fondos (\(viewModel.funds.count))").tag(PayablesViewModel.SubTab.funds)
                    Text("WhatsApp (\(viewModel.captures.count))").tag(PayablesViewModel.SubTab.whatsapp)
                }
                .pickerStyle(.segmented)

                if let err = viewModel.errorMessage {
                    HStack(spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(Color.kairoCrimson)
                        Text(err)
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                        Spacer()
                    }
                    .padding(12)
                    .background(Color.kairoCrimson.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }

                switch viewModel.activeTab {
                case .ap:
                    apSection
                case .funds:
                    fundsSection
                case .whatsapp:
                    whatsappSection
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
        .safeAreaInset(edge: .bottom) {
            if !viewModel.selectedIds.isEmpty && viewModel.activeTab == .ap {
                KairoGlassBatchBar(
                    selectedCount: viewModel.selectedIds.count,
                    selectedTotalClp: viewModel.selectedTotalClp,
                    canPay: canPayOrExport,
                    canApprove: canApprove,
                    onPayku: {
                        paykuTargetIds = Array(viewModel.selectedIds)
                        isPaykuPayoutPresented = true
                    },
                    onPayroll: {
                        payrollTargetIds = Array(viewModel.selectedIds)
                        isPayrollPresented = true
                    },
                    onApprove: {
                        Task { await viewModel.batchApprove(appState: appState) }
                    },
                    onClear: {
                        viewModel.selectedIds.removeAll()
                    }
                )
                .padding(.bottom, 8)
            }
        }
    }

    // MARK: - Duo Secondary Inspector Pane

    @ViewBuilder
    private var duoInspectorPane: some View {
        if let doc = viewModel.selectedSplitDocument {
            DocumentInspectorView(
                document: doc,
                ocThresholdClp: appState.ocThresholdClp,
                isEmbeddedInSplit: true,
                onUpdated: { _ in
                    Task { await viewModel.load(appState: appState) }
                }
            )
            .id(doc.id)
        } else {
            KairoEmptyStateView(
                title: "Selecciona un documento",
                systemImage: "doc.text.magnifyingglass",
                description: "Toca una factura o boleta de fondo para revisar su comprobante, riesgo Croma y aprobarla al instante."
            )
            .background(Color.kairoCanvas)
        }
    }

    // MARK: - Payku Wallet Bar

    private func paykuWalletBar(_ wallet: PaykuWalletDTO) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                walletSummary(wallet)
                Spacer(minLength: 6)
                syncPaykuButton
            }
            VStack(alignment: .leading, spacing: 8) {
                walletSummary(wallet)
                syncPaykuButton
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(Color.kairoCobalt.opacity(0.22), lineWidth: 1)
        )
    }

    private func walletSummary(_ wallet: PaykuWalletDTO) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "wallet.bifold.fill")
                .foregroundStyle(Color.kairoCobalt)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text("Payku Wallet")
                        .font(.caption.weight(.bold))
                    if wallet.isSandbox {
                        Text("SANDBOX")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                    }
                }
                HStack(spacing: 4) {
                    Text("Disponible:")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    CLPAmountText(amount: wallet.amountAvailable)
                        .font(.subheadline.weight(.bold))
                }
            }
        }
    }

    private var syncPaykuButton: some View {
        Button {
            Task { await viewModel.syncPayku(appState: appState) }
        } label: {
            Label(viewModel.isSyncingPayku ? "Verificando…" : "Verificar Payku", systemImage: "arrow.clockwise")
                .font(.caption.weight(.semibold))
        }
        .buttonStyle(.glass)
        .disabled(viewModel.isSyncingPayku)
    }

    // MARK: - Tab 1: AP Invoices

    private var apSection: some View {
        VStack(spacing: 12) {
            // Search & Status Filter Bar
            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("Proveedor, RUT o folio", text: $viewModel.searchQuery)
                        .font(.subheadline)
                        .autocorrectionDisabled()
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 9)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))

                Menu {
                    Picker("Estado", selection: $viewModel.statusFilter) {
                        Text("Todos").tag("all")
                        Text("Aprobadas").tag("APPROVED")
                        Text("En nómina").tag("SCHEDULED")
                        Text("Por revisar").tag("REVIEW")
                        Text("Bloqueadas").tag("BLOCKED")
                        Text("Pagadas").tag("PAID")
                        Text("Pendientes").tag("PENDING")
                        Text("Rechazadas").tag("REJECTED")
                    }
                } label: {
                    Image(systemName: viewModel.statusFilter == "all" ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                        .font(.title3)
                        .frame(minWidth: KairoSpacing.minTouchTarget, minHeight: KairoSpacing.minTouchTarget)
                }
                .buttonStyle(.glass)
                .accessibilityLabel("Filtrar por estado")
            }

            if !viewModel.filteredApDocuments.isEmpty && (canPayOrExport || canApprove) {
                HStack {
                    Button {
                        viewModel.toggleSelectAll()
                    } label: {
                        Label(
                            viewModel.allFilteredSelected ? "Deseleccionar todas" : "Seleccionar todas (\(viewModel.filteredApDocuments.count))",
                            systemImage: viewModel.allFilteredSelected ? "checkmark.circle.fill" : "circle"
                        )
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.kairoCobalt)
                    }
                    Spacer()
                }
            }

            if viewModel.isLoading && viewModel.apDocuments.isEmpty {
                VStack(spacing: 10) {
                    ForEach(0..<4, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: KairoRadius.md)
                            .fill(Color.kairoSurface)
                            .frame(height: 82)
                    }
                }
                .kairoSkeleton(true)
            } else if viewModel.filteredApDocuments.isEmpty {
                KairoEmptyStateView(
                    title: "Sin facturas",
                    systemImage: "doc.text",
                    description: "No hay facturas de proveedores para los filtros actuales.",
                    actionTitle: "Ingresar factura"
                ) {
                    isNewInvoicePresented = true
                }
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(viewModel.filteredApDocuments) { doc in
                        apInvoiceCard(doc)
                    }
                }
            }
        }
    }

    private func apInvoiceCard(_ doc: DocumentDTO) -> some View {
        let isSelected = viewModel.selectedIds.contains(doc.id)
        let isSplitActive = horizontalSizeClass == .regular && viewModel.selectedSplitDocumentId == doc.id

        return HStack(alignment: .top, spacing: 10) {
            if canPayOrExport || canApprove {
                Button {
                    viewModel.toggleSelect(doc.id)
                } label: {
                    Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(isSelected ? Color.kairoCobalt : .secondary)
                        .frame(minWidth: 34, minHeight: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isSelected ? "Quitar selección de factura \(doc.folio ?? "")" : "Seleccionar factura \(doc.folio ?? "")")
            }

            Button {
                openDocAdaptively(doc)
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(doc.counterparty.name)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.primary)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)

                            Text("\(doc.docType) #\(doc.folio ?? "S/N") · \(doc.counterparty.rut)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                                .lineLimit(1)
                        }

                        Spacer(minLength: 4)

                        CLPAmountText(amount: doc.totalAmount)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(.primary)
                    }

                    KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                        StatusBadge(status: doc.status)
                        RiskBadge(level: doc.counterparty.cromaRiskLevel)

                        if doc.isFactoringCeded {
                            Label("Ley 19.983 → \(doc.factoringEntity ?? "Factoring")", systemImage: "exclamationmark.shield.fill")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(Color.kairoCrimson)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color.kairoCrimson.opacity(0.12), in: Capsule())
                        }

                        if doc.duplicateStatus != "NONE" {
                            Text("Duplicado (\(doc.duplicateStatus))")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(Color.kairoCrimson)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color.kairoCrimson.opacity(0.12), in: Capsule())
                        }
                    }

                    Text("\(CLPFormatter.formatDateCL(doc.issueDate)) · \(doc.category ?? "General")")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
        }
        .padding(12)
        .background(
            isSplitActive ? Color.kairoCobalt.opacity(0.09) : Color.kairoSurface,
            in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(isSplitActive ? Color.kairoCobalt : (isSelected ? Color.kairoCobalt.opacity(0.45) : Color.clear), lineWidth: 1.5)
        )
    }

    // MARK: - Tab 2: Fondos por Rendir

    private var fundsSection: some View {
        VStack(spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Fondos por rendir")
                        .font(.headline.weight(.semibold))
                    Text("Caja chica y anticipos en terreno.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if appState.user?.role != .submitter {
                    Button {
                        isNewFundPresented = true
                    } label: {
                        Label("Asignar fondo", systemImage: "plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
            }

            if viewModel.funds.isEmpty {
                KairoEmptyStateView(
                    title: "Sin fondos asignados",
                    systemImage: "folder",
                    description: "Asigna un fondo por rendir a un responsable de obra o compras."
                )
            } else {
                LazyVStack(spacing: 12) {
                    ForEach(viewModel.funds) { fund in
                        fundCard(fund)
                    }
                }
            }
        }
    }

    private func fundCard(_ fund: FundDetailDTO) -> some View {
        let remaining = fund.budgetAmount - fund.spentAmount
        let progress = Double(min(fund.spentAmount, max(1, fund.budgetAmount))) / Double(max(1, fund.budgetAmount))
        let isClosed = fund.status == "CLOSED"

        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(fund.code)
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                        StatusBadge(status: isClosed ? "CLOSED" : "OPEN")
                    }
                    Text(fund.name)
                        .font(.headline.weight(.semibold))
                    Text("Responsable: \(fund.ownerName)\(fund.ownerRut != nil ? " · \(fund.ownerRut!)" : "")")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if let closing = fund.closingDate {
                        Text("Cierre previsto: \(CLPFormatter.formatDateCL(closing))")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 4)
            }

            // Progress bar
            VStack(spacing: 6) {
                HStack {
                    Text("Rendido: \(CLPFormatter.formatCLP(fund.spentAmount)) / \(CLPFormatter.formatCLP(fund.budgetAmount))")
                        .font(.caption.weight(.medium))
                        .monospacedDigit()
                    Spacer()
                    Text("\(remaining >= 0 ? "Disp." : "Exced.") \(CLPFormatter.formatCLP(abs(remaining)))")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(remaining < 0 ? Color.kairoCrimson : Color.kairoEmerald)
                        .monospacedDigit()
                }
                ProgressView(value: progress)
                    .tint(remaining < 0 ? Color.kairoCrimson : Color.kairoCobalt)
            }

            if isClosed {
                Text(
                    remaining > 0
                        ? "Liquidación: Colaborador debe devolver \(CLPFormatter.formatCLP(remaining)) a tesorería."
                        : remaining < 0
                        ? "Liquidación: Empresa debe reembolsar \(CLPFormatter.formatCLP(abs(remaining))) al colaborador."
                        : "Liquidación: Fondo rendido exactamente al 100% ($0 diferencia)."
                )
                .font(.caption.weight(.medium))
                .foregroundStyle(Color.kairoCobalt)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.kairoCobalt.opacity(0.08), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }

            // Actions (Share Portal Link / PIN / Close-Reopen)
            if appState.user?.role != .submitter {
                KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                    if let portalUrl = fund.portalUrl, !isClosed {
                        Button {
                            UIPasteboard.general.string = portalUrl
                            appState.showToast("Enlace firmado copiado\(fund.accessPin != nil ? " · PIN \(fund.accessPin!)" : "")")
                        } label: {
                            Label(
                                fund.accessPin != nil ? "Copiar link · PIN \(fund.accessPin!)" : "Copiar link",
                                systemImage: "doc.on.doc"
                            )
                            .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glass)

                        if let url = URL(string: portalUrl) {
                            ShareLink(item: url) {
                                Label("Compartir", systemImage: "square.and.arrow.up")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.glass)
                        }
                    }

                    Button {
                        Task { await viewModel.toggleFundStatus(fund, appState: appState) }
                    } label: {
                        Label(isClosed ? "Reabrir" : "Cerrar fondo", systemImage: isClosed ? "lock.open" : "lock")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .disabled(viewModel.isBusy)
                }
            }

            // Nested boletas
            Divider()

            VStack(alignment: .leading, spacing: 6) {
                Text("Boletas rendidas (\(fund.documents.count))")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)

                if fund.documents.isEmpty {
                    Text("Sin rendiciones aún.")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                } else {
                    ForEach(fund.documents) { doc in
                        Button {
                            openDocAdaptively(doc)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(doc.counterparty.name) #\(doc.folio ?? "S/N")")
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.primary)
                                    if doc.duplicateStatus != "NONE" {
                                        Text("DUPLICADO")
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(Color.kairoCrimson)
                                    }
                                }
                                Spacer()
                                CLPAmountText(amount: doc.totalAmount)
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.primary)
                                Image(systemName: "chevron.right")
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                            }
                            .padding(.vertical, 6)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Tab 3: WhatsApp Captures

    private var whatsappSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Recibidos por WhatsApp")
                    .font(.headline.weight(.semibold))
                Text("Fotos y PDFs reenviados al número vinculado.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if viewModel.captures.isEmpty {
                KairoEmptyStateView(
                    title: "Sin capturas de WhatsApp",
                    systemImage: "message",
                    description: "Envía una foto o PDF al WhatsApp conectado para que aparezca aquí automáticamente."
                )
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(viewModel.captures) { capture in
                        let linked = viewModel.linkedDocument(for: capture)
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: capture.mimeType == "application/pdf" ? "doc.richtext.fill" : "photo.fill")
                                    .font(.title3)
                                    .foregroundStyle(Color.kairoEmerald)
                                    .frame(width: 36, height: 36)
                                    .background(Color.kairoEmerald.opacity(0.14), in: RoundedRectangle(cornerRadius: 8))

                                VStack(alignment: .leading, spacing: 3) {
                                    Text(capture.document?.counterparty.name ?? "Documento en revisión")
                                        .font(.subheadline.weight(.semibold))
                                    Text(
                                        capture.document != nil
                                            ? "\(capture.document!.counterparty.rut) · #\(capture.document!.folio ?? "S/N") · \(CLPFormatter.formatDateCL(capture.createdAt))"
                                            : "Faltan datos por completar · \(CLPFormatter.formatDateCL(capture.createdAt))"
                                    )
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                                }

                                Spacer(minLength: 4)

                                if let linkedAmount = capture.document?.totalAmount {
                                    CLPAmountText(amount: linkedAmount)
                                        .font(.subheadline.weight(.bold))
                                }
                            }

                            HStack {
                                StatusBadge(status: capture.document?.status ?? capture.status)
                                Spacer()
                                if let linked {
                                    Button("Ver detalle") {
                                        openDocAdaptively(linked)
                                    }
                                    .font(.caption.weight(.semibold))
                                    .buttonStyle(.glass)
                                } else {
                                    Button {
                                        completingCapture = capture
                                    } label: {
                                        Label("Completar datos", systemImage: "pencil")
                                            .font(.caption.weight(.semibold))
                                    }
                                    .buttonStyle(.glassProminent)
                                    .tint(.kairoCobalt)
                                }
                            }
                        }
                        .padding(12)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }
                }
            }
        }
    }

    private func openDocAdaptively(_ doc: DocumentDTO) {
        if horizontalSizeClass == .regular {
            viewModel.selectedSplitDocumentId = doc.id
        } else {
            appState.openDocument(doc)
        }
    }
}
