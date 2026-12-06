import KairoDomain
import KairoNetworking
import QuickLook
import SwiftUI

struct AccountingHubView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel = AccountingViewModel()

    @State private var expandedEntryIds: Set<String> = []
    @State private var isNewAccountPresented = false
    @State private var isNewCostCenterPresented = false
    @State private var quickLookURL: URL?

    let wrapInNavigationStack: Bool

    init(wrapInNavigationStack: Bool = true) {
        self.wrapInNavigationStack = wrapInNavigationStack
    }

    private var canWriteAccounting: Bool {
        appState.user?.role == .admin || appState.user?.role == .treasurer
    }

    var body: some View {
        Group {
            if wrapInNavigationStack {
                NavigationStack {
                    mainScroll
                }
            } else {
                mainScroll
            }
        }
        .sheet(isPresented: $isNewAccountPresented) {
            NewAccountSheet(appState: appState, viewModel: viewModel)
        }
        .sheet(isPresented: $isNewCostCenterPresented) {
            NewCostCenterSheet(appState: appState, viewModel: viewModel)
        }
        .quickLookPreview($quickLookURL)
        .task(id: appState.refreshVersion) {
            await viewModel.load(appState: appState)
        }
    }

    private var mainScroll: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if let summary = viewModel.summary {
                    summaryCard(summary)
                }

                if let exportedURL = viewModel.exportedFileURL {
                    HStack(spacing: 8) {
                        Label(exportedURL.lastPathComponent, systemImage: "doc.text.fill")
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                        Spacer()
                        Button {
                            quickLookURL = exportedURL
                        } label: {
                            Image(systemName: "eye")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glass)

                        ShareLink(item: exportedURL) {
                            Label("Compartir", systemImage: "square.and.arrow.up")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                    }
                    .padding(12)
                    .background(Color.kairoEmerald.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.md))
                }

                Picker("Sección contable", selection: $viewModel.activeTab) {
                    ForEach(AccountingViewModel.SubTab.allCases, id: \.self) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .pickerStyle(.segmented)

                switch viewModel.activeTab {
                case .entries:
                    entriesSection
                case .accounts:
                    accountsSection
                case .costCenters:
                    costCentersSection
                case .audit:
                    auditSection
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
        .navigationTitle("Contabilidad y ERP")
        .toolbar {
            if canWriteAccounting {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await viewModel.centralizeDocuments(appState: appState) }
                    } label: {
                        Label("Centralizar", systemImage: "wand.and.stars")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                    .disabled(viewModel.isBusy)
                }
                .axisBehavior(.verticalPreferred)

                ToolbarSpacer(.fixed, placement: .topBarTrailing)

                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Section("Exportar Puente ERP (CSV)") {
                            Button("Nubox Chile") {
                                Task { await viewModel.exportErp(format: "NUBOX", appState: appState) }
                            }
                            Button("Softland ERP") {
                                Task { await viewModel.exportErp(format: "SOFTLAND", appState: appState) }
                            }
                            Button("Defontana") {
                                Task { await viewModel.exportErp(format: "DEFONTANA", appState: appState) }
                            }
                            Button("Estándar CSV") {
                                Task { await viewModel.exportErp(format: "STANDARD", appState: appState) }
                            }
                        }

                        Divider()

                        Button {
                            isNewAccountPresented = true
                        } label: {
                            Label("Nueva cuenta contable", systemImage: "plus.rectangle.on.folder")
                        }

                        Button {
                            isNewCostCenterPresented = true
                        } label: {
                            Label("Nuevo centro de costo", systemImage: "folder.badge.plus")
                        }
                    } label: {
                        Label("Exportar ERP", systemImage: "square.and.arrow.up.circle")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }

    private func summaryCard(_ summary: AccountingSummaryDTO) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(summary.entriesCount) asientos registrados")
                        .font(.headline.weight(.bold))
                    Text("\(summary.pendingDocsCount) documento(s) listo(s) para centralizar")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Label(
                    summary.allBalanced ? "Cuadrado" : "Descuadrado",
                    systemImage: summary.allBalanced ? "checkmark.seal.fill" : "exclamationmark.triangle.fill"
                )
                .font(.caption.weight(.bold))
                .foregroundStyle(summary.allBalanced ? Color.kairoEmerald : Color.kairoCrimson)
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background((summary.allBalanced ? Color.kairoEmerald : Color.kairoCrimson).opacity(0.14), in: Capsule())
            }

            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Total Debe")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    CLPAmountText(amount: summary.totalDebit)
                        .font(.subheadline.weight(.bold))
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text("Total Haber")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    CLPAmountText(amount: summary.totalCredit)
                        .font(.subheadline.weight(.bold))
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Tab 1: Journal Entries

    private var entriesSection: some View {
        Group {
            if viewModel.entries.isEmpty {
                KairoEmptyStateView(
                    title: "Sin asientos contables",
                    systemImage: "book.closed",
                    description: "Centraliza tus facturas y rendiciones aprobadas para generar asientos cuadrados de partida doble.",
                    actionTitle: canWriteAccounting ? "Centralizar ahora" : nil
                ) {
                    Task { await viewModel.centralizeDocuments(appState: appState) }
                }
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(viewModel.entries) { entry in
                        let expanded = expandedEntryIds.contains(entry.id)
                        VStack(alignment: .leading, spacing: 8) {
                            Button {
                                withAnimation(.spring(duration: 0.22)) {
                                    if expanded { expandedEntryIds.remove(entry.id) }
                                    else { expandedEntryIds.insert(entry.id) }
                                }
                            } label: {
                                HStack(alignment: .top, spacing: 8) {
                                    VStack(alignment: .leading, spacing: 3) {
                                        HStack(spacing: 6) {
                                            Text("Asiento #\(entry.entryNumber)")
                                                .font(.caption.weight(.bold))
                                                .foregroundStyle(Color.kairoCobalt)
                                            if let fmt = entry.exportedFormat {
                                                Text(fmt)
                                                    .font(.caption2.weight(.bold))
                                                    .foregroundStyle(Color.kairoEmerald)
                                                    .padding(.horizontal, 6)
                                                    .padding(.vertical, 2)
                                                    .background(Color.kairoEmerald.opacity(0.12), in: Capsule())
                                            }
                                        }
                                        Text(entry.gloss)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(.primary)
                                            .multilineTextAlignment(.leading)
                                        Text("\(CLPFormatter.formatDateCL(entry.date)) · \(entry.lines.count) líneas")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    VStack(alignment: .trailing, spacing: 3) {
                                        CLPAmountText(amount: entry.totalDebit)
                                            .font(.subheadline.weight(.bold))
                                            .foregroundStyle(.primary)
                                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                                            .font(.caption2)
                                            .foregroundStyle(.tertiary)
                                    }
                                }
                            }
                            .buttonStyle(.plain)

                            if expanded {
                                Divider()
                                ForEach(entry.lines) { line in
                                    HStack(alignment: .top, spacing: 8) {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text("\(line.account.code) · \(line.account.name)")
                                                .font(.caption.weight(.semibold))
                                            Text(line.description)
                                                .font(.caption2)
                                                .foregroundStyle(.secondary)
                                            if let cc = line.costCenter {
                                                Text("CC: \(cc.code) \(cc.name)")
                                                    .font(.caption2)
                                                    .foregroundStyle(Color.kairoCobalt)
                                            }
                                        }
                                        Spacer()
                                        VStack(alignment: .trailing, spacing: 2) {
                                            if line.debit > 0 {
                                                Text("D \(CLPFormatter.formatCLP(line.debit))")
                                                    .font(.caption.weight(.bold))
                                                    .monospacedDigit()
                                            }
                                            if line.credit > 0 {
                                                Text("H \(CLPFormatter.formatCLP(line.credit))")
                                                    .font(.caption.weight(.bold))
                                                    .foregroundStyle(.secondary)
                                                    .monospacedDigit()
                                            }
                                        }
                                    }
                                    .padding(.vertical, 2)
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

    // MARK: - Tab 2: Chart of Accounts

    private var accountsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            if canWriteAccounting {
                HStack {
                    Text("Plan de cuentas chileno (\(viewModel.accounts.count))")
                        .font(.subheadline.weight(.bold))
                    Spacer()
                    Button {
                        isNewAccountPresented = true
                    } label: {
                        Label("Nueva", systemImage: "plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                }
            }

            LazyVStack(spacing: 8) {
                ForEach(viewModel.accounts) { acc in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(acc.code) · \(acc.name)")
                                .font(.subheadline.weight(.semibold))
                            if let map = acc.categoryMap, !map.isEmpty {
                                Text("Mapeo categoría: \(map)")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        Text(acc.type)
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(Color.kairoCobalt.opacity(0.10), in: Capsule())
                    }
                    .padding(12)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }
            }
        }
    }

    // MARK: - Tab 3: Cost Centers

    private var costCentersSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            if canWriteAccounting {
                HStack {
                    Text("Centros de costo (\(viewModel.costCenters.count))")
                        .font(.subheadline.weight(.bold))
                    Spacer()
                    Button {
                        isNewCostCenterPresented = true
                    } label: {
                        Label("Nuevo", systemImage: "plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                }
            }

            LazyVStack(spacing: 8) {
                ForEach(viewModel.costCenters) { cc in
                    HStack {
                        Text(cc.code)
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                        Text(cc.name)
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                    }
                    .padding(12)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }
            }
        }
    }

    // MARK: - Tab 4: Audit Log

    private var auditSection: some View {
        LazyVStack(spacing: 8) {
            ForEach(viewModel.auditLogs) { log in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(log.action)
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                        Spacer()
                        Text(CLPFormatter.formatDateCL(log.createdAt))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Text(log.summary)
                        .font(.caption)
                    Text("\(log.userName) · \(log.userRole)")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }
        }
    }
}

// MARK: - Accounting Sheets

private struct NewAccountSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: AccountingViewModel

    @State private var code = ""
    @State private var name = ""
    @State private var type = "EXPENSE"
    @State private var categoryMap = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Nueva cuenta contable") {
                    TextField("Código (ej. 5.1.08)", text: $code)
                        .monospacedDigit()
                    TextField("Nombre (ej. Arriendo Equipos)", text: $name)
                    Picker("Tipo", selection: $type) {
                        Text("Gasto (EXPENSE)").tag("EXPENSE")
                        Text("Activo (ASSET)").tag("ASSET")
                        Text("Pasivo (LIABILITY)").tag("LIABILITY")
                        Text("Ingreso (REVENUE)").tag("REVENUE")
                        Text("Patrimonio (EQUITY)").tag("EQUITY")
                    }
                    TextField("Categoría Kairo mapeada (opcional)", text: $categoryMap)
                }
            }
            .navigationTitle("Cuenta contable")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Crear") {
                        Task {
                            if await viewModel.createAccount(
                                code: code, name: name, type: type, categoryMap: categoryMap, appState: appState
                            ) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(code.isEmpty || name.isEmpty || viewModel.isBusy)
                }
            }
        }
    }
}

private struct NewCostCenterSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: AccountingViewModel

    @State private var code = ""
    @State private var name = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Nuevo centro de costo") {
                    TextField("Código (ej. CC-NORTE)", text: $code)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.characters)
                    TextField("Nombre (ej. Obra Norte)", text: $name)
                }
            }
            .navigationTitle("Centro de costo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Crear") {
                        Task {
                            if await viewModel.createCostCenter(code: code, name: name, appState: appState) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(code.isEmpty || name.isEmpty || viewModel.isBusy)
                }
            }
        }
    }
}
