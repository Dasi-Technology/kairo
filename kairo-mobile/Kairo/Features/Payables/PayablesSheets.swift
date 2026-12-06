import KairoDomain
import KairoNetworking
import PDFKit
import PhotosUI
import QuickLook
import SwiftUI
import UIKit
import UniformTypeIdentifiers

// MARK: - Shared Helpers

private enum PayablesCategoryOptions {
    static let all: [String] = [
        "Materiales de Obra",
        "Servicios",
        "Arriendo Maquinaria",
        "Alimentación",
        "Combustible y Peajes",
        "Transporte / Viáticos",
        "Rendición Terreno",
        "Software / SaaS",
        "Otros Gastos",
    ]
}

private enum ISO8601DateHelper {
    static func formatYYYYMMDD(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    static func parseYYYYMMDD(_ raw: String?) -> Date? {
        guard let raw, raw.count >= 10 else { return nil }
        let prefix = String(raw.prefix(10))
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: prefix)
    }
}

private func parseCLPDigits(_ raw: String) -> Int {
    let digits = raw.filter(\.isNumber)
    return Int(digits) ?? 0
}

// MARK: - 1. NewInvoiceSheet

struct NewInvoiceSheet: View {
    @Environment(\.dismiss) private var dismiss
    let appState: AppState
    let onCreated: () -> Void

    @State private var docType = "FACTURA"
    @State private var rut = ""
    @State private var supplierName = ""
    @State private var folio = ""
    @State private var issueDate = Date()
    @State private var totalAmountText = ""
    @State private var category = "Materiales de Obra"
    @State private var purchaseOrderNumber = ""
    @State private var isFactoringCeded = false
    @State private var factoringEntity = ""
    @State private var factoringRut = ""
    @State private var runLiveCroma = true

    // Attachment & Gemini OCR
    @State private var isScannerPresented = false
    @State private var isFileImporterPresented = false
    @State private var selectedPhotoItem: PhotosPickerItem?
    @State private var isExtracting = false
    @State private var attachmentRef: String?
    @State private var attachmentMimeType: String?
    @State private var attachmentImageHash: String?
    @State private var attachmentPreviewImage: UIImage?
    @State private var hasSiiStamp = false
    @State private var extractionNote: String?

    @State private var isSubmitting = false
    @State private var errorMessage: String?

    private var totalAmount: Int {
        parseCLPDigits(totalAmountText)
    }

    private var rutValidation: RutValidationResult {
        ChileanRut.validateMod11(rut)
    }

    private var factoringRutValidation: RutValidationResult? {
        let trimmed = factoringRut.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return ChileanRut.validateMod11(trimmed)
    }

    private var mathPreview: IvaBreakdown {
        DocumentMath.splitTotalWithIva(totalAmount)
    }

    private var canSubmit: Bool {
        !isSubmitting && !isExtracting && rutValidation.valid && totalAmount > 0
            && !supplierName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                ocrCaptureSection

                Section("Documento tributario") {
                    Picker("Tipo", selection: $docType) {
                        Text("Factura Electrónica").tag("FACTURA")
                        Text("Boleta Electrónica").tag("BOLETA")
                        Text("Boleta de Honorarios").tag("BHE")
                        Text("Nota de Crédito").tag("NC")
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("RUT Emisor (ej. 76.123.456-K)", text: $rut)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.characters)
                        if !rut.isEmpty {
                            HStack(spacing: 4) {
                                Image(systemName: rutValidation.valid ? "checkmark.circle.fill" : "xmark.circle.fill")
                                Text(rutValidation.valid ? "RUT válido: \(rutValidation.formatted)" : (rutValidation.reason ?? "RUT inválido"))
                            }
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(rutValidation.valid ? Color.kairoEmerald : Color.kairoCrimson)
                        }
                    }

                    TextField("Razón social / Proveedor", text: $supplierName)
                    TextField("Folio (ej. 45812)", text: $folio)
                        .keyboardType(.numberPad)
                    DatePicker("Fecha de emisión", selection: $issueDate, displayedComponents: .date)

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("Monto total CLP (ej. 1190000)", text: $totalAmountText)
                            .keyboardType(.numberPad)
                            .monospacedDigit()
                        if totalAmount > 0 {
                            Text("Neto: \(CLPFormatter.formatCLP(mathPreview.netAmount)) · IVA 19%: \(CLPFormatter.formatCLP(mathPreview.taxAmount))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                    }

                    Picker("Categoría", selection: $category) {
                        ForEach(PayablesCategoryOptions.all, id: \.self) { item in
                            Text(item).tag(item)
                        }
                    }
                }

                Section("Control y cumplimiento") {
                    TextField("Orden de Compra (ej. OC-2026-041)", text: $purchaseOrderNumber)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.characters)

                    if totalAmount >= appState.ocThresholdClp && purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Label(
                            "Sobre \(CLPFormatter.formatCLP(appState.ocThresholdClp)) requiere OC (Three-Way Matching).",
                            systemImage: "exclamationmark.triangle.fill"
                        )
                        .font(.caption)
                        .foregroundStyle(Color.kairoAmber)
                    }

                    Toggle("Cedida a Factoring (Ley 19.983)", isOn: $isFactoringCeded)

                    if isFactoringCeded {
                        TextField("Entidad Factoring (ej. Tanner / Eurocapital)", text: $factoringEntity)
                        VStack(alignment: .leading, spacing: 4) {
                            TextField("RUT Factoring (opcional)", text: $factoringRut)
                                .autocorrectionDisabled()
                                .textInputAutocapitalization(.characters)
                            if let check = factoringRutValidation {
                                Text(check.valid ? "RUT Factoring válido: \(check.formatted)" : (check.reason ?? "RUT inválido"))
                                    .font(.caption2)
                                    .foregroundStyle(check.valid ? Color.kairoEmerald : Color.kairoCrimson)
                            }
                        }
                    }

                    Toggle("Auditar proveedor con Escudo Croma en vivo", isOn: $runLiveCroma)
                }

                if let errorMessage {
                    Section {
                        Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                    }
                }
            }
            .navigationTitle("Ingresar factura AP")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await submit() }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                        } else {
                            Text("Guardar")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(!canSubmit)
                }
            }
            .sheet(isPresented: $isScannerPresented) {
                ReceiptScannerView(
                    onScanImageData: { data, filename in
                        isScannerPresented = false
                        Task { await uploadAndExtract(data: data, filename: filename, mimeType: "image/jpeg") }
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
        }
    }

    private var ocrCaptureSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "sparkles")
                        .foregroundStyle(Color.kairoCobalt)
                    Text("Autocompletar con Gemini OCR")
                        .font(.subheadline.weight(.semibold))
                    Spacer()
                    if isExtracting {
                        ProgressView()
                            .controlSize(.small)
                    }
                }

                KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                    if ReceiptScannerView.isSupported {
                        Button {
                            isScannerPresented = true
                        } label: {
                            Label("Escanear", systemImage: "camera.viewfinder")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                        .disabled(isExtracting)
                    }

                    PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                        Label("Foto", systemImage: "photo")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .disabled(isExtracting)

                    Button {
                        isFileImporterPresented = true
                    } label: {
                        Label("PDF / Archivo", systemImage: "doc.badge.plus")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .disabled(isExtracting)

                    Button {
                        pasteClipboardImage()
                    } label: {
                        Label("Pegar", systemImage: "doc.on.clipboard")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .disabled(isExtracting)
                }

                if let attachmentPreviewImage {
                    Image(uiImage: attachmentPreviewImage)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 150)
                        .clipShape(RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                } else if attachmentRef != nil {
                    Label("Archivo adjunto listo (\(attachmentMimeType ?? "PDF"))", systemImage: "paperclip")
                        .font(.caption)
                        .foregroundStyle(Color.kairoEmerald)
                }

                if hasSiiStamp {
                    Label("Timbre SII detectado automáticamente", systemImage: "checkmark.seal.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.kairoEmerald)
                }

                if let extractionNote {
                    Text(extractionNote)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func pasteClipboardImage() {
        guard let image = UIPasteboard.general.image,
              let data = image.jpegData(compressionQuality: 0.82) else {
            extractionNote = "No hay una imagen en el portapapeles."
            return
        }
        Task { await uploadAndExtract(data: data, filename: "clipboard-\(Int(Date().timeIntervalSince1970)).jpg", mimeType: "image/jpeg") }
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
            await uploadAndExtract(
                data: jpegData,
                filename: "factura-\(Int(Date().timeIntervalSince1970)).jpg",
                mimeType: "image/jpeg"
            )
        } catch {
            errorMessage = "No se pudo cargar la foto seleccionada."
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
                Task { await uploadAndExtract(data: data, filename: url.lastPathComponent, mimeType: mime) }
            } catch {
                errorMessage = "No se pudo leer el archivo seleccionado."
            }
        case .failure(let error):
            errorMessage = error.localizedDescription
        }
    }

    private func uploadAndExtract(data: Data, filename: String, mimeType: String) async {
        isExtracting = true
        errorMessage = nil
        extractionNote = "Analizando documento con Gemini…"
        defer { isExtracting = false }

        if mimeType.hasPrefix("image/"), let img = UIImage(data: data) {
            attachmentPreviewImage = img
        } else {
            attachmentPreviewImage = nil
        }

        do {
            var form = MultipartFormData()
            form.append(name: "extract", value: "true")
            form.appendFile(name: "file", filename: filename, mimeType: mimeType, data: data)

            let res: UploadReceiptResponse = try await appState.apiClient.uploadMultipart(
                "/api/uploads",
                queryItems: [URLQueryItem(name: "extract", value: "true")],
                formData: form
            )

            attachmentRef = res.attachmentRef
            attachmentMimeType = res.mimeType
            attachmentImageHash = res.imageHash

            if let extracted = res.extracted {
                applyExtracted(extracted)
                extractionNote = "Campos completados automáticamente. Verifica los datos antes de guardar."
            } else if let err = res.extractionError {
                extractionNote = err
            } else {
                extractionNote = "Archivo subido correctamente."
            }
        } catch {
            errorMessage = error.localizedDescription
            extractionNote = nil
        }
    }

    private func applyExtracted(_ fields: ExtractedInvoiceFieldsDTO) {
        if let t = fields.tipo_documento?.uppercased(), ["FACTURA", "BOLETA", "BHE", "NC"].contains(t) {
            docType = t
        }
        if let r = fields.rut_emisor, !r.isEmpty { rut = ChileanRut.format(r) }
        if let name = fields.razon_social, !name.isEmpty { supplierName = name }
        if let f = fields.folio, !f.isEmpty { folio = f }
        if let parsedDate = ISO8601DateHelper.parseYYYYMMDD(fields.fecha) { issueDate = parsedDate }
        if let total = fields.monto_total, total > 0 { totalAmountText = String(total) }
        if let oc = fields.referencia_oc, !oc.isEmpty { purchaseOrderNumber = oc }
        if let cat = fields.categoria_sugerida, PayablesCategoryOptions.all.contains(cat) { category = cat }
        hasSiiStamp = fields.tiene_timbre_sii == true
    }

    private func submit() async {
        isSubmitting = true
        errorMessage = nil
        defer { isSubmitting = false }

        do {
            let trimmedOC = purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines)
            let trimmedEntity = factoringEntity.trimmingCharacters(in: .whitespacesAndNewlines)
            let trimmedFactoringRut = factoringRut.trimmingCharacters(in: .whitespacesAndNewlines)

            let body = CreateDocumentRequest(
                direction: "AP",
                source: attachmentRef != nil ? "UPLOAD" : "MANUAL",
                docType: docType,
                issueDate: ISO8601DateHelper.formatYYYYMMDD(issueDate),
                rut: rutValidation.formatted,
                supplierName: supplierName.trimmingCharacters(in: .whitespacesAndNewlines),
                folio: folio.trimmingCharacters(in: .whitespacesAndNewlines),
                totalAmount: totalAmount,
                category: category,
                purchaseOrderNumber: trimmedOC.isEmpty ? nil : trimmedOC,
                isFactoringCeded: isFactoringCeded,
                factoringEntity: isFactoringCeded && !trimmedEntity.isEmpty ? trimmedEntity : nil,
                factoringRut: isFactoringCeded && !trimmedFactoringRut.isEmpty ? ChileanRut.format(trimmedFactoringRut) : nil,
                attachmentRef: attachmentRef,
                mimeType: attachmentMimeType,
                imageHash: attachmentImageHash,
                runLiveCroma: runLiveCroma
            )

            let res: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/documents",
                method: .post,
                body: body
            )

            appState.showToast("Factura #\(res.document.folio ?? "S/N") ingresada (\(res.document.status))")
            appState.triggerRefresh()
            onCreated()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - 2. CompleteCaptureSheet (WhatsApp Incomplete Capture with Duo Split Preview)

struct CompleteCaptureSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    let appState: AppState
    let capture: CaptureItemDTO
    let onCompleted: () -> Void

    @State private var docType = "FACTURA"
    @State private var rut = ""
    @State private var supplierName = ""
    @State private var folio = ""
    @State private var totalAmountText = ""
    @State private var category = "Servicios"

    @State private var isCompactPreviewPresented = false
    @State private var isLoadingAttachment = false
    @State private var previewImage: UIImage?
    @State private var localAttachmentURL: URL?
    @State private var quickLookURL: URL?
    @State private var isSubmitting = false
    @State private var errorMessage: String?

    private var rutValidation: RutValidationResult {
        ChileanRut.validateMod11(rut)
    }

    private var totalAmount: Int {
        parseCLPDigits(totalAmountText)
    }

    private var canSubmit: Bool {
        !isSubmitting && rutValidation.valid && totalAmount > 0
            && !supplierName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        NavigationStack {
            DuoSplitContainer(
                splitRatio: 0.48,
                isCompactSecondaryPresented: $isCompactPreviewPresented
            ) {
                captureForm
            } secondary: {
                attachmentPane
            }
            .navigationTitle("Completar captura WhatsApp")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }

                if horizontalSizeClass != .regular && capture.attachmentRef != nil {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            isCompactPreviewPresented = true
                        } label: {
                            Label("Comprobante", systemImage: "doc.viewfinder")
                        }
                    }
                    .axisBehavior(.verticalPreferred)
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await submit() }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                        } else {
                            Text("Crear documento")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(!canSubmit)
                }
            }
            .quickLookPreview($quickLookURL)
            .task {
                prefillFromExtractedFields()
                await loadAttachment()
            }
        }
    }

    private var captureForm: some View {
        Form {
            if horizontalSizeClass != .regular && capture.attachmentRef != nil {
                Section("Comprobante recibido") {
                    if let previewImage {
                        Button {
                            if let localAttachmentURL {
                                quickLookURL = localAttachmentURL
                            } else {
                                isCompactPreviewPresented = true
                            }
                        } label: {
                            Image(uiImage: previewImage)
                                .resizable()
                                .scaledToFit()
                                .frame(maxHeight: 170)
                                .frame(maxWidth: .infinity)
                                .clipShape(RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    } else if isLoadingAttachment {
                        HStack {
                            ProgressView()
                            Text("Cargando comprobante…")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    } else if let localAttachmentURL {
                        Button {
                            quickLookURL = localAttachmentURL
                        } label: {
                            Label("Abrir comprobante (\(capture.mimeType))", systemImage: "doc.richtext")
                        }
                    }
                }
            }

            Section("Datos del documento") {
                Picker("Tipo", selection: $docType) {
                    Text("Factura").tag("FACTURA")
                    Text("Boleta").tag("BOLETA")
                    Text("Boleta Honorarios").tag("BHE")
                    Text("Nota de Crédito").tag("NC")
                }

                VStack(alignment: .leading, spacing: 4) {
                    TextField("RUT Emisor", text: $rut)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.characters)
                    if !rut.isEmpty {
                        Text(rutValidation.valid ? "RUT válido: \(rutValidation.formatted)" : (rutValidation.reason ?? "RUT inválido"))
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(rutValidation.valid ? Color.kairoEmerald : Color.kairoCrimson)
                    }
                }

                TextField("Razón social / Comercio", text: $supplierName)
                TextField("Folio", text: $folio)
                    .keyboardType(.numberPad)
                TextField("Monto total CLP", text: $totalAmountText)
                    .keyboardType(.numberPad)
                    .monospacedDigit()

                Picker("Categoría", selection: $category) {
                    ForEach(PayablesCategoryOptions.all, id: \.self) { item in
                        Text(item).tag(item)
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
    }

    private var attachmentPane: some View {
        VStack(spacing: 12) {
            HStack {
                Label("Comprobante WhatsApp", systemImage: "paperclip")
                    .font(.subheadline.weight(.semibold))
                Spacer()
                if let localAttachmentURL {
                    Button {
                        quickLookURL = localAttachmentURL
                    } label: {
                        Label("Ampliar", systemImage: "arrow.up.left.and.arrow.down.right")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                }
                if horizontalSizeClass != .regular {
                    Button("Listo") { isCompactPreviewPresented = false }
                        .font(.caption.weight(.semibold))
                }
            }
            .padding(.horizontal, KairoSpacing.md)
            .padding(.top, KairoSpacing.md)

            if isLoadingAttachment {
                Spacer()
                ProgressView("Descargando comprobante…")
                Spacer()
            } else if let previewImage {
                ScrollView([.horizontal, .vertical]) {
                    Image(uiImage: previewImage)
                        .resizable()
                        .scaledToFit()
                        .padding(KairoSpacing.md)
                }
            } else if let localAttachmentURL, capture.mimeType == "application/pdf" {
                CapturePDFView(url: localAttachmentURL)
            } else {
                Spacer()
                KairoEmptyStateView(
                    title: "Sin vista previa",
                    systemImage: "doc.questionmark",
                    description: "Esta captura no contiene un archivo previsualizable."
                )
                Spacer()
            }
        }
        .background(Color.kairoCanvas)
    }

    private func prefillFromExtractedFields() {
        guard let raw = capture.extractedFields,
              let data = raw.data(using: .utf8),
              let parsed = try? JSONDecoder().decode(ExtractedInvoiceFieldsDTO.self, from: data) else {
            return
        }
        if let t = parsed.tipo_documento?.uppercased(), ["FACTURA", "BOLETA", "BHE", "NC"].contains(t) {
            docType = t
        }
        if let r = parsed.rut_emisor, !r.isEmpty { rut = ChileanRut.format(r) }
        if let n = parsed.razon_social, !n.isEmpty { supplierName = n }
        if let f = parsed.folio, !f.isEmpty { folio = f }
        if let total = parsed.monto_total, total > 0 { totalAmountText = String(total) }
        if let c = parsed.categoria_sugerida, PayablesCategoryOptions.all.contains(c) { category = c }
    }

    private func loadAttachment() async {
        guard let ref = capture.attachmentRef, !ref.isEmpty else { return }
        isLoadingAttachment = true
        defer { isLoadingAttachment = false }

        do {
            let ext = capture.mimeType == "application/pdf" ? "pdf" : "jpg"
            let downloaded = try await appState.apiClient.downloadFile(
                ref,
                defaultFilename: "whatsapp-\(capture.id).\(ext)"
            )
            let fileURL = try FileExportService.writeTemporaryExport(downloaded)
            localAttachmentURL = fileURL
            if capture.mimeType.hasPrefix("image/"), let img = UIImage(data: downloaded.data) {
                previewImage = img
            }
        } catch {
            // Non-blocking: user can still complete fields manually.
        }
    }

    private func submit() async {
        isSubmitting = true
        errorMessage = nil
        defer { isSubmitting = false }

        do {
            let body = CompleteCaptureRequest(
                rut: rutValidation.formatted,
                supplierName: supplierName.trimmingCharacters(in: .whitespacesAndNewlines),
                docType: docType,
                folio: folio.trimmingCharacters(in: .whitespacesAndNewlines),
                totalAmount: totalAmount,
                category: category
            )
            let res: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/captures/\(capture.id)",
                method: .post,
                body: body
            )
            appState.showToast("Captura convertida en documento #\(res.document.folio ?? "S/N")")
            appState.triggerRefresh()
            onCompleted()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct CapturePDFView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.document = PDFDocument(url: url)
        return view
    }

    func updateUIView(_ uiView: PDFView, context: Context) {
        if uiView.document?.documentURL != url {
            uiView.document = PDFDocument(url: url)
        }
    }
}

// MARK: - 3. PayrollExportSheet (Multi-Bank Payroll Preview + CSV/TXT Export)

struct PayrollExportSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: PayablesViewModel
    let targetIds: [String]?
    let onExported: () -> Void

    @State private var bank: String
    @State private var payerAccount: String
    @State private var delimiter: String
    @State private var rutFormat: String

    @State private var isLoadingPreview = false
    @State private var preview: PayrollPreviewResponse?
    @State private var isExporting = false
    @State private var exportedFileURL: URL?
    @State private var quickLookURL: URL?
    @State private var errorMessage: String?

    init(
        appState: AppState,
        viewModel: PayablesViewModel,
        targetIds: [String]?,
        onExported: @escaping () -> Void
    ) {
        self.appState = appState
        self.viewModel = viewModel
        self.targetIds = targetIds
        self.onExported = onExported
        self._bank = State(initialValue: viewModel.defaultPayrollBank)
        self._payerAccount = State(initialValue: viewModel.defaultPayerAccount)
        self._delimiter = State(initialValue: viewModel.defaultPayrollDelimiter)
        self._rutFormat = State(initialValue: viewModel.defaultPayrollRutFormat)
    }

    private var previewKey: String {
        "\(bank)|\(payerAccount)|\(delimiter)|\(rutFormat)"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Plantilla bancaria") {
                    Picker("Banco destino", selection: $bank) {
                        Text("BancoEstado (CSV)").tag("banco_estado")
                        Text("Banco de Chile (CSV)").tag("banco_chile")
                        Text("Banco de Chile (TXT 106-char)").tag("banco_chile_txt")
                        Text("Banco Santander (CSV)").tag("santander")
                        Text("Banco BCI (CSV)").tag("bci")
                        Text("Formato personalizado").tag("custom")
                    }

                    TextField("Cuenta de cargo empresa", text: $payerAccount)
                        .autocorrectionDisabled()
                        .monospacedDigit()

                    if bank != "banco_chile_txt" {
                        Picker("Separador CSV", selection: $delimiter) {
                            Text("Punto y coma (;) · Excel Chile").tag(";")
                            Text("Coma (,) · Estándar").tag(",")
                        }
                    }

                    Picker("Formato RUT", selection: $rutFormat) {
                        Text("Sin puntos ni guión (76123456K)").tag("clean")
                        Text("Formateado (76.123.456-K)").tag("formatted")
                    }
                }

                Section("Vista previa en vivo") {
                    if isLoadingPreview {
                        HStack(spacing: 8) {
                            ProgressView()
                            Text("Calculando nómina y beneficiarios Ley 19.983…")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    } else if let preview {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(preview.count) pago(s) incluidos")
                                    .font(.subheadline.weight(.semibold))
                                Text(preview.filename)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            CLPAmountText(amount: preview.totalAmount)
                                .font(.headline.weight(.bold))
                        }

                        if !preview.missingBankSuppliers.isEmpty {
                            VStack(alignment: .leading, spacing: 4) {
                                Label(
                                    "Proveedores sin cuenta bancaria (\(preview.missingBankSuppliers.count))",
                                    systemImage: "exclamationmark.triangle.fill"
                                )
                                .font(.caption.weight(.bold))
                                .foregroundStyle(Color.kairoAmber)

                                Text(preview.missingBankSuppliers.joined(separator: ", "))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        if !preview.rows.isEmpty {
                            ForEach(Array(preview.rows.prefix(5).enumerated()), id: \.offset) { idx, row in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Fila \(idx + 1)")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(.secondary)
                                    Text(row.map(\.displayString).joined(separator: " · "))
                                        .font(.caption2)
                                        .lineLimit(2)
                                        .monospacedDigit()
                                }
                            }
                        }
                    } else if let errorMessage {
                        Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                    }
                }

                if let exportedFileURL {
                    Section("Archivo generado") {
                        Label("Nómina lista y facturas marcadas como En Nómina", systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.kairoEmerald)

                        ShareLink(item: exportedFileURL) {
                            Label("Compartir / Guardar archivo", systemImage: "square.and.arrow.up")
                                .fontWeight(.semibold)
                        }

                        Button {
                            quickLookURL = exportedFileURL
                        } label: {
                            Label("Previsualizar archivo", systemImage: "eye")
                        }
                    }
                }
            }
            .navigationTitle("Exportar nómina bancaria")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await exportPayroll() }
                    } label: {
                        if isExporting {
                            ProgressView()
                        } else {
                            Text("Generar archivo")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(isExporting || (preview?.count ?? 0) == 0)
                }
            }
            .quickLookPreview($quickLookURL)
            .task(id: previewKey) {
                await loadPreview()
            }
        }
    }

    private func loadPreview() async {
        isLoadingPreview = true
        errorMessage = nil
        defer { isLoadingPreview = false }

        do {
            let body = PayrollRequestBody(
                bank: bank,
                ids: targetIds,
                delimiter: delimiter,
                rutFormat: rutFormat,
                payerAccount: payerAccount,
                preview: true,
                markScheduled: false
            )
            preview = try await appState.apiClient.request(
                "/api/payroll",
                method: .post,
                body: body
            )
        } catch {
            preview = nil
            errorMessage = error.localizedDescription
        }
    }

    private func exportPayroll() async {
        isExporting = true
        errorMessage = nil
        defer { isExporting = false }

        do {
            let body = PayrollRequestBody(
                bank: bank,
                ids: targetIds,
                delimiter: delimiter,
                rutFormat: rutFormat,
                payerAccount: payerAccount,
                preview: false,
                markScheduled: true
            )
            let fallbackName = bank == "banco_chile_txt" ? "nomina-bchile.txt" : "nomina-\(bank).csv"
            let downloaded = try await appState.apiClient.downloadFile(
                "/api/payroll",
                method: .post,
                body: body,
                defaultFilename: preview?.filename ?? fallbackName
            )
            let url = try FileExportService.writeTemporaryExport(downloaded)
            exportedFileURL = url
            appState.showToast("Nómina \(downloaded.filename) generada correctamente")
            appState.triggerRefresh()
            onExported()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - 4. PaykuPayoutSheet (Dispersión directa Payku + Face ID + Ley 19.983)

struct PaykuPayoutSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let eligibleDocs: [DocumentDTO]
    let onCompleted: () -> Void

    @State private var useSandboxOverride = false
    @State private var isExecuting = false
    @State private var results: [PaykuPayoutResultItemDTO]?
    @State private var errorMessage: String?

    private var totalClp: Int {
        if useSandboxOverride {
            return eligibleDocs.count * 1_000
        }
        return eligibleDocs.reduce(0) { $0 + $1.totalAmount }
    }

    var body: some View {
        NavigationStack {
            List {
                if eligibleDocs.isEmpty {
                    Section {
                        KairoEmptyStateView(
                            title: "Sin facturas elegibles",
                            systemImage: "checkmark.shield",
                            description: "Selecciona facturas aprobadas (sin duplicados) para dispersar con Payku."
                        )
                    }
                } else {
                    Section("Resumen de dispersión") {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(eligibleDocs.count) transferencia(s) Payku")
                                    .font(.headline.weight(.semibold))
                                Text("Verifica los beneficiarios antes de autorizar con \(BiometricAuthService.biometryLabel()).")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            CLPAmountText(amount: totalClp)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(Color.kairoCobalt)
                        }

                        Toggle("Modo prueba Sandbox ($1.000 CLP c/u)", isOn: $useSandboxOverride)
                            .font(.subheadline)
                    }

                    Section("Beneficiarios resueltos (Ley 19.983)") {
                        ForEach(eligibleDocs) { doc in
                            let target = PayrollTargetResolver.resolve(
                                PayrollDocInput(
                                    folio: doc.folio,
                                    totalAmount: doc.totalAmount,
                                    isFactoringCeded: doc.isFactoringCeded,
                                    factoringEntity: doc.factoringEntity,
                                    factoringRut: doc.factoringRut,
                                    factoringBankInfo: doc.factoringBankInfo,
                                    counterpartyRut: doc.counterparty.rut,
                                    counterpartyName: doc.counterparty.name,
                                    counterpartyBankInfo: doc.counterparty.bankAccountInfo
                                )
                            )
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(target.beneficiaryName)
                                        .font(.subheadline.weight(.semibold))
                                    Spacer()
                                    CLPAmountText(amount: useSandboxOverride ? 1_000 : doc.totalAmount)
                                        .font(.subheadline.weight(.bold))
                                }

                                Text("RUT \(target.beneficiaryRut) · \(target.bank) (\(target.accountNumber))")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()

                                if target.isFactoringRedirected {
                                    Label(target.observation, systemImage: "exclamationmark.shield.fill")
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(Color.kairoCrimson)
                                }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }

                if let results {
                    Section("Resultado de dispersión") {
                        ForEach(results) { item in
                            HStack(alignment: .top, spacing: 8) {
                                Image(systemName: item.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                                    .foregroundStyle(item.ok ? Color.kairoEmerald : Color.kairoCrimson)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(item.beneficiary) · #\(item.folio ?? "S/N")")
                                        .font(.subheadline.weight(.semibold))
                                    if item.ok {
                                        Text("Orden \(item.orderId ?? "OK") · \(CLPFormatter.formatCLP(item.amount))")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                            .monospacedDigit()
                                    } else {
                                        Text(item.error ?? "Error en transferencia Payku")
                                            .font(.caption)
                                            .foregroundStyle(Color.kairoCrimson)
                                    }
                                }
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
            .navigationTitle("Pagar con Payku")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
                if !eligibleDocs.isEmpty && results == nil {
                    ToolbarItem(placement: .confirmationAction) {
                        Button {
                            Task { await authorizeAndPayout() }
                        } label: {
                            if isExecuting {
                                ProgressView()
                            } else {
                                Label("Autorizar pago", systemImage: "faceid")
                                    .fontWeight(.semibold)
                            }
                        }
                        .disabled(isExecuting)
                    }
                }
            }
        }
    }

    private func authorizeAndPayout() async {
        errorMessage = nil
        let biometryOk = await BiometricAuthService.authenticate(
            reason: "Autorizar dispersión Payku por \(CLPFormatter.formatCLP(totalClp))"
        )
        guard biometryOk else {
            errorMessage = "Autorización biométrica cancelada."
            return
        }

        isExecuting = true
        defer { isExecuting = false }

        do {
            let body = PaykuPayoutRequestBody(
                documentIds: eligibleDocs.map(\.id),
                sandboxAmountOverride: useSandboxOverride ? 1_000 : nil
            )
            let res: PaykuPayoutResponse = try await appState.apiClient.request(
                "/api/payku/payout",
                method: .post,
                body: body
            )
            results = res.results ?? []
            if res.succeeded > 0 {
                appState.showToast("Payku: \(res.succeeded) transferencia(s) enviada(s)")
                appState.triggerRefresh()
                onCompleted()
            } else {
                appState.showToast("Payku no pudo procesar los pagos (\(res.failed) error(es))", isError: true)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - 5. NewFundSheet (Asignar Fondo por Rendir)

struct NewFundSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let onCreated: () -> Void

    @State private var name = ""
    @State private var code = "#"
    @State private var ownerName = ""
    @State private var ownerRut = ""
    @State private var budgetText = "500000"
    @State private var hasClosingDate = false
    @State private var closingDate = Calendar.current.date(byAdding: .day, value: 30, to: Date()) ?? Date()
    @State private var accessPin = ""

    @State private var isSubmitting = false
    @State private var errorMessage: String?

    private var budgetAmount: Int {
        parseCLPDigits(budgetText)
    }

    private var ownerRutValidation: RutValidationResult? {
        let trimmed = ownerRut.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return ChileanRut.validateMod11(trimmed)
    }

    private var canSubmit: Bool {
        let trimmedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
        let rutOK = ownerRutValidation?.valid ?? true
        return !isSubmitting
            && !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && trimmedCode.count >= 2
            && !ownerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && budgetAmount > 0
            && rutOK
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Identificación del fondo") {
                    TextField("Nombre (ej. Obra Norte - Fase 2)", text: $name)
                    TextField("Código (ej. #ObraNorte)", text: $code)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                    TextField("Responsable (ej. Matías Rojas)", text: $ownerName)

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("RUT responsable (opcional)", text: $ownerRut)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.characters)
                        if let check = ownerRutValidation {
                            Text(check.valid ? "RUT válido: \(check.formatted)" : (check.reason ?? "RUT inválido"))
                                .font(.caption2)
                                .foregroundStyle(check.valid ? Color.kairoEmerald : Color.kairoCrimson)
                        }
                    }
                }

                Section("Presupuesto y acceso terreno") {
                    TextField("Presupuesto CLP (ej. 500000)", text: $budgetText)
                        .keyboardType(.numberPad)
                        .monospacedDigit()

                    Toggle("Definir fecha de cierre previsto", isOn: $hasClosingDate)
                    if hasClosingDate {
                        DatePicker("Cierre previsto", selection: $closingDate, displayedComponents: .date)
                    }

                    TextField("PIN portal terreno (ej. 1234)", text: $accessPin)
                        .keyboardType(.numberPad)
                        .monospacedDigit()
                }

                if let errorMessage {
                    Section {
                        Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                    }
                }
            }
            .navigationTitle("Asignar fondo por rendir")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await submit() }
                    } label: {
                        if isSubmitting {
                            ProgressView()
                        } else {
                            Text("Crear fondo")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(!canSubmit)
                }
            }
        }
    }

    private func submit() async {
        isSubmitting = true
        errorMessage = nil
        defer { isSubmitting = false }

        do {
            let trimmedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
            let normalizedCode = trimmedCode.hasPrefix("#") ? trimmedCode : "#\(trimmedCode)"
            let trimmedPin = accessPin.trimmingCharacters(in: .whitespacesAndNewlines)

            let body = CreateFundRequest(
                name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                code: normalizedCode,
                ownerName: ownerName.trimmingCharacters(in: .whitespacesAndNewlines),
                ownerRut: ownerRutValidation?.formatted,
                budgetAmount: budgetAmount,
                closingDate: hasClosingDate ? ISO8601DateHelper.formatYYYYMMDD(closingDate) : nil,
                accessPin: trimmedPin.isEmpty ? nil : trimmedPin
            )

            let res: FundMutationResponse = try await appState.apiClient.request(
                "/api/funds",
                method: .post,
                body: body
            )
            appState.showToast("Fondo \(res.fund.code) asignado correctamente")
            appState.triggerRefresh()
            onCreated()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
