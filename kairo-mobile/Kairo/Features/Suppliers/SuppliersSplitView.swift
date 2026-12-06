import KairoDomain
import KairoNetworking
import SwiftUI

struct SuppliersSplitView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    @State private var viewModel = SuppliersViewModel()
    @State private var isCompactDetailPresented = false
    @State private var isLookupSheetPresented = false
    @State private var bankEditorSupplier: SupplierDTO?
    @State private var safariURL: URL?

    let wrapInNavigationStack: Bool

    init(wrapInNavigationStack: Bool = true) {
        self.wrapInNavigationStack = wrapInNavigationStack
    }

    private var canEditSupplier: Bool {
        appState.user?.role != .submitter
    }

    var body: some View {
        Group {
            if wrapInNavigationStack {
                NavigationStack {
                    splitBody
                }
            } else {
                splitBody
            }
        }
        .sheet(isPresented: $isLookupSheetPresented) {
            AuditNewRutSheet(appState: appState, viewModel: viewModel) {
                if horizontalSizeClass != .regular {
                    isCompactDetailPresented = true
                }
            }
        }
        .sheet(item: $bankEditorSupplier) { sup in
            SupplierBankEditorSheet(appState: appState, viewModel: viewModel, supplier: sup)
        }
        .sheet(item: $viewModel.activeGraph) { graph in
            CorporateGraphCanvasView(graph: graph) {
                if let sup = viewModel.selectedSupplier {
                    Task { await viewModel.loadCorporateGraph(for: sup, forceRefresh: true, appState: appState) }
                }
            }
        }
        .sheet(item: $safariURL) { url in
            SafariViewerSheet(url: url)
        }
        .task(id: appState.refreshVersion) {
            await viewModel.load(appState: appState)
        }
    }

    private var splitBody: some View {
        DuoSplitContainer(
            splitRatio: 0.54,
            isCompactSecondaryPresented: $isCompactDetailPresented
        ) {
            suppliersListPane
        } secondary: {
            supplierDetailPane
        }
        .navigationTitle("Proveedores · Croma")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    isLookupSheetPresented = true
                } label: {
                    Label("Auditar RUT", systemImage: "shield.lefthalf.filled.badge.checkmark")
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoCobalt)
            }
            .axisBehavior(.verticalPreferred)
        }
    }

    // MARK: - Primary Pane: Supplier Directory

    private var suppliersListPane: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("Buscar proveedor o RUT", text: $viewModel.searchQuery)
                        .font(.subheadline)
                        .autocorrectionDisabled()
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 9)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))

                KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                    riskFilterChip("ALL", title: "Todos (\(viewModel.suppliers.count))")
                    riskFilterChip("HIGH", title: "Alto riesgo")
                    riskFilterChip("MEDIUM", title: "Medio")
                    riskFilterChip("LOW", title: "Bajo")
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                if viewModel.isLoading && viewModel.suppliers.isEmpty {
                    VStack(spacing: 10) {
                        ForEach(0..<4, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: KairoRadius.md)
                                .fill(Color.kairoSurface)
                                .frame(height: 76)
                        }
                    }
                    .kairoSkeleton(true)
                } else if viewModel.filteredSuppliers.isEmpty {
                    KairoEmptyStateView(
                        title: "Sin proveedores",
                        systemImage: "building.2",
                        description: "Audita cualquier RUT chileno en vivo con el Escudo Croma.",
                        actionTitle: "Auditar RUT"
                    ) {
                        isLookupSheetPresented = true
                    }
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(viewModel.filteredSuppliers) { sup in
                            supplierRow(sup)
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

    private func riskFilterChip(_ code: String, title: String) -> some View {
        let active = viewModel.riskFilter == code
        return Button {
            viewModel.riskFilter = code
        } label: {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(active ? .white : .primary)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(active ? Color.kairoCobalt : Color.kairoSurface, in: Capsule())
        }
        .buttonStyle(.plain)
    }

    private func supplierRow(_ sup: SupplierDTO) -> some View {
        let isSelected = horizontalSizeClass == .regular && viewModel.selectedSupplier?.id == sup.id
        let score = sup.parsedCromaReport?.riskScore

        return Button {
            viewModel.selectedSupplierId = sup.id
            if horizontalSizeClass != .regular {
                isCompactDetailPresented = true
            }
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(sup.name)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)

                    Text("\(sup.rut) · \(sup.documents.count) doc(s)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()

                    KairoFlowLayout(spacing: 6, lineSpacing: 4) {
                        RiskBadge(level: sup.cromaRiskLevel)
                        if BankAccountJSON.parse(sup.bankAccountInfo) != nil {
                            Label("Banco OK", systemImage: "building.columns")
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                Spacer(minLength: 4)

                if let score {
                    VStack(spacing: 1) {
                        Text("\(score)")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(scoreColor(score))
                            .monospacedDigit()
                        Text("/100")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }

                Image(systemName: "chevron.right")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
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
        .buttonStyle(.plain)
    }

    // MARK: - Secondary Pane: Full Escudo Croma Report

    @ViewBuilder
    private var supplierDetailPane: some View {
        if let sup = viewModel.selectedSupplier {
            let report = sup.parsedCromaReport
            let bank = BankAccountJSON.parse(sup.bankAccountInfo)

            ScrollView {
                VStack(alignment: .leading, spacing: KairoSpacing.md) {
                    // Header Card
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(sup.name)
                                    .font(.title3.weight(.bold))
                                Text(sup.rut)
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                            }
                            Spacer()
                            if horizontalSizeClass != .regular {
                                Button("Cerrar") { isCompactDetailPresented = false }
                                    .font(.caption.weight(.semibold))
                                    .buttonStyle(.glass)
                            }
                        }

                        KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                            RiskBadge(level: sup.cromaRiskLevel)
                            if let score = report?.riskScore {
                                Text("Score Croma: \(score)/100")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(scoreColor(score))
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 4)
                                    .background(scoreColor(score).opacity(0.14), in: Capsule())
                                    .monospacedDigit()
                            }
                            if let tier = report?.entityTier {
                                Text(tier)
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(Color.kairoCanvas, in: Capsule())
                            }
                        }

                        if let summary = report?.riskSummary {
                            Text(summary)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }

                        KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                            Button {
                                Task { await viewModel.reauditSupplier(sup, appState: appState) }
                            } label: {
                                if viewModel.auditingSupplierId == sup.id {
                                    ProgressView().controlSize(.small)
                                } else {
                                    Label("Re-auditar Croma", systemImage: "shield.checkered")
                                        .font(.caption.weight(.semibold))
                                }
                            }
                            .buttonStyle(.glassProminent)
                            .tint(.kairoCobalt)
                            .disabled(viewModel.auditingSupplierId == sup.id)

                            Button {
                                Task { await viewModel.loadCorporateGraph(for: sup, appState: appState) }
                            } label: {
                                if viewModel.loadingGraphSupplierId == sup.id {
                                    ProgressView().controlSize(.small)
                                } else {
                                    Label("Malla Societaria", systemImage: "point.3.connected.trianglepath.dotted")
                                        .font(.caption.weight(.semibold))
                                }
                            }
                            .buttonStyle(.glass)
                            .disabled(viewModel.loadingGraphSupplierId == sup.id)

                            if canEditSupplier {
                                Button {
                                    bankEditorSupplier = sup
                                } label: {
                                    Label("Cuenta bancaria", systemImage: "building.columns")
                                        .font(.caption.weight(.semibold))
                                }
                                .buttonStyle(.glass)
                            }
                        }
                    }
                    .padding(KairoSpacing.md)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))

                    // Bank Account Summary
                    VStack(alignment: .leading, spacing: 6) {
                        Label("Datos de transferencia", systemImage: "building.columns.fill")
                            .font(.subheadline.weight(.bold))
                        if let bank {
                            Text("\(bank.bank ?? "—") · \(bank.accountType ?? "Cuenta Corriente")")
                                .font(.subheadline.weight(.semibold))
                            Text("N° \(bank.accountNumber ?? "—")")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        } else {
                            Text("Sin cuenta bancaria registrada. Agrégala para incluir en nóminas y Payku.")
                                .font(.caption)
                                .foregroundStyle(Color.kairoAmber)
                        }
                    }
                    .padding(KairoSpacing.md)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))

                    // Croma Risk Factors
                    if let factors = report?.riskFactors, !factors.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Factores de evaluación")
                                .font(.subheadline.weight(.bold))
                            ForEach(Array(factors.enumerated()), id: \.offset) { _, factor in
                                HStack(alignment: .top, spacing: 8) {
                                    Image(systemName: factorIcon(factor.impact))
                                        .foregroundStyle(factorColor(factor.impact))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(factor.label)
                                            .font(.caption.weight(.bold))
                                        Text(factor.detail)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                        .padding(KairoSpacing.md)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }

                    // SII Profile
                    if let sii = report?.siiProfile {
                        VStack(alignment: .leading, spacing: 6) {
                            Label("Perfil Tributario SII", systemImage: "doc.text.magnifyingglass")
                                .font(.subheadline.weight(.bold))
                            if let start = sii.startActivitiesDate {
                                detailPair("Inicio actividades", value: start)
                            }
                            if let size = sii.sizeClassification {
                                detailPair("Tamaño empresa", value: size)
                            }
                            if let capital = sii.capital {
                                detailPair("Capital", value: capital)
                            }
                            if let commune = sii.commune {
                                detailPair("Comuna", value: commune)
                            }
                            if !sii.activities.isEmpty {
                                Text(sii.activities.prefix(3).joined(separator: " · "))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            if let urlStr = sii.primaryProfileUrl, let url = URL(string: urlStr) {
                                Button {
                                    safariURL = url
                                } label: {
                                    Label("Ver ficha fuente SII", systemImage: "safari")
                                        .font(.caption.weight(.semibold))
                                }
                                .buttonStyle(.glass)
                            }
                        }
                        .padding(KairoSpacing.md)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }

                    // CMF Sanctions
                    if let cmf = report?.cmfSanctions {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Label("Sanciones CMF", systemImage: "exclamationmark.shield.fill")
                                    .font(.subheadline.weight(.bold))
                                Spacer()
                                Text("\(cmf.total)")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(cmf.total > 0 ? Color.kairoCrimson : Color.kairoEmerald)
                            }
                            if cmf.items.isEmpty {
                                Text("Sin sanciones regulatorias registradas en CMF.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            } else {
                                ForEach(cmf.items.prefix(5)) { item in
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(item.subject)
                                            .font(.caption.weight(.semibold))
                                        if let resNum = item.resolutionNumber {
                                            Text("Res. \(resNum) · \(item.issuedAt ?? "")")
                                                .font(.caption2)
                                                .foregroundStyle(.secondary)
                                        }
                                        if let raw = item.documentUrl ?? item.sourceUrl, let url = URL(string: raw) {
                                            Button {
                                                safariURL = url
                                            } label: {
                                                Label("Abrir resolución PDF", systemImage: "doc.richtext")
                                                    .font(.caption2.weight(.semibold))
                                            }
                                            .buttonStyle(.glass)
                                        }
                                    }
                                    .padding(.vertical, 2)
                                }
                            }
                        }
                        .padding(KairoSpacing.md)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }

                    // PJUD Judicial Summary
                    if let pjud = report?.pjud {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("Poder Judicial (PJUD)", systemImage: "building.columns.circle")
                                .font(.subheadline.weight(.bold))

                            KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                                pjudPill("Civil", count: pjud.civilTotal)
                                pjudPill("Laboral", count: pjud.laborTotal)
                                pjudPill("Cobranza", count: pjud.laborCollectionTotal)
                                pjudPill("Tributario (TTA)", count: pjud.ttaTotal)
                            }
                        }
                        .padding(KairoSpacing.md)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }

                    // Supplier Documents
                    if !sup.documents.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Documentos recientes (\(sup.documents.count))")
                                .font(.subheadline.weight(.bold))
                            ForEach(sup.documents.prefix(6)) { doc in
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(doc.docType) #\(doc.folio ?? "S/N")")
                                            .font(.caption.weight(.semibold))
                                        Text(CLPFormatter.formatDateCL(doc.issueDate))
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    StatusBadge(status: doc.status)
                                    CLPAmountText(amount: doc.totalAmount)
                                        .font(.caption.weight(.bold))
                                }
                            }
                        }
                        .padding(KairoSpacing.md)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                    }
                }
                .padding(KairoSpacing.md)
            }
            .background(Color.kairoCanvas)
            .scrollEdgeEffectStyle(.soft, for: .all)
        } else {
            KairoEmptyStateView(
                title: "Selecciona un proveedor",
                systemImage: "shield.checkered",
                description: "Revisa su score contextual Croma (0–100), perfil SII, sanciones CMF, causas PJUD y Malla Societaria."
            )
            .background(Color.kairoCanvas)
        }
    }

    private func detailPair(_ label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
            Spacer()
            Text(value)
                .font(.caption.weight(.semibold))
                .multilineTextAlignment(.trailing)
        }
    }

    private func pjudPill(_ label: String, count: Int) -> some View {
        Text("\(label): \(count)")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(count > 0 ? Color.kairoAmber : .secondary)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background((count > 0 ? Color.kairoAmber : Color.secondary).opacity(0.12), in: Capsule())
            .monospacedDigit()
    }

    private func scoreColor(_ score: Int) -> Color {
        if score >= 75 { return .kairoEmerald }
        if score >= 45 { return .kairoAmber }
        return .kairoCrimson
    }

    private func factorColor(_ impact: String) -> Color {
        switch impact.uppercased() {
        case "POSITIVE": return .kairoEmerald
        case "WARNING": return .kairoAmber
        case "CRITICAL": return .kairoCrimson
        default: return .secondary
        }
    }

    private func factorIcon(_ impact: String) -> String {
        switch impact.uppercased() {
        case "POSITIVE": return "checkmark.circle.fill"
        case "WARNING": return "exclamationmark.triangle.fill"
        case "CRITICAL": return "xmark.octagon.fill"
        default: return "info.circle"
        }
    }
}

// MARK: - Supplier Sheets

private struct AuditNewRutSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: SuppliersViewModel
    let onAudited: () -> Void

    @State private var rut = ""
    @State private var name = ""

    private var rutCheck: RutValidationResult {
        ChileanRut.validateMod11(rut)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Auditoría KYB en vivo (Croma · SII · CMF · PJUD)") {
                    VStack(alignment: .leading, spacing: 4) {
                        TextField("RUT Empresa (ej. 96.792.430-K)", text: $rut)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.characters)
                        if !rut.isEmpty {
                            Text(rutCheck.valid ? "RUT válido: \(rutCheck.formatted)" : (rutCheck.reason ?? "RUT inválido"))
                                .font(.caption2)
                                .foregroundStyle(rutCheck.valid ? Color.kairoEmerald : Color.kairoCrimson)
                        }
                    }
                    TextField("Nombre referencial (opcional)", text: $name)
                }
            }
            .navigationTitle("Auditar RUT con Croma")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task {
                            if await viewModel.auditNewRut(rut: rut, name: name, appState: appState) != nil {
                                onAudited()
                                dismiss()
                            }
                        }
                    } label: {
                        if viewModel.isAuditingNew {
                            ProgressView()
                        } else {
                            Text("Auditar")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(!rutCheck.valid || viewModel.isAuditingNew)
                }
            }
        }
    }
}

private struct SupplierBankEditorSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: SuppliersViewModel
    let supplier: SupplierDTO

    @State private var bank: String
    @State private var accountType: String
    @State private var accountNumber: String

    init(appState: AppState, viewModel: SuppliersViewModel, supplier: SupplierDTO) {
        self.appState = appState
        self.viewModel = viewModel
        self.supplier = supplier
        let parsed = BankAccountJSON.parse(supplier.bankAccountInfo)
        self._bank = State(initialValue: parsed?.bank ?? AutomationCatalog.chileanBanks[0])
        self._accountType = State(initialValue: parsed?.accountType ?? AutomationCatalog.accountTypes[0])
        self._accountNumber = State(initialValue: parsed?.accountNumber ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Cuenta destino de \(supplier.name)") {
                    Picker("Banco", selection: $bank) {
                        ForEach(AutomationCatalog.chileanBanks, id: \.self) { b in
                            Text(b).tag(b)
                        }
                    }
                    Picker("Tipo de cuenta", selection: $accountType) {
                        ForEach(AutomationCatalog.accountTypes, id: \.self) { t in
                            Text(t).tag(t)
                        }
                    }
                    TextField("Número de cuenta", text: $accountNumber)
                        .keyboardType(.numbersAndPunctuation)
                        .monospacedDigit()
                }
            }
            .navigationTitle("Datos bancarios")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        Task {
                            if await viewModel.saveBankInfo(
                                for: supplier,
                                bank: bank,
                                accountType: accountType,
                                accountNumber: accountNumber,
                                appState: appState
                            ) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(accountNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || viewModel.isSavingBank)
                }
            }
        }
    }
}
