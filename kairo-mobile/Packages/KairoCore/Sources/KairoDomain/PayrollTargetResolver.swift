import Foundation

public struct BankAccountJSON: Codable, Equatable, Sendable {
    public var bank: String?
    public var accountType: String?
    public var accountNumber: String?

    public init(bank: String? = nil, accountType: String? = nil, accountNumber: String? = nil) {
        self.bank = bank
        self.accountType = accountType
        self.accountNumber = accountNumber
    }

    public static func parse(_ raw: String?) -> BankAccountJSON? {
        guard let raw, let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(BankAccountJSON.self, from: data)
    }
}

public struct PayrollDocInput: Equatable, Sendable {
    public let folio: String?
    public let totalAmount: Int
    public let isFactoringCeded: Bool
    public let factoringEntity: String?
    public let factoringRut: String?
    public let factoringBankInfo: String?
    public let counterpartyRut: String
    public let counterpartyName: String
    public let counterpartyBankInfo: String?

    public init(
        folio: String?,
        totalAmount: Int,
        isFactoringCeded: Bool,
        factoringEntity: String?,
        factoringRut: String? = nil,
        factoringBankInfo: String? = nil,
        counterpartyRut: String,
        counterpartyName: String,
        counterpartyBankInfo: String?
    ) {
        self.folio = folio
        self.totalAmount = totalAmount
        self.isFactoringCeded = isFactoringCeded
        self.factoringEntity = factoringEntity
        self.factoringRut = factoringRut
        self.factoringBankInfo = factoringBankInfo
        self.counterpartyRut = counterpartyRut
        self.counterpartyName = counterpartyName
        self.counterpartyBankInfo = counterpartyBankInfo
    }
}

public struct ResolvedPayrollTarget: Equatable, Sendable {
    public let isFactoringRedirected: Bool
    public let beneficiaryRut: String
    public let beneficiaryName: String
    public let bank: String
    public let accountType: String
    public let accountNumber: String
    public let observation: String
}

public enum PayrollTargetResolver {
    /// Resolves final transfer beneficiary respecting Ley 19.983 factoring cession overrides.
    public static func resolve(_ doc: PayrollDocInput) -> ResolvedPayrollTarget {
        let isFactoring = doc.isFactoringCeded && !(doc.factoringEntity ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let rawBank = (isFactoring && doc.factoringBankInfo != nil) ? doc.factoringBankInfo : doc.counterpartyBankInfo

        var bank = "Sin banco registrado"
        var accountType = "Cuenta Corriente"
        var accountNumber = "SIN-CUENTA"

        if let parsed = BankAccountJSON.parse(rawBank) {
            if let b = parsed.bank, !b.isEmpty { bank = b }
            if let t = parsed.accountType, !t.isEmpty { accountType = t }
            if let n = parsed.accountNumber, !n.isEmpty { accountNumber = n }
        }

        let beneficiaryRut: String
        if isFactoring, let fRut = doc.factoringRut, !fRut.isEmpty {
            beneficiaryRut = fRut
        } else {
            beneficiaryRut = doc.counterpartyRut
        }

        let beneficiaryName: String
        let observation: String
        if isFactoring, let entity = doc.factoringEntity {
            beneficiaryName = "\(entity) (Cesión Fact. #\(doc.folio ?? "S/N"))"
            observation = "FACTURA CEDIDA LEY 19.983 - Pagar a \(entity)"
        } else {
            beneficiaryName = doc.counterpartyName
            observation = "Pago directo proveedor"
        }

        return ResolvedPayrollTarget(
            isFactoringRedirected: isFactoring,
            beneficiaryRut: beneficiaryRut,
            beneficiaryName: beneficiaryName,
            bank: bank,
            accountType: accountType,
            accountNumber: accountNumber,
            observation: observation
        )
    }
}
