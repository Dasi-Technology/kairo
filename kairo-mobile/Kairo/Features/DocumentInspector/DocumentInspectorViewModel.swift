import Foundation
import KairoDomain
import KairoNetworking
import Observation

struct DocumentPatchPayload: Encodable, Sendable {
    var status: String?
    var folio: String?
    var issueDate: String?
    var category: String?
    var netAmount: Int?
    var taxAmount: Int?
    var totalAmount: Int?
    var duplicateStatus: String?
    var isFactoringCeded: Bool?
    var factoringEntity: String?
    var factoringRut: String?
    var factoringBankInfo: BankAccountJSON?
    var purchaseOrderNumber: String?
    var notes: String?
    var auditReason: String?
}

@MainActor
@Observable
public final class DocumentInspectorViewModel {
    public enum InspectorTab: String, CaseIterable {
        case detail = "Detalle y edición"
        case traces = "Cómo se revisó"
    }

    public var document: DocumentDTO
    public let ocThresholdClp: Int

    public var selectedTab: InspectorTab = .detail
    public var folio: String = ""
    public var issueDate: Date = Date()
    public var category: String = ""
    public var netAmount: Int = 0
    public var taxAmount: Int = 0
    public var totalAmount: Int = 0
    public var notes: String = ""
    public var purchaseOrderNumber: String = ""

    public var isFactoringCeded: Bool = false
    public var factoringEntity: String = ""
    public var factoringRut: String = ""
    public var factoringBank: String = ""
    public var factoringAccount: String = ""

    public var isSaving: Bool = false
    public var errorMessage: String?

    public var attachmentData: Data?
    public var attachmentLocalURL: URL?
    public var isLoadingAttachment: Bool = false

    public init(document: DocumentDTO, ocThresholdClp: Int = 2_500_000) {
        self.document = document
        self.ocThresholdClp = ocThresholdClp
        syncFromDocument(document)
    }

    public func syncFromDocument(_ doc: DocumentDTO) {
        self.document = doc
        self.selectedTab = .detail
        self.folio = doc.folio ?? ""
        self.issueDate = CLPFormatter.parseISODate(doc.issueDate) ?? Date()
        self.category = doc.category ?? ""
        self.netAmount = doc.netAmount
        self.taxAmount = doc.taxAmount
        self.totalAmount = doc.totalAmount
        self.notes = doc.notes ?? ""
        self.purchaseOrderNumber = doc.purchaseOrderNumber ?? ""

        self.isFactoringCeded = doc.isFactoringCeded
        self.factoringEntity = doc.factoringEntity ?? ""
        self.factoringRut = doc.factoringRut ?? ""
        let parsedFactoringBank = BankAccountJSON.parse(doc.factoringBankInfo)
        self.factoringBank = parsedFactoringBank?.bank ?? ""
        self.factoringAccount = parsedFactoringBank?.accountNumber ?? ""

        self.errorMessage = nil
        self.attachmentData = nil
        self.attachmentLocalURL = nil
    }

    // MARK: - Computed Domain Guards

    public var directionLabel: String {
        switch document.direction {
        case "AR": "Cuenta por cobrar"
        case "EXPENSE": "Rendición de gasto"
        default: "Factura de proveedor"
        }
    }

    public var approveLabel: String {
        switch document.direction {
        case "EXPENSE": "Aprobar rendición"
        case "AR": "Confirmar"
        default: "Aprobar pago"
        }
    }

    public var needsOc: Bool {
        document.direction == "AP" && totalAmount >= ocThresholdClp
    }

    public var approveBlockedByFactoring: Bool {
        isFactoringCeded && factoringEntity.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var approveBlockedByOc: Bool {
        needsOc && purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var factoringRutCheck: RutValidationResult? {
        let trimmed = factoringRut.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return ChileanRut.validateMod11(trimmed)
    }

    public var counterpartyBank: BankAccountJSON? {
        BankAccountJSON.parse(document.counterparty.bankAccountInfo)
    }

    public var attachmentCapture: CaptureAttachmentDTO? {
        document.captures?.first(where: { !($0.attachmentRef ?? "").isEmpty })
    }

    public var isPdfAttachment: Bool {
        guard let cap = attachmentCapture else { return false }
        return cap.mimeType == "application/pdf" || (cap.attachmentRef?.lowercased().hasSuffix(".pdf") ?? false)
    }

    public var duplicateDescription: String {
        switch document.duplicateStatus {
        case "EXACT_DATA": "Duplicado exacto (mismo RUT, folio y monto)"
        case "EXACT_IMAGE": "Archivo duplicado (misma imagen o PDF)"
        case "PARTIAL": "Posible duplicado (mismo RUT y monto en ±2 días)"
        default: "Documento duplicado"
        }
    }

    // MARK: - Deterministic Amount Updates

    public func updateNetAmount(_ nextNet: Int) {
        netAmount = max(0, nextNet)
        totalAmount = netAmount + taxAmount
    }

    public func updateTaxAmount(_ nextTax: Int) {
        taxAmount = max(0, nextTax)
        totalAmount = netAmount + taxAmount
    }

    public func updateTotalAmount(_ nextTotal: Int) {
        let breakdown = DocumentMath.splitTotalWithIva(max(0, nextTotal))
        totalAmount = breakdown.totalAmount
        netAmount = breakdown.netAmount
        taxAmount = breakdown.taxAmount
    }

    // MARK: - Authenticated Attachment Fetch

    public func loadAttachment(client: APIClient) async {
        guard let ref = attachmentCapture?.attachmentRef, !ref.isEmpty else { return }
        guard attachmentData == nil && !isLoadingAttachment else { return }
        isLoadingAttachment = true
        defer { isLoadingAttachment = false }

        do {
            let req = try await client.attachmentRequest(for: ref)
            let (data, response) = try await URLSession.shared.data(for: req)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
                return
            }
            attachmentData = data

            let ext = isPdfAttachment ? "pdf" : (URL(string: ref)?.pathExtension.isEmpty == false ? URL(string: ref)!.pathExtension : "jpg")
            let fileURL = FileManager.default.temporaryDirectory
                .appendingPathComponent("kairo-doc-\(document.id).\(ext)")
            try? data.write(to: fileURL, options: .atomic)
            attachmentLocalURL = fileURL
        } catch {
            // Silently ignore preview load failures; user still sees document fields.
        }
    }

    // MARK: - Mutations (`PATCH /api/documents/[id]`)

    public func saveEdits(appState: AppState) async -> DocumentDTO? {
        let bankInfo: BankAccountJSON? = isFactoringCeded
            ? ((!factoringBank.trimmingCharacters(in: .whitespaces).isEmpty || !factoringAccount.trimmingCharacters(in: .whitespaces).isEmpty)
                ? BankAccountJSON(
                    bank: factoringBank.trimmingCharacters(in: .whitespaces).isEmpty ? "Banco Cesionario" : factoringBank.trimmingCharacters(in: .whitespaces),
                    accountType: "Cuenta Corriente",
                    accountNumber: factoringAccount.trimmingCharacters(in: .whitespaces).isEmpty ? "VER-CESION" : factoringAccount.trimmingCharacters(in: .whitespaces)
                )
                : nil)
            : nil

        let payload = DocumentPatchPayload(
            folio: folio.trimmingCharacters(in: .whitespacesAndNewlines),
            issueDate: isoDateOnly(issueDate),
            category: category.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : category.trimmingCharacters(in: .whitespacesAndNewlines),
            netAmount: netAmount,
            taxAmount: taxAmount,
            totalAmount: totalAmount,
            isFactoringCeded: isFactoringCeded,
            factoringEntity: isFactoringCeded ? factoringEntity.trimmingCharacters(in: .whitespacesAndNewlines) : nil,
            factoringRut: isFactoringCeded ? (factoringRut.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : factoringRut.trimmingCharacters(in: .whitespacesAndNewlines)) : nil,
            factoringBankInfo: bankInfo,
            purchaseOrderNumber: purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines),
            notes: notes,
            auditReason: "Edición manual de campos en ficha móvil"
        )
        return await patch(payload, appState: appState, successToast: "Cambios guardados")
    }

    public func redirectFactoringAndApprove(appState: AppState) async -> DocumentDTO? {
        let entity = factoringEntity.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !entity.isEmpty else { return nil }
        let bank = factoringBank.trimmingCharacters(in: .whitespacesAndNewlines)
        let account = factoringAccount.trimmingCharacters(in: .whitespacesAndNewlines)
        let rut = factoringRut.trimmingCharacters(in: .whitespacesAndNewlines)

        let payload = DocumentPatchPayload(
            status: "APPROVED",
            isFactoringCeded: true,
            factoringEntity: entity,
            factoringRut: rut.isEmpty ? nil : rut,
            factoringBankInfo: (!bank.isEmpty || !account.isEmpty)
                ? BankAccountJSON(
                    bank: bank.isEmpty ? "Banco Cesionario" : bank,
                    accountType: "Cuenta Corriente",
                    accountNumber: account.isEmpty ? "VER-CESION" : account
                )
                : nil,
            notes: notes.isEmpty ? "Pago redirigido a \(entity) conforme Ley 19.983." : notes,
            auditReason: "Pago redirigido al cesionario \(entity) (Ley 19.983) y aprobado para nómina"
        )
        return await patch(payload, appState: appState, successToast: "Redirigida a \(entity) y aprobada")
    }

    public func validateOcAndApprove(appState: AppState) async -> DocumentDTO? {
        let oc = purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !oc.isEmpty else { return nil }
        let payload = DocumentPatchPayload(
            status: "APPROVED",
            purchaseOrderNumber: oc,
            notes: notes,
            auditReason: "Three-Way Matching validado con \(oc)"
        )
        return await patch(payload, appState: appState, successToast: "OC \(oc) validada y aprobada")
    }

    public func approve(appState: AppState) async -> DocumentDTO? {
        let payload = DocumentPatchPayload(
            status: "APPROVED",
            duplicateStatus: "NONE",
            purchaseOrderNumber: purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : purchaseOrderNumber.trimmingCharacters(in: .whitespacesAndNewlines),
            notes: notes,
            auditReason: "Aprobado desde ficha Kairo iOS"
        )
        return await patch(payload, appState: appState, successToast: "Documento aprobado")
    }

    public func reject(appState: AppState) async -> DocumentDTO? {
        let payload = DocumentPatchPayload(
            status: "REJECTED",
            notes: notes,
            auditReason: document.duplicateStatus != "NONE" ? "Duplicado descartado desde ficha" : "Rechazado desde ficha Kairo iOS"
        )
        return await patch(payload, appState: appState, successToast: "Documento rechazado")
    }

    public func block(appState: AppState) async -> DocumentDTO? {
        let payload = DocumentPatchPayload(
            status: "BLOCKED",
            notes: notes,
            auditReason: "Bloqueado preventivamente desde ficha Kairo iOS"
        )
        return await patch(payload, appState: appState, successToast: "Documento bloqueado")
    }

    private func patch(
        _ payload: DocumentPatchPayload,
        appState: AppState,
        successToast: String
    ) async -> DocumentDTO? {
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }

        do {
            let res: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/documents/\(document.id)",
                method: .patch,
                body: payload
            )
            syncFromDocument(res.document)
            appState.showToast(successToast)
            appState.triggerRefresh()
            await appState.refreshShellMetadata()
            return res.document
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    private func isoDateOnly(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
}
