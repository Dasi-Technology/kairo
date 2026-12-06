import KairoDomain
import KairoNetworking
import PDFKit
import QuickLook
import SwiftUI

struct DocumentInspectorView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel: DocumentInspectorViewModel
    @State private var quickLookURL: URL?

    let isEmbeddedInSplit: Bool
    let onClose: (() -> Void)?
    let onUpdated: ((DocumentDTO) -> Void)?
    let onPrev: (() -> Void)?
    let onNext: (() -> Void)?
    let hasPrev: Bool
    let hasNext: Bool
    let positionLabel: String?

    init(
        document: DocumentDTO,
        ocThresholdClp: Int = 2_500_000,
        isEmbeddedInSplit: Bool = false,
        onClose: (() -> Void)? = nil,
        onUpdated: ((DocumentDTO) -> Void)? = nil,
        onPrev: (() -> Void)? = nil,
        onNext: (() -> Void)? = nil,
        hasPrev: Bool = false,
        hasNext: Bool = false,
        positionLabel: String? = nil
    ) {
        self._viewModel = State(
            initialValue: DocumentInspectorViewModel(
                document: document,
                ocThresholdClp: ocThresholdClp
            )
        )
        self.isEmbeddedInSplit = isEmbeddedInSplit
        self.onClose = onClose
        self.onUpdated = onUpdated
        self.onPrev = onPrev
        self.onNext = onNext
        self.hasPrev = hasPrev
        self.hasNext = hasNext
        self.positionLabel = positionLabel
    }

    private var canApproveRole: Bool {
        appState.effectivePermissions.canApproveDocuments
    }

    var body: some View {
        Group {
            if isEmbeddedInSplit {
                inspectorScrollBody
            } else {
                NavigationStack {
                    inspectorScrollBody
                        .navigationTitle("\(viewModel.document.docType) #\(viewModel.document.folio ?? "S/N")")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            if let onClose {
                                ToolbarItem(placement: .cancellationAction) {
                                    Button("Cerrar", action: onClose)
                                }
                            }
                            if onPrev != nil || onNext != nil {
                                ToolbarItemGroup(placement: .topBarTrailing) {
                                    Button {
                                        onPrev?()
                                    } label: {
                                        Label("Anterior", systemImage: "chevron.left")
                                    }
                                    .disabled(!hasPrev)

                                    Button {
                                        onNext?()
                                    } label: {
                                        Label("Siguiente", systemImage: "chevron.right")
                                    }
                                    .disabled(!hasNext)
                                }
                            }
                        }
                }
            }
        }
        .quickLookPreview($quickLookURL)
        .task(id: viewModel.document.id) {
            await viewModel.loadAttachment(client: appState.apiClient)
        }
    }

    // MARK: - Main Scroll Content

    private var inspectorScrollBody: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if isEmbeddedInSplit {
                    embeddedHeaderBar
                }

                invoiceSummaryBanner

                if let error = viewModel.errorMessage {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(Color.kairoCrimson)
                        Text(error)
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(Color.kairoCrimson)
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.kairoCrimson.opacity(0.11), in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                }

                if viewModel.isFactoringCeded || viewModel.document.duplicateStatus != "NONE" {
                    criticalAlertsCard
                }

                Picker("Sección", selection: $viewModel.selectedTab) {
                    Text("Detalle y edición").tag(DocumentInspectorViewModel.InspectorTab.detail)
                    Text("Cómo se revisó (\(viewModel.document.traces?.count ?? 0))")
                        .tag(DocumentInspectorViewModel.InspectorTab.traces)
                }
                .pickerStyle(.segmented)

                if viewModel.selectedTab == .detail {
                    detailSection
                } else {
                    tracesSection
                }
            }
            .padding(KairoSpacing.md)
            .frame(maxWidth: .infinity)
        }
        .background(Color.kairoCanvas)
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .safeAreaInset(edge: .bottom) {
            stickyGlassActionBar
        }
    }

    private var embeddedHeaderBar: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(viewModel.document.docType) #\(viewModel.document.folio ?? "S/N")")
                    .font(.headline.weight(.semibold))
                    .monospacedDigit()
                Text("\(viewModel.document.counterparty.name) · \(viewModel.document.counterparty.rut)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
                    .lineLimit(1)
            }

            Spacer(minLength: 8)

            if let positionLabel {
                Text(positionLabel)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }

            if let onPrev, let onNext {
                HStack(spacing: 4) {
                    Button(action: onPrev) {
                        Image(systemName: "chevron.left")
                            .frame(minWidth: 32, minHeight: 32)
                    }
                    .buttonStyle(.glass)
                    .disabled(!hasPrev)
                    .accessibilityLabel("Documento anterior")

                    Button(action: onNext) {
                        Image(systemName: "chevron.right")
                            .frame(minWidth: 32, minHeight: 32)
                    }
                    .buttonStyle(.glass)
                    .disabled(!hasNext)
                    .accessibilityLabel("Siguiente documento")
                }
            }
        }
    }

    private var invoiceSummaryBanner: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(viewModel.document.counterparty.name)
                        .font(.subheadline.weight(.semibold))
                    Text("\(viewModel.directionLabel) · Emitida \(CLPFormatter.formatDateCL(viewModel.document.issueDate))\(viewModel.document.dueDate != nil ? " · Vence \(CLPFormatter.formatDateCL(viewModel.document.dueDate))" : "")")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
            }

            CLPAmountText(amount: viewModel.totalAmount, showCurrencySuffix: true)
                .font(.title2.weight(.bold))

            KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                RiskBadge(level: viewModel.document.counterparty.cromaRiskLevel)
                StatusBadge(status: viewModel.document.status)
                if let fund = viewModel.document.fund {
                    Text(fund.code)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.kairoCobalt)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                }
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var criticalAlertsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Alerta crítica detectada", systemImage: "exclamationmark.shield.fill")
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Color.kairoCrimson)

            if viewModel.isFactoringCeded {
                Text("Factoring (Ley 19.983): Factura cedida a \(viewModel.factoringEntity.isEmpty ? (viewModel.document.factoringEntity ?? "entidad externa") : viewModel.factoringEntity). No pagar al emisor original; redirige el pago al cesionario abajo.")
                    .font(.footnote)
                    .foregroundStyle(.primary)
            }

            if viewModel.document.duplicateStatus != "NONE" {
                VStack(alignment: .leading, spacing: 6) {
                    Text(viewModel.duplicateDescription)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.kairoCrimson)

                    if let dup = viewModel.document.duplicateOf {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Documento ya registrado:")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                            HStack {
                                Text("\(dup.counterpartyName) · #\(dup.folio ?? "S/N")")
                                    .font(.caption.weight(.medium))
                                Spacer()
                                CLPAmountText(amount: dup.totalAmount)
                                    .font(.caption.weight(.bold))
                            }
                            HStack {
                                Text("Emitido \(CLPFormatter.formatDateCL(dup.issueDate))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Spacer()
                                StatusBadge(status: dup.status)
                            }
                        }
                        .padding(10)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                    }
                }
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoCrimson.opacity(0.09), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(Color.kairoCrimson.opacity(0.30), lineWidth: 1)
        )
    }

    // MARK: - Detail & Editable Form

    private var detailSection: some View {
        VStack(spacing: KairoSpacing.md) {
            if viewModel.attachmentCapture != nil {
                attachmentPreviewCard
            }

            if viewModel.isFactoringCeded {
                factoringResolutionCard
            }

            if viewModel.needsOc {
                threeWayOcCard
            }

            counterpartyCard
            editableFinancialFormCard
        }
    }

    private var attachmentPreviewCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Comprobante recibido", systemImage: "doc.richtext")
                    .font(.subheadline.weight(.semibold))
                Spacer()
                if let url = viewModel.attachmentLocalURL {
                    Button {
                        quickLookURL = url
                    } label: {
                        Label("Pantalla completa", systemImage: "arrow.up.left.and.arrow.down.right")
                            .font(.caption.weight(.semibold))
                    }
                }
            }

            if viewModel.isLoadingAttachment {
                ProgressView("Cargando comprobante…")
                    .frame(maxWidth: .infinity, minHeight: 110)
            } else if let data = viewModel.attachmentData {
                if viewModel.isPdfAttachment {
                    PDFThumbnailRepresentable(data: data)
                        .frame(height: 180)
                        .clipShape(RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                        .onTapGesture {
                            quickLookURL = viewModel.attachmentLocalURL
                        }
                } else if let uiImage = UIImage(data: data) {
                    Image(uiImage: uiImage)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 220)
                        .frame(maxWidth: .infinity)
                        .clipShape(RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                        .onTapGesture {
                            quickLookURL = viewModel.attachmentLocalURL
                        }
                }
            } else {
                Text("Adjunto registrado en servidor.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var factoringResolutionCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Redirección Factoring (Ley 19.983)", systemImage: "arrow.left.arrow.right")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.kairoCobalt)
                Spacer()
                Button("No está cedida") {
                    viewModel.isFactoringCeded = false
                    viewModel.factoringEntity = ""
                    viewModel.factoringRut = ""
                    viewModel.factoringBank = ""
                    viewModel.factoringAccount = ""
                }
                .font(.caption.weight(.semibold))
            }

            inspectorTextField("Cesionario (Factoring)", text: $viewModel.factoringEntity, placeholder: "Ej: Cumplo Factoring S.A.")
            inspectorTextField("RUT Cesionario", text: $viewModel.factoringRut, placeholder: "Ej: 76.222.333-4", monospaced: true)

            if let check = viewModel.factoringRutCheck, !check.valid {
                Text(check.reason ?? "RUT inválido")
                    .font(.caption)
                    .foregroundStyle(Color.kairoCrimson)
            }

            HStack(spacing: 8) {
                inspectorTextField("Banco", text: $viewModel.factoringBank, placeholder: "Banco de Chile")
                inspectorTextField("N° Cuenta", text: $viewModel.factoringAccount, placeholder: "00-76222333-01", monospaced: true)
            }

            if canApproveRole {
                Button {
                    Task {
                        if let updated = await viewModel.redirectFactoringAndApprove(appState: appState) {
                            onUpdated?(updated)
                            if !isEmbeddedInSplit { onClose?() }
                        }
                    }
                } label: {
                    Text("Redirigir pago a \(viewModel.factoringEntity.isEmpty ? "Factoring" : viewModel.factoringEntity) y aprobar")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 40)
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoCobalt)
                .disabled(viewModel.isSaving || viewModel.approveBlockedByFactoring)
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoCobalt.opacity(0.07), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(Color.kairoCobalt.opacity(0.24), lineWidth: 1)
        )
    }

    private var threeWayOcCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Validación de Orden de Compra (Three-Way Matching)", systemImage: "doc.badge.checkmark")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.kairoAmber)

            Text("Factura ≥ \(CLPFormatter.formatCLP(viewModel.ocThresholdClp)) requiere N° de Orden de Compra antes de pasar a nómina.")
                .font(.caption)
                .foregroundStyle(.secondary)

            inspectorTextField("N° Orden de Compra", text: $viewModel.purchaseOrderNumber, placeholder: "Ej. OC-2026-0412", monospaced: true)

            if canApproveRole {
                Button {
                    Task {
                        if let updated = await viewModel.validateOcAndApprove(appState: appState) {
                            onUpdated?(updated)
                            if !isEmbeddedInSplit { onClose?() }
                        }
                    }
                } label: {
                    Text("Validar OC y Aprobar")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 40)
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoAmber)
                .disabled(viewModel.isSaving || viewModel.approveBlockedByOc)
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoAmber.opacity(0.09), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(Color.kairoAmber.opacity(0.28), lineWidth: 1)
        )
    }

    private var counterpartyCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Contraparte y destino bancario", systemImage: "building.columns")
                .font(.subheadline.weight(.semibold))

            Text("\(viewModel.document.counterparty.name) · RUT \(viewModel.document.counterparty.rut)")
                .font(.footnote.weight(.medium))
                .monospacedDigit()

            let bank = viewModel.counterpartyBank
            Text("\(bank?.bank ?? "Banco por registrar") · \(bank?.accountType ?? "Cuenta") · \(bank?.accountNumber ?? "Cuenta por registrar")")
                .font(.caption)
                .foregroundStyle(.secondary)
                .monospacedDigit()

            Text("Origen: \(viewModel.document.source)")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var editableFinancialFormCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Campos del documento")
                .font(.subheadline.weight(.semibold))

            HStack(spacing: 10) {
                inspectorTextField("Folio", text: $viewModel.folio, placeholder: "S/N", monospaced: true)
                inspectorTextField("Categoría", text: $viewModel.category, placeholder: "Materiales, TI…")
            }

            DatePicker("Fecha de emisión", selection: $viewModel.issueDate, displayedComponents: .date)
                .font(.subheadline)

            if !viewModel.needsOc && viewModel.document.direction == "AP" {
                inspectorTextField("Orden de Compra (opc.)", text: $viewModel.purchaseOrderNumber, placeholder: "OC-2026-0192", monospaced: true)
            }

            HStack(spacing: 8) {
                amountInputField("Neto CLP", value: Binding(
                    get: { viewModel.netAmount },
                    set: { viewModel.updateNetAmount($0) }
                ))
                amountInputField("IVA CLP", value: Binding(
                    get: { viewModel.taxAmount },
                    set: { viewModel.updateTaxAmount($0) }
                ))
                amountInputField("Total CLP", value: Binding(
                    get: { viewModel.totalAmount },
                    set: { viewModel.updateTotalAmount($0) }
                ))
            }

            if !viewModel.isFactoringCeded && viewModel.document.direction == "AP" {
                Toggle("Marcar como cedida a Factoring (Ley 19.983)", isOn: $viewModel.isFactoringCeded)
                    .font(.footnote)
            }

            VStack(alignment: .leading, spacing: 5) {
                Text("Notas / Motivo de auditoría")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                TextField("Detalle o resolución de tesorería", text: $viewModel.notes, axis: .vertical)
                    .lineLimit(2...4)
                    .padding(10)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Traces Tab (`Cómo se revisó`)

    private var tracesSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            let traces = viewModel.document.traces ?? []
            if traces.isEmpty {
                KairoEmptyStateView(
                    title: "Sin revisiones aún",
                    systemImage: "checklist",
                    description: "Este documento aún no registra trazas automáticas ni manuales."
                )
            } else {
                ForEach(traces) { trace in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(traceAgentLabel(trace.agentName))
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            traceDecisionBadge(trace.decision)
                        }
                        Text(trace.summary.replacingOccurrences(of: "(whatsapp-web.js)", with: "", options: .caseInsensitive))
                            .font(.footnote)
                            .foregroundStyle(.primary)
                        Text(CLPFormatter.formatDateCL(trace.createdAt))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    .padding(KairoSpacing.md)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                }
            }
        }
    }

    // MARK: - Sticky Liquid Glass Action Bar

    private var stickyGlassActionBar: some View {
        GlassEffectContainer(spacing: 8) {
            HStack(spacing: 8) {
                Button {
                    Task {
                        if let updated = await viewModel.saveEdits(appState: appState) {
                            onUpdated?(updated)
                        }
                    }
                } label: {
                    Label("Guardar", systemImage: "square.and.arrow.down")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.glass)
                .disabled(viewModel.isSaving)

                Spacer(minLength: 4)

                if canApproveRole && viewModel.document.status != "REJECTED" {
                    Button(role: .destructive) {
                        Task {
                            if let updated = await viewModel.reject(appState: appState) {
                                onUpdated?(updated)
                                if !isEmbeddedInSplit { onClose?() }
                            }
                        }
                    } label: {
                        Label(viewModel.document.duplicateStatus != "NONE" ? "Descartar" : "Rechazar", systemImage: "xmark.circle")
                            .font(.subheadline.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .tint(.kairoCrimson)
                    .disabled(viewModel.isSaving)
                }

                if canApproveRole && viewModel.document.status != "APPROVED" && viewModel.document.status != "PAID" {
                    Button {
                        Task {
                            if let updated = await viewModel.approve(appState: appState) {
                                onUpdated?(updated)
                                if !isEmbeddedInSplit { onClose?() }
                            }
                        }
                    } label: {
                        Label(viewModel.approveLabel, systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.semibold))
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoEmerald)
                    .disabled(viewModel.isSaving || viewModel.approveBlockedByFactoring || viewModel.approveBlockedByOc)
                }
            }
            .padding(.horizontal, KairoSpacing.md)
            .padding(.vertical, 10)
        }
    }

    // MARK: - Helpers

    private func inspectorTextField(
        _ label: String,
        text: Binding<String>,
        placeholder: String,
        monospaced: Bool = false
    ) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption.weight(.medium))
                .foregroundStyle(.secondary)
            TextField(placeholder, text: text)
                .font(.subheadline)
                .monospacedDigit()
                .padding(.horizontal, 10)
                .padding(.vertical, 9)
                .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
        }
    }

    private func amountInputField(_ label: String, value: Binding<Int>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption2.weight(.medium))
                .foregroundStyle(.secondary)
                .lineLimit(1)
            TextField("0", value: value, format: .number)
                .keyboardType(.numberPad)
                .font(.subheadline.weight(.semibold))
                .monospacedDigit()
                .padding(.horizontal, 8)
                .padding(.vertical, 9)
                .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
        }
    }

    private func traceAgentLabel(_ agentName: String) -> String {
        switch agentName {
        case "AUDITOR": "Verificación de proveedor"
        case "REVIEWER": "Revisión de factura"
        default: "Regla y seguimiento"
        }
    }

    @ViewBuilder
    private func traceDecisionBadge(_ decision: String) -> some View {
        let info: (String, Color) = switch decision {
        case "BLOCK": ("Frenado", .kairoCrimson)
        case "WARN": ("Atención", .kairoAmber)
        case "LEARNED": ("Recordado", .kairoCobalt)
        default: ("OK", .kairoEmerald)
        }
        Text(info.0)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(info.1)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(info.1.opacity(0.14), in: Capsule())
    }
}

private struct PDFThumbnailRepresentable: UIViewRepresentable {
    let data: Data

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePage
        view.backgroundColor = .clear
        view.document = PDFDocument(data: data)
        return view
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if uiView.document == nil {
            uiView.document = PDFDocument(data: data)
        }
    }
}
