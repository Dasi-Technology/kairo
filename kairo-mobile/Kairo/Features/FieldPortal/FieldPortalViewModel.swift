import Foundation
import KairoDomain
import KairoNetworking
import Observation
import UIKit

private struct PortalUnlockRequest: Encodable, Sendable {
    let action: String
    let fundCode: String
    let pin: String
}

private struct PortalSubmitExpenseRequest: Encodable, Sendable {
    let token: String?
    let fundCode: String?
    let pin: String?
    let workerRut: String
    let docType: String
    let rut: String
    let supplierName: String
    let folio: String?
    let issueDate: String
    let netAmount: Int
    let taxAmount: Int
    let totalAmount: Int
    let category: String
    let fundId: String
    let attachmentRef: String?
    let mimeType: String?
    let imageHash: String?
    let extractedFields: ExtractedInvoiceFieldsDTO?
}

public struct PortalSubmissionOutcome: Equatable, Sendable {
    public let documentId: String
    public let status: String
    public let folio: String?
    public let totalAmount: Int
    public let duplicateStatus: String
    public let summary: String
}

@MainActor
@Observable
public final class FieldPortalViewModel {
    public static let categories: [String] = [
        "Alimentación",
        "Combustible y Peajes",
        "Transporte / Viáticos",
        "Materiales de Obra",
        "Rendición Terreno",
        "Otros Gastos",
    ]

    // Access state
    public var isCheckingAccess: Bool = false
    public var isLocked: Bool = true
    public var accessMode: String?
    public var organizationName: String = "Kairo"
    public var funds: [PortalFundOptionDTO] = []
    public var selectedFundId: String = ""

    // Unlock credentials
    public var portalToken: String?
    public var fundCodeInput: String = "#ObraNorte"
    public var pinInput: String = ""
    public var unlockError: String?

    // Worker & receipt form
    public var workerRut: String {
        didSet {
            UserDefaults.standard.set(workerRut, forKey: "kairo.worker-rut")
        }
    }
    public var docType: String = "BOLETA"
    public var commerceRut: String = ""
    public var supplierName: String = ""
    public var folio: String = ""
    public var issueDate: Date = Date()
    public var totalAmountText: String = ""
    public var category: String = "Alimentación"

    // OCR attachment
    public var isExtracting: Bool = false
    public var attachmentRef: String?
    public var attachmentMimeType: String?
    public var attachmentImageHash: String?
    public var extractedFields: ExtractedInvoiceFieldsDTO?
    public var previewImage: UIImage?
    public var hasSiiStamp: Bool = false
    public var ocrNote: String?

    // Submission
    public var isSubmitting: Bool = false
    public var submitError: String?
    public var lastOutcome: PortalSubmissionOutcome?

    public init(initialToken: String? = nil) {
        self.portalToken = initialToken
        self.workerRut = UserDefaults.standard.string(forKey: "kairo.worker-rut") ?? ""
    }

    // MARK: - Computed Properties

    public var selectedFund: PortalFundOptionDTO? {
        funds.first { $0.id == selectedFundId } ?? funds.first
    }

    public var totalAmount: Int {
        Int(totalAmountText.filter(\.isNumber)) ?? 0
    }

    public var workerRutValidation: RutValidationResult {
        ChileanRut.validateMod11(workerRut)
    }

    public var commerceRutValidation: RutValidationResult {
        ChileanRut.validateMod11(commerceRut)
    }

    public var livePolicyPreview: PolicyEvaluationResult? {
        guard totalAmount > 0 || !commerceRut.isEmpty else { return nil }
        return PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "EXPENSE",
                docType: docType,
                totalAmount: max(totalAmount, 1),
                category: category,
                folio: folio.isEmpty ? nil : folio,
                issueDate: issueDate,
                fundCode: selectedFund?.code,
                mathValid: true,
                rutValid: commerceRut.isEmpty ? true : commerceRutValidation.valid
            )
        )
    }

    public var canSubmit: Bool {
        !isLocked
            && !isSubmitting
            && !isExtracting
            && selectedFund != nil
            && workerRutValidation.valid
            && commerceRutValidation.valid
            && totalAmount > 0
            && !supplierName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    // MARK: - Access Lifecycle

    public func bootstrap(apiClient: APIClient, tokenOverride: String? = nil) async {
        if let tokenOverride, !tokenOverride.isEmpty {
            portalToken = tokenOverride
        }

        isCheckingAccess = true
        unlockError = nil
        defer { isCheckingAccess = false }

        do {
            var query: [URLQueryItem] = []
            if let token = portalToken, !token.isEmpty {
                query.append(URLQueryItem(name: "token", value: token))
            }
            let res: FieldPortalResponse = try await apiClient.request(
                "/api/portal/rendiciones",
                method: .get,
                queryItems: query
            )
            applyPortalAccess(res)
        } catch {
            // 401 expected when unauthenticated without token: show PIN unlock card cleanly.
            isLocked = true
            funds = []
            if portalToken != nil {
                unlockError = error.localizedDescription
            }
        }
    }

    public func unlockWithPin(apiClient: APIClient) async {
        let trimmedCode = fundCodeInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedPin = pinInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedCode.isEmpty, !trimmedPin.isEmpty else {
            unlockError = "Ingresa el código de fondo y el PIN."
            return
        }

        isCheckingAccess = true
        unlockError = nil
        defer { isCheckingAccess = false }

        do {
            let normalized = trimmedCode.hasPrefix("#") ? trimmedCode : "#\(trimmedCode)"
            fundCodeInput = normalized
            let res: FieldPortalResponse = try await apiClient.request(
                "/api/portal/rendiciones",
                method: .post,
                body: PortalUnlockRequest(action: "UNLOCK", fundCode: normalized, pin: trimmedPin),
                requiresAuth: false
            )
            portalToken = nil
            applyPortalAccess(res)
        } catch {
            isLocked = true
            unlockError = error.localizedDescription
        }
    }

    public func lockPortal() {
        isLocked = true
        accessMode = nil
        funds = []
        selectedFundId = ""
        portalToken = nil
        pinInput = ""
        lastOutcome = nil
        unlockError = nil
    }

    private func applyPortalAccess(_ res: FieldPortalResponse) {
        isLocked = res.locked
        accessMode = res.accessMode
        if let org = res.organizationName, !org.isEmpty {
            organizationName = org
        }
        funds = res.funds ?? []
        if let first = funds.first, !funds.contains(where: { $0.id == selectedFundId }) {
            selectedFundId = first.id
        }
        if workerRut.isEmpty, let serverWorkerRut = res.workerRut, !serverWorkerRut.isEmpty {
            workerRut = ChileanRut.format(serverWorkerRut)
        }
        if let err = res.error, res.locked {
            unlockError = err
        }
    }

    // MARK: - Upload & Gemini OCR

    public func uploadAndExtract(
        apiClient: APIClient,
        data: Data,
        filename: String,
        mimeType: String
    ) async {
        isExtracting = true
        submitError = nil
        ocrNote = "Leyendo boleta con Gemini OCR…"
        defer { isExtracting = false }

        if mimeType.hasPrefix("image/"), let img = UIImage(data: data) {
            previewImage = img
        } else {
            previewImage = nil
        }

        do {
            var form = MultipartFormData()
            form.append(name: "extract", value: "true")
            if let token = portalToken, !token.isEmpty {
                form.append(name: "token", value: token)
            } else if accessMode == "PIN" {
                form.append(name: "fundCode", value: fundCodeInput)
                form.append(name: "pin", value: pinInput)
            }
            form.appendFile(name: "file", filename: filename, mimeType: mimeType, data: data)

            let res: UploadReceiptResponse = try await apiClient.uploadMultipart(
                "/api/uploads",
                queryItems: [URLQueryItem(name: "extract", value: "true")],
                formData: form
            )

            attachmentRef = res.attachmentRef
            attachmentMimeType = res.mimeType
            attachmentImageHash = res.imageHash
            extractedFields = res.extracted

            if let extracted = res.extracted {
                applyExtracted(extracted)
                ocrNote = "Datos extraídos automáticamente. Revisa y envía tu rendición."
            } else if let err = res.extractionError {
                ocrNote = err
            } else {
                ocrNote = "Comprobante adjunto correctamente."
            }
        } catch {
            submitError = error.localizedDescription
            ocrNote = nil
        }
    }

    private func applyExtracted(_ fields: ExtractedInvoiceFieldsDTO) {
        if let t = fields.tipo_documento?.uppercased(), ["BOLETA", "FACTURA", "BHE"].contains(t) {
            docType = t
        }
        if let r = fields.rut_emisor, !r.isEmpty { commerceRut = ChileanRut.format(r) }
        if let n = fields.razon_social, !n.isEmpty { supplierName = n }
        if let f = fields.folio, !f.isEmpty { folio = f }
        if let rawDate = fields.fecha, rawDate.count >= 10 {
            let formatter = DateFormatter()
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd"
            if let parsed = formatter.date(from: String(rawDate.prefix(10))) {
                issueDate = parsed
            }
        }
        if let total = fields.monto_total, total > 0 { totalAmountText = String(total) }
        if let cat = fields.categoria_sugerida, Self.categories.contains(cat) { category = cat }
        hasSiiStamp = fields.tiene_timbre_sii == true
    }

    // MARK: - Submit Expense

    public func submitExpense(appState: AppState) async {
        guard let fund = selectedFund else { return }
        isSubmitting = true
        submitError = nil
        lastOutcome = nil
        defer { isSubmitting = false }

        let math = DocumentMath.splitTotalWithIva(totalAmount)
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"

        let trimmedFolio = folio.trimmingCharacters(in: .whitespacesAndNewlines)

        let body = PortalSubmitExpenseRequest(
            token: portalToken,
            fundCode: accessMode == "PIN" ? fundCodeInput : nil,
            pin: accessMode == "PIN" ? pinInput : nil,
            workerRut: workerRutValidation.formatted,
            docType: docType,
            rut: commerceRutValidation.formatted,
            supplierName: supplierName.trimmingCharacters(in: .whitespacesAndNewlines),
            folio: trimmedFolio.isEmpty ? nil : trimmedFolio,
            issueDate: formatter.string(from: issueDate),
            netAmount: math.netAmount,
            taxAmount: math.taxAmount,
            totalAmount: math.totalAmount,
            category: category,
            fundId: fund.id,
            attachmentRef: attachmentRef,
            mimeType: attachmentMimeType,
            imageHash: attachmentImageHash,
            extractedFields: extractedFields
        )

        do {
            let res: SingleDocumentResponse = try await appState.apiClient.request(
                "/api/portal/rendiciones",
                method: .post,
                body: body
            )
            let doc = res.document
            let summaryText: String
            switch doc.status {
            case "APPROVED":
                summaryText = "Rendición aprobada automáticamente y descontada del fondo \(fund.code)."
            case "BLOCKED":
                summaryText = doc.duplicateStatus != "NONE"
                    ? "Bloqueada por comprobante duplicado (\(doc.duplicateStatus))."
                    : "Bloqueada por política interna de gastos."
            default:
                summaryText = "Enviada a revisión de tesorería para visto bueno."
            }

            lastOutcome = PortalSubmissionOutcome(
                documentId: doc.id,
                status: doc.status,
                folio: doc.folio,
                totalAmount: doc.totalAmount,
                duplicateStatus: doc.duplicateStatus,
                summary: summaryText
            )

            // Reset receipt fields while keeping worker RUT & unlocked fund.
            commerceRut = ""
            supplierName = ""
            folio = ""
            totalAmountText = ""
            issueDate = Date()
            attachmentRef = nil
            attachmentMimeType = nil
            attachmentImageHash = nil
            extractedFields = nil
            previewImage = nil
            hasSiiStamp = false
            ocrNote = nil

            appState.showToast("Rendición enviada (\(doc.status))")
            appState.triggerRefresh()

            // Refresh remaining fund balance
            if accessMode == "PIN" {
                await unlockWithPin(apiClient: appState.apiClient)
            } else {
                await bootstrap(apiClient: appState.apiClient)
            }
        } catch {
            submitError = error.localizedDescription
        }
    }
}
