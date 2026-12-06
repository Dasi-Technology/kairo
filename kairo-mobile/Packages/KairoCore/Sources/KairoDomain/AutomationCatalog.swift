import Foundation

public enum ShortcutColor: String, Codable, CaseIterable, Sendable {
    case blue, emerald, amber, rose, slate, cyan
}

public enum ShortcutIcon: String, Codable, CaseIterable, Sendable {
    case zap = "zap"
    case send = "send"
    case shield = "shield"
    case receipt = "receipt"
    case fileCheck = "file-check"
    case landmark = "landmark"
    case bell = "bell"
    case creditCard = "credit-card"
    case scale = "scale"
    case sparkles = "sparkles"

    public var sfSymbol: String {
        switch self {
        case .zap: "bolt.fill"
        case .send: "paperplane.fill"
        case .shield: "shield.checkered"
        case .receipt: "receipt"
        case .fileCheck: "doc.badge.checkmark"
        case .landmark: "building.columns.fill"
        case .bell: "bell.badge.fill"
        case .creditCard: "creditcard.fill"
        case .scale: "scale.3d"
        case .sparkles: "sparkles"
        }
    }
}

public enum AutomationTriggerType: String, Codable, CaseIterable, Sendable {
    case arInvoiceDue = "AR_INVOICE_DUE"
    case apInvoiceReceived = "AP_INVOICE_RECEIVED"
    case fundClosingSoon = "FUND_CLOSING_SOON"
    case prePayrollCheck = "PRE_PAYROLL_CHECK"
    case bankUnmatched = "BANK_UNMATCHED"

    public var label: String {
        switch self {
        case .arInvoiceDue: "Factura por cobrar (AR) por vencer o vencida"
        case .apInvoiceReceived: "Factura de compra (AP) en bandeja"
        case .fundClosingSoon: "Fondo por rendir próximo a cerrar"
        case .prePayrollCheck: "Revisión previa a nómina bancaria"
        case .bankUnmatched: "Movimientos bancarios sin conciliar"
        }
    }

    public var shortLabel: String {
        switch self {
        case .arInvoiceDue: "Factura AR vencida"
        case .apInvoiceReceived: "Factura AP recibida"
        case .fundClosingSoon: "Cierre de fondo"
        case .prePayrollCheck: "Pre-nómina Croma"
        case .bankUnmatched: "Cartola sin conciliar"
        }
    }
}

public enum AutomationConditionType: String, Codable, CaseIterable, Sendable {
    case excludeNetting = "EXCLUDE_NETTING"
    case excludePromised = "EXCLUDE_PROMISED"
    case minAmount = "MIN_AMOUNT"
    case maxAmount = "MAX_AMOUNT"
    case cromaRiskIs = "CROMA_RISK_IS"
    case hasNoPO = "HAS_NO_PO"
    case cooldownHours = "COOLDOWN_HOURS"

    public var shortLabel: String {
        switch self {
        case .excludeNetting: "Anti-papelón Netting"
        case .excludePromised: "Respetar promesa"
        case .minAmount: "Monto mínimo"
        case .maxAmount: "Monto máximo"
        case .cromaRiskIs: "Nivel riesgo Croma"
        case .hasNoPO: "Sin Orden de Compra"
        case .cooldownHours: "Ventana anti-spam"
        }
    }
}

public enum AutomationActionType: String, Codable, CaseIterable, Sendable {
    case generatePaykuLink = "GENERATE_PAYKU_LINK"
    case sendCollectionReminder = "SEND_COLLECTION_REMINDER"
    case sendFundPortalReminder = "SEND_FUND_PORTAL_REMINDER"
    case flagOrBlockDocument = "FLAG_OR_BLOCK_DOCUMENT"
    case runCromaVerification = "RUN_CROMA_VERIFICATION"
    case createAuditAlert = "CREATE_AUDIT_ALERT"

    public var shortLabel: String {
        switch self {
        case .generatePaykuLink: "Crear link Payku"
        case .sendCollectionReminder: "Recordar cobro"
        case .sendFundPortalReminder: "Recordar cierre de fondo"
        case .flagOrBlockDocument: "Marcar o frenar doc."
        case .runCromaVerification: "Verificar Croma"
        case .createAuditAlert: "Alerta de auditoría"
        }
    }
}

public enum AutomationCatalog {
    public static let chileanBanks: [String] = [
        "Banco de Chile",
        "BancoEstado",
        "Banco Santander",
        "BCI",
        "Banco Itaú",
        "Scotiabank",
        "Banco BICE",
        "Banco Security",
        "Banco Falabella",
        "Banco Consorcio",
    ]

    public static let accountTypes: [String] = [
        "Cuenta Corriente",
        "Cuenta Vista / RUT",
        "Cuenta Emprendedor",
        "Cuenta de Ahorro",
    ]

    public static let expenseCategories: [String] = [
        "Combustible y Peajes",
        "Comisiones Bancarias",
        "Servicios Básicos (Luz / Agua / Internet)",
        "Arriendos / Dividendos",
        "Viáticos y Alimentación",
        "Gastos Generales",
    ]

    public static let fieldPortalCategories: [String] = [
        "Materiales de Obra",
        "Alimentación",
        "Combustible y Peajes",
        "Transporte / Viáticos",
        "Otros Gastos",
    ]

    public static let incomeCategories: [String] = [
        "Anticipo de Cliente",
        "Devolución / Reembolso",
        "Intereses Ganados",
        "Aporte / Préstamo",
        "Otros Ingresos",
    ]

    public static let adjustmentReasons: [String] = [
        "Pago parcial (saldo pendiente en factura)",
        "Comisión bancaria",
        "Diferencia de cambio",
        "Ajuste por redondeo / centavos",
        "Descuento pronto pago",
        "Retención / Impuesto",
        "Nota de crédito pendiente",
        "Otro ajuste contable",
    ]
}
