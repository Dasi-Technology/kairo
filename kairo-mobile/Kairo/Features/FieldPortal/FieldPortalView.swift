import KairoDomain
import KairoNetworking
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct FieldPortalView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel: FieldPortalViewModel

    @State private var isScannerPresented = false
    @State private var isFileImporterPresented = false
    @State private var selectedPhotoItem: PhotosPickerItem?

    let initialToken: String?
    let wrapInNavigationStack: Bool
    let onClose: (() -> Void)?

    init(
        initialToken: String? = nil,
        wrapInNavigationStack: Bool = true,
        onClose: (() -> Void)? = nil
    ) {
        self.initialToken = initialToken
        self.wrapInNavigationStack = wrapInNavigationStack
        self.onClose = onClose
        self._viewModel = State(initialValue: FieldPortalViewModel(initialToken: initialToken))
    }

    var body: some View {
        Group {
            if wrapInNavigationStack {
                NavigationStack {
                    portalContent
                }
            } else {
                portalContent
            }
        }
        .sheet(isPresented: $isScannerPresented) {
            ReceiptScannerView(
                onScanImageData: { data, filename in
                    isScannerPresented = false
                    Task {
                        await viewModel.uploadAndExtract(
                            apiClient: appState.apiClient,
                            data: data,
                            filename: filename,
                            mimeType: "image/jpeg"
                        )
                    }
                },
                onCancel: { isScannerPresented = false }
            )
        }
        .fileImporter(
            isPresented: $isFileImporterPresented,
            allowedContentTypes: [.pdf, .image],
            allowsMultipleSelection: false
        ) { result in
            handleFileImport(result)
        }
        .onChange(of: selectedPhotoItem) { _, newItem in
            guard let newItem else { return }
            Task { await handlePhotoSelection(newItem) }
        }
        .task(id: initialToken ?? "session") {
            await viewModel.bootstrap(apiClient: appState.apiClient, tokenOverride: initialToken)
            if !viewModel.isLocked, let staged = appState.stagedSharedReceipt {
                appState.stagedSharedReceipt = nil
                await viewModel.uploadAndExtract(
                    apiClient: appState.apiClient,
                    data: staged.data,
                    filename: staged.filename,
                    mimeType: staged.mimeType
                )
            }
        }
    }

    private var portalContent: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if viewModel.isCheckingAccess && viewModel.funds.isEmpty {
                    ProgressView("Verificando acceso al portal…")
                        .padding(.top, 48)
                } else if viewModel.isLocked {
                    unlockCard
                } else {
                    unlockedHeaderCard

                    if let outcome = viewModel.lastOutcome {
                        submissionOutcomeCard(outcome)
                    }

                    captureHeroCard
                    expenseFormCard

                    if let policy = viewModel.livePolicyPreview {
                        policyPreviewBanner(policy)
                    }

                    if let err = viewModel.submitError {
                        HStack(alignment: .top, spacing: 8) {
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

                    Button {
                        Task { await viewModel.submitExpense(appState: appState) }
                    } label: {
                        HStack(spacing: 8) {
                            if viewModel.isSubmitting {
                                ProgressView()
                                    .tint(.white)
                            } else {
                                Image(systemName: "paperplane.fill")
                            }
                            Text(viewModel.isSubmitting ? "Enviando rendición…" : "Enviar rendición")
                                .font(.headline.weight(.semibold))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                    .disabled(!viewModel.canSubmit)
                }
            }
            .padding(KairoSpacing.md)
            .frame(maxWidth: .infinity)
        }
        .background(Color.kairoCanvas)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .navigationTitle("Rendiciones terreno")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let onClose {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar", action: onClose)
                }
            }
            if !viewModel.isLocked && viewModel.accessMode != "SESSION" {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        viewModel.lockPortal()
                    } label: {
                        Label("Cambiar fondo", systemImage: "lock.rotation")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }

    // MARK: - Unlock Card (PIN / Enlace Firmado)

    private var unlockCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                KairoBrandBadge(size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Modo Terreno · Rendiciones")
                        .font(.headline.weight(.bold))
                    Text("Ingresa con el código y PIN de tu fondo por rendir.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("Código de fondo")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                TextField("#ObraNorte", text: $viewModel.fundCodeInput)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .padding(12)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("PIN de acceso")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                SecureField("4 dígitos", text: $viewModel.pinInput)
                    .keyboardType(.numberPad)
                    .padding(12)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }

            if let unlockError = viewModel.unlockError {
                Label(unlockError, systemImage: "exclamationmark.triangle.fill")
                    .font(.caption)
                    .foregroundStyle(Color.kairoCrimson)
            }

            Button {
                Task { await viewModel.unlockWithPin(apiClient: appState.apiClient) }
            } label: {
                HStack {
                    if viewModel.isCheckingAccess {
                        ProgressView().tint(.white)
                    } else {
                        Image(systemName: "lock.open.fill")
                    }
                    Text("Desbloquear fondo")
                        .font(.subheadline.weight(.semibold))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 4)
            }
            .buttonStyle(.glassProminent)
            .tint(.kairoCobalt)
            .disabled(viewModel.isCheckingAccess)

            Divider()

            Button {
                viewModel.fundCodeInput = "#ObraNorte"
                viewModel.pinInput = "1234"
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "sparkles")
                        .foregroundStyle(Color.kairoCobalt)
                    Text("Demo rápida: #ObraNorte · PIN 1234")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.kairoCobalt)
                }
            }
            .buttonStyle(.plain)
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Unlocked Fund Header

    private var unlockedHeaderCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                KairoBrandBadge(size: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(viewModel.organizationName)
                        .font(.subheadline.weight(.bold))
                    Text("Acceso vía \(viewModel.accessMode ?? "SESIÓN")")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if let fund = viewModel.selectedFund {
                    Text(fund.code)
                        .font(.caption.weight(.bold))
                        .foregroundStyle(Color.kairoCobalt)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Color.kairoCobalt.opacity(0.12), in: Capsule())
                }
            }

            if viewModel.funds.count > 1 {
                Picker("Fondo por rendir", selection: $viewModel.selectedFundId) {
                    ForEach(viewModel.funds) { fund in
                        Text("\(fund.code) · \(fund.name)").tag(fund.id)
                    }
                }
                .pickerStyle(.menu)
            }

            if let fund = viewModel.selectedFund {
                let remaining = fund.budgetAmount - fund.spentAmount
                let progress = Double(min(fund.spentAmount, max(1, fund.budgetAmount))) / Double(max(1, fund.budgetAmount))
                VStack(spacing: 5) {
                    HStack {
                        Text(fund.name)
                            .font(.caption.weight(.semibold))
                        Spacer()
                        Text("Disp. \(CLPFormatter.formatCLP(remaining))")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(remaining < 0 ? Color.kairoCrimson : Color.kairoEmerald)
                            .monospacedDigit()
                    }
                    ProgressView(value: progress)
                        .tint(remaining < 0 ? Color.kairoCrimson : Color.kairoCobalt)
                }
            }
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Submission Outcome Banner

    private func submissionOutcomeCard(_ outcome: PortalSubmissionOutcome) -> some View {
        let accent: Color = outcome.status == "APPROVED"
            ? .kairoEmerald
            : (outcome.status == "BLOCKED" ? .kairoCrimson : .kairoAmber)
        let icon: String = outcome.status == "APPROVED"
            ? "checkmark.seal.fill"
            : (outcome.status == "BLOCKED" ? "xmark.octagon.fill" : "clock.badge.exclamationmark")

        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .foregroundStyle(accent)
                Text("Rendición #\(outcome.folio ?? "S/N") · \(CLPFormatter.formatCLP(outcome.totalAmount))")
                    .font(.subheadline.weight(.bold))
                Spacer()
                StatusBadge(status: outcome.status)
            }
            Text(outcome.summary)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(accent.opacity(0.11), in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(accent.opacity(0.35), lineWidth: 1)
        )
    }

    // MARK: - Capture Hero (VisionKit + Photos + PDF + Clipboard)

    private var captureHeroCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Escanear boleta con Gemini OCR", systemImage: "camera.viewfinder")
                    .font(.subheadline.weight(.semibold))
                Spacer()
                if viewModel.isExtracting {
                    ProgressView()
                        .controlSize(.small)
                }
            }

            KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                if ReceiptScannerView.isSupported {
                    Button {
                        isScannerPresented = true
                    } label: {
                        Label("Cámara", systemImage: "camera.fill")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                    .disabled(viewModel.isExtracting)
                }

                PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                    Label("Galería", systemImage: "photo.on.rectangle")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
                .disabled(viewModel.isExtracting)

                Button {
                    isFileImporterPresented = true
                } label: {
                    Label("PDF", systemImage: "doc.fill")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
                .disabled(viewModel.isExtracting)

                Button {
                    pasteFromClipboard()
                } label: {
                    Label("Pegar", systemImage: "doc.on.clipboard")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
                .disabled(viewModel.isExtracting)
            }

            if let image = viewModel.previewImage {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxHeight: 160)
                    .clipShape(RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
            } else if viewModel.attachmentRef != nil {
                Label("Comprobante adjunto (\(viewModel.attachmentMimeType ?? "archivo"))", systemImage: "paperclip")
                    .font(.caption)
                    .foregroundStyle(Color.kairoEmerald)
            }

            if viewModel.hasSiiStamp {
                Label("Timbre SII detectado", systemImage: "checkmark.seal.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.kairoEmerald)
            }

            if let note = viewModel.ocrNote {
                Text(note)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Form Fields Card

    private var expenseFormCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Detalle de la rendición")
                .font(.subheadline.weight(.bold))

            // Worker RUT
            fieldGroup(label: "Tu RUT (colaborador)") {
                TextField("18.456.789-K", text: $viewModel.workerRut)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.characters)
                    .padding(10)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                if !viewModel.workerRut.isEmpty {
                    rutStatusLine(viewModel.workerRutValidation)
                }
            }

            // Document Type + Category
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    docTypePicker
                    categoryPicker
                }
                VStack(spacing: 10) {
                    docTypePicker
                    categoryPicker
                }
            }

            // Commerce RUT
            fieldGroup(label: "RUT del comercio") {
                TextField("76.123.456-K", text: $viewModel.commerceRut)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.characters)
                    .padding(10)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                if !viewModel.commerceRut.isEmpty {
                    rutStatusLine(viewModel.commerceRutValidation)
                }
            }

            // Supplier name
            fieldGroup(label: "Comercio / Razón social") {
                TextField("Ej. Copec / Sodimac / Restaurante", text: $viewModel.supplierName)
                    .padding(10)
                    .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
            }

            // Folio & Total Amount
            HStack(spacing: 10) {
                fieldGroup(label: "Folio") {
                    TextField("12345", text: $viewModel.folio)
                        .keyboardType(.numberPad)
                        .padding(10)
                        .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }

                fieldGroup(label: "Monto total CLP") {
                    TextField("24990", text: $viewModel.totalAmountText)
                        .keyboardType(.numberPad)
                        .monospacedDigit()
                        .padding(10)
                        .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }
            }

            DatePicker("Fecha de emisión", selection: $viewModel.issueDate, displayedComponents: .date)
                .font(.subheadline)
        }
        .padding(KairoSpacing.md)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    private var docTypePicker: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Documento")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            Picker("Documento", selection: $viewModel.docType) {
                Text("Boleta").tag("BOLETA")
                Text("Factura").tag("FACTURA")
                Text("Honorarios").tag("BHE")
            }
            .pickerStyle(.menu)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
        }
    }

    private var categoryPicker: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Categoría")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            Picker("Categoría", selection: $viewModel.category) {
                ForEach(FieldPortalViewModel.categories, id: \.self) { cat in
                    Text(cat).tag(cat)
                }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
        }
    }

    // MARK: - Live Deterministic Policy Preview Banner

    private func policyPreviewBanner(_ result: PolicyEvaluationResult) -> some View {
        let color: Color = {
            switch result.decision {
            case .pass: return .kairoEmerald
            case .warn: return .kairoAmber
            case .block: return .kairoCrimson
            }
        }()
        let title: String = {
            switch result.decision {
            case .pass: return "Política OK · Aprobación directa"
            case .warn: return "Alerta de política · Irá a revisión"
            case .block: return "Bloqueo de política detectado"
            }
        }()
        let icon: String = {
            switch result.decision {
            case .pass: return "checkmark.shield.fill"
            case .warn: return "exclamationmark.triangle.fill"
            case .block: return "hand.raised.fill"
            }
        }()

        return VStack(alignment: .leading, spacing: 4) {
            Label(title, systemImage: icon)
                .font(.caption.weight(.bold))
                .foregroundStyle(color)
            Text(result.summary)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
    }

    // MARK: - Small UI Helpers

    private func fieldGroup<Content: View>(label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            content()
        }
    }

    private func rutStatusLine(_ result: RutValidationResult) -> some View {
        HStack(spacing: 4) {
            Image(systemName: result.valid ? "checkmark.circle.fill" : "xmark.circle.fill")
            Text(result.valid ? "RUT válido: \(result.formatted)" : (result.reason ?? "RUT inválido"))
        }
        .font(.caption2.weight(.medium))
        .foregroundStyle(result.valid ? Color.kairoEmerald : Color.kairoCrimson)
    }

    private func pasteFromClipboard() {
        guard let image = UIPasteboard.general.image,
              let data = image.jpegData(compressionQuality: 0.82) else {
            viewModel.ocrNote = "No hay una imagen en el portapapeles."
            return
        }
        Task {
            await viewModel.uploadAndExtract(
                apiClient: appState.apiClient,
                data: data,
                filename: "terreno-clipboard-\(Int(Date().timeIntervalSince1970)).jpg",
                mimeType: "image/jpeg"
            )
        }
    }

    private func handlePhotoSelection(_ item: PhotosPickerItem) async {
        defer { selectedPhotoItem = nil }
        do {
            guard let data = try await item.loadTransferable(type: Data.self) else { return }
            let jpegData: Data
            if let img = UIImage(data: data), let compressed = img.jpegData(compressionQuality: 0.82) {
                jpegData = compressed
            } else {
                jpegData = data
            }
            await viewModel.uploadAndExtract(
                apiClient: appState.apiClient,
                data: jpegData,
                filename: "boleta-foto-\(Int(Date().timeIntervalSince1970)).jpg",
                mimeType: "image/jpeg"
            )
        } catch {
            viewModel.submitError = "No se pudo leer la imagen seleccionada."
        }
    }

    private func handleFileImport(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            do {
                let data = try Data(contentsOf: url)
                let ext = url.pathExtension.lowercased()
                let mime = ext == "pdf" ? "application/pdf" : (ext == "png" ? "image/png" : "image/jpeg")
                Task {
                    await viewModel.uploadAndExtract(
                        apiClient: appState.apiClient,
                        data: data,
                        filename: url.lastPathComponent,
                        mimeType: mime
                    )
                }
            } catch {
                viewModel.submitError = "No se pudo leer el archivo seleccionado."
            }
        case .failure(let error):
            viewModel.submitError = error.localizedDescription
        }
    }
}
