import KairoDomain
import KairoNetworking
import SwiftUI
import UniformTypeIdentifiers

// MARK: - 1. StatementImportSheet (CSV / Excel .xlsx/.xls + Gemini AI Normalization)

struct StatementImportSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReconciliationViewModel

    @State private var selectedAccountId: String = ""
    @State private var skipDuplicates = true
    @State private var replaceExisting = false
    @State private var isImporterPresented = false
    @State private var fileName = ""
    @State private var isLoadingPreview = false
    @State private var isUploading = false
    @State private var preview: StatementPreviewResponse?
    @State private var errorMessage: String?

    private static var allowedTypes: [UTType] {
        var types: [UTType] = [.commaSeparatedText, .plainText]
        if let xlsx = UTType(filenameExtension: "xlsx") { types.append(xlsx) }
        if let xls = UTType(filenameExtension: "xls") { types.append(xls) }
        return types
    }

    private static let sampleCSV = """
    Fecha;Descripción;Cargo;Abono;Saldo
    2026-12-01;TEF PAGO PROVEEDOR SODIMAC S.A. FACT 4501;450000;0;12550000
    2026-12-02;ABONO CLIENTE INMOBILIARIA PACIFICO FACT 1020;0;1890000;14440000
    2026-12-03;COMISION MANTENCION CUENTA CORRIENTE;14900;0;14425100
    2026-12-04;TRASPASO ENTRE CUENTAS PROPIAS;500000;0;13925100
    """

    var body: some View {
        NavigationStack {
            Form {
                Section("Cuenta destino") {
                    if viewModel.bankAccounts.isEmpty {
                        Text("Se asignará a la cuenta principal de la empresa.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    } else {
                        Picker("Cuenta bancaria", selection: $selectedAccountId) {
                            ForEach(viewModel.bankAccounts) { acc in
                                Text("\(acc.bankName) · \(acc.accountNumber)").tag(acc.id)
                            }
                        }
                    }

                    Toggle("Omitir duplicados ya cargados", isOn: $skipDuplicates)
                    Toggle("Reemplazar cartola existente de esta cuenta", isOn: $replaceExisting)
                }

                Section("Archivo de cartola (CSV, TXT, Excel .xlsx/.xls)") {
                    Button {
                        isImporterPresented = true
                    } label: {
                        Label(
                            fileName.isEmpty ? "Seleccionar archivo CSV / Excel" : "Cambiar archivo (\(fileName))",
                            systemImage: "doc.badge.arrow.up"
                        )
                        .fontWeight(.semibold)
                    }
                    .disabled(isLoadingPreview || isUploading)

                    Button {
                        Task { await previewCSV(Self.sampleCSV, name: "cartola-demo-kairo.csv") }
                    } label: {
                        Label("Probar con cartola demo chilena", systemImage: "sparkles")
                            .font(.subheadline)
                    }
                    .disabled(isLoadingPreview || isUploading)
                }

                if isLoadingPreview {
                    Section {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Analizando formato de cartola (determinístico + Gemini IA)…")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                if let preview {
                    Section("Vista previa detectada") {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("\(preview.rows.count) movimiento(s) encontrados")
                                    .font(.subheadline.weight(.bold))
                                if let bank = preview.statement?.bankName, !bank.isEmpty {
                                    Text(bank)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            if preview.transformedByAI {
                                Label("Normalizado IA", systemImage: "sparkles")
                                    .font(.caption2.weight(.bold))
                                    .foregroundStyle(Color.kairoCobalt)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                            }
                        }

                        KairoFlowLayout(spacing: 8, lineSpacing: 6) {
                            if preview.duplicateCount > 0 {
                                Text("\(preview.duplicateCount) duplicado(s)")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(Color.kairoAmber)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(Color.kairoAmber.opacity(0.14), in: Capsule())
                            }
                            if let selfCount = preview.selfTransferCount, selfCount > 0 {
                                Text("\(selfCount) traspaso(s) propio(s)")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(Color.kairoCobalt)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                            }
                            if let finalBal = preview.statement?.finalBalance {
                                Text("Saldo final: \(CLPFormatter.formatCLP(finalBal))")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(Color.kairoEmerald)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(Color.kairoEmerald.opacity(0.12), in: Capsule())
                                    .monospacedDigit()
                            }
                        }

                        ForEach(Array(preview.rows.prefix(12).enumerated()), id: \.offset) { _, row in
                            HStack(alignment: .top, spacing: 8) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(row.description)
                                        .font(.caption.weight(.semibold))
                                        .lineLimit(2)
                                    HStack(spacing: 6) {
                                        Text(row.date)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                        if row.isDuplicate {
                                            Text("DUPLICADO")
                                                .font(.caption2.weight(.bold))
                                                .foregroundStyle(Color.kairoAmber)
                                        }
                                        if row.isSelfTransfer {
                                            Text("TRASPASO")
                                                .font(.caption2.weight(.bold))
                                                .foregroundStyle(Color.kairoCobalt)
                                        }
                                    }
                                }
                                Spacer()
                                CLPAmountText(amount: row.amount, showPlusSign: true)
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(row.amount >= 0 ? Color.kairoEmerald : .primary)
                            }
                        }
                    }
                }

                if let errorMessage {
                    Section {
                        Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                    }
                }
            }
            .navigationTitle("Importar cartola")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await confirmUpload() }
                    } label: {
                        if isUploading {
                            ProgressView()
                        } else {
                            Text("Importar")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(preview == nil || isUploading || isLoadingPreview)
                }
            }
            .fileImporter(
                isPresented: $isImporterPresented,
                allowedContentTypes: Self.allowedTypes,
                allowsMultipleSelection: false
            ) { result in
                handleImportResult(result)
            }
            .onAppear {
                if selectedAccountId.isEmpty {
                    selectedAccountId = viewModel.selectedAccountId != "ALL"
                        ? viewModel.selectedAccountId
                        : (viewModel.bankAccounts.first?.id ?? "")
                }
            }
        }
    }

    private func handleImportResult(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            do {
                let data = try Data(contentsOf: url)
                let name = url.lastPathComponent
                let ext = url.pathExtension.lowercased()
                if ext == "xlsx" || ext == "xls" {
                    let b64 = data.base64EncodedString()
                    Task { await previewExcel(base64: b64, name: name) }
                } else {
                    let text = String(data: data, encoding: .utf8)
                        ?? String(data: data, encoding: .isoLatin1)
                        ?? ""
                    Task { await previewCSV(text, name: name) }
                }
            } catch {
                errorMessage = "No se pudo leer el archivo seleccionado."
            }
        case .failure(let error):
            errorMessage = error.localizedDescription
        }
    }

    private func previewCSV(_ csv: String, name: String) async {
        fileName = name
        isLoadingPreview = true
        errorMessage = nil
        preview = nil
        defer { isLoadingPreview = false }

        do {
            let body = RecPreviewStatementBody(
                csvText: csv,
                fileBase64: nil,
                fileName: name,
                bankAccountId: selectedAccountId.isEmpty ? nil : selectedAccountId,
                bankStrategyId: nil
            )
            preview = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: body
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func previewExcel(base64: String, name: String) async {
        fileName = name
        isLoadingPreview = true
        errorMessage = nil
        preview = nil
        defer { isLoadingPreview = false }

        do {
            let body = RecPreviewStatementBody(
                csvText: nil,
                fileBase64: base64,
                fileName: name,
                bankAccountId: selectedAccountId.isEmpty ? nil : selectedAccountId,
                bankStrategyId: nil
            )
            preview = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: body
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func confirmUpload() async {
        guard let preview else { return }
        isUploading = true
        errorMessage = nil
        defer { isUploading = false }

        do {
            let rows = preview.rows.map {
                RecUploadRowPayload(
                    date: $0.date,
                    description: $0.description,
                    amount: $0.amount,
                    isSelfTransfer: $0.isSelfTransfer
                )
            }
            let body = RecUploadStatementBody(
                parsedRows: rows,
                statementMeta: preview.statement,
                bankAccountId: selectedAccountId.isEmpty ? nil : selectedAccountId,
                skipDuplicates: skipDuplicates,
                replaceExisting: replaceExisting
            )
            let res: StatementUploadResponse = try await appState.apiClient.request(
                "/api/reconciliation",
                method: .post,
                body: body
            )
            appState.showToast("Cartola importada: \(res.inserted) nuevos, \(res.skippedDuplicates) omitidos.")
            appState.triggerRefresh()
            await viewModel.load(appState: appState)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - 2. BatchSuggestionsSheet (`APPROVE_SUGGESTIONS`)

struct BatchSuggestionsSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReconciliationViewModel

    @State private var selectedTxIds: Set<String> = []
    @State private var isSubmitting = false

    private var proposals: [ReconciliationProposalDTO] {
        viewModel.pendingProposals
    }

    var body: some View {
        NavigationStack {
            List {
                if proposals.isEmpty {
                    KairoEmptyStateView(
                        title: "Sin sugerencias pendientes",
                        systemImage: "sparkles",
                        description: "Ejecuta el motor automático para generar nuevas propuestas de cruce."
                    )
                } else {
                    ForEach(proposals, id: \.bankTransactionId) { prop in
                        let tx = viewModel.transactions.first { $0.id == prop.bankTransactionId }
                        let docs = viewModel.documents.filter { prop.documentIds.contains($0.id) }
                        let isChecked = selectedTxIds.contains(prop.bankTransactionId)

                        Button {
                            if isChecked {
                                selectedTxIds.remove(prop.bankTransactionId)
                            } else {
                                selectedTxIds.insert(prop.bankTransactionId)
                            }
                        } label: {
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: isChecked ? "checkmark.circle.fill" : "circle")
                                    .font(.title3)
                                    .foregroundStyle(isChecked ? Color.kairoCobalt : .secondary)

                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(tx?.description ?? prop.bankTransactionId)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(.primary)
                                            .lineLimit(2)
                                        Spacer()
                                        if let amount = tx?.amount {
                                            CLPAmountText(amount: amount, showPlusSign: true)
                                                .font(.subheadline.weight(.bold))
                                        }
                                    }

                                    Text("→ \(docs.map { "\($0.counterparty.name) #\($0.folio ?? "S/N")" }.joined(separator: " + "))")
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(Color.kairoCobalt)

                                    Text("Nivel \(prop.level) · \(Int((prop.confidence * 100).rounded()))% · \(prop.reason)")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .navigationTitle("Sugerencias en lote")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task {
                            isSubmitting = true
                            let chosen = proposals.filter { selectedTxIds.contains($0.bankTransactionId) }
                            await viewModel.approveSuggestions(chosen, appState: appState)
                            isSubmitting = false
                            dismiss()
                        }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                        } else {
                            Text("Aprobar (\(selectedTxIds.count))")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(selectedTxIds.isEmpty || isSubmitting)
                }
            }
            .onAppear {
                selectedTxIds = Set(proposals.map(\.bankTransactionId))
            }
        }
    }
}

// MARK: - 3. RulesManagerSheet (`UPDATE_RULE` / `DELETE_RULE`)

struct RulesManagerSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReconciliationViewModel

    @State private var editingRule: AgentMemoryRuleDTO?
    @State private var patternInput = ""
    @State private var descriptionInput = ""

    var body: some View {
        NavigationStack {
            List {
                if viewModel.memoryRules.isEmpty {
                    KairoEmptyStateView(
                        title: "Sin reglas recordadas",
                        systemImage: "brain",
                        description: "Activa \"Recordar esta regla\" al conciliar un movimiento para enseñar a Kairo."
                    )
                } else {
                    ForEach(viewModel.memoryRules) { rule in
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text("\"\(rule.pattern)\"")
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(Color.kairoCobalt)
                                Spacer()
                                Text("Usada \(rule.timesUsed)×")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                            }
                            Text(rule.description)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(rule.action)
                                .font(.caption2)
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.vertical, 3)
                        .swipeActions(edge: .trailing) {
                            Button(role: .destructive) {
                                Task { await viewModel.deleteRule(ruleId: rule.id, appState: appState) }
                            } label: {
                                Label("Eliminar", systemImage: "trash")
                            }
                            Button {
                                editingRule = rule
                                patternInput = rule.pattern
                                descriptionInput = rule.description
                            } label: {
                                Label("Editar", systemImage: "pencil")
                            }
                            .tint(.kairoCobalt)
                        }
                    }
                }
            }
            .navigationTitle("Reglas recordadas")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
            .alert("Editar regla", isPresented: Binding(
                get: { editingRule != nil },
                set: { if !$0 { editingRule = nil } }
            )) {
                TextField("Patrón de glosa", text: $patternInput)
                TextField("Descripción", text: $descriptionInput)
                Button("Guardar") {
                    if let rule = editingRule {
                        Task {
                            await viewModel.updateRule(
                                ruleId: rule.id,
                                pattern: patternInput,
                                description: descriptionInput,
                                appState: appState
                            )
                            editingRule = nil
                        }
                    }
                }
                Button("Cancelar", role: .cancel) { editingRule = nil }
            }
        }
    }
}

// MARK: - 4. NettingConfirmSheet (`EXECUTE_NETTING`)

struct NettingConfirmSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReconciliationViewModel
    let item: NettingSummaryDTO

    @State private var isExecuting = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Compensación cruzada (Netting)") {
                    LabeledContent("Contraparte", value: item.counterpartyName)
                    if let rut = item.counterpartyRut {
                        LabeledContent("RUT", value: rut)
                    }
                    if let ap = item.apTotal {
                        LabeledContent("Por pagar (AP)", value: CLPFormatter.formatCLP(ap))
                    }
                    if let ar = item.arTotal {
                        LabeledContent("Por cobrar (AR)", value: CLPFormatter.formatCLP(ar))
                    }
                    LabeledContent("Caja ahorrada sin transferir") {
                        CLPAmountText(amount: item.cashSaved)
                            .font(.headline.weight(.bold))
                            .foregroundStyle(Color.kairoEmerald)
                    }
                }

                Section {
                    Text("Se marcarán como pagadas las facturas AP (\(item.apDocIds?.count ?? 0)) y AR (\(item.arDocIds?.count ?? 0)) involucradas dejando traza en auditoría.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Cruzar saldos")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task {
                            isExecuting = true
                            await viewModel.executeNetting(item, appState: appState)
                            isExecuting = false
                            dismiss()
                        }
                    } label: {
                        if isExecuting {
                            ProgressView()
                        } else {
                            Text("Ejecutar cruce")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(isExecuting)
                }
            }
        }
    }
}

// MARK: - 5. MatchedTransactionDetailSheet (`UNMATCH`)

struct MatchedTransactionDetailSheet: View {
    @Environment(\.dismiss) private var dismiss

    let tx: BankTransactionDTO
    let canUnmatch: Bool
    let onUnmatch: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section("Movimiento bancario") {
                    LabeledContent("Descripción", value: tx.description)
                    LabeledContent("Fecha", value: CLPFormatter.formatDateCL(tx.date))
                    LabeledContent("Monto") {
                        CLPAmountText(amount: tx.amount, showPlusSign: true)
                            .font(.subheadline.weight(.bold))
                    }
                    if let by = tx.reconciledBy {
                        LabeledContent("Conciliado por", value: by)
                    }
                    if let at = tx.reconciledAt {
                        LabeledContent("Fecha conciliación", value: CLPFormatter.formatDateCL(at))
                    }
                    if let reason = tx.adjustmentReason {
                        LabeledContent("Ajuste", value: reason)
                    }
                    if let notes = tx.notes, !notes.isEmpty {
                        LabeledContent("Nota", value: notes)
                    }
                }

                if !tx.matches.isEmpty {
                    Section("Documentos vinculados (\(tx.matches.count))") {
                        ForEach(tx.matches) { m in
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text("\(m.document.counterparty.name) #\(m.document.folio ?? "S/N")")
                                        .font(.subheadline.weight(.semibold))
                                    Spacer()
                                    CLPAmountText(amount: m.matchedAmount)
                                        .font(.subheadline.weight(.bold))
                                }
                                Text(m.reason)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                if canUnmatch {
                    Section {
                        Button(role: .destructive) {
                            onUnmatch()
                        } label: {
                            Label("Desconciliar movimiento", systemImage: "arrow.uturn.backward.circle")
                                .fontWeight(.semibold)
                        }
                    }
                }
            }
            .navigationTitle("Auditoría de cruce")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }
}
