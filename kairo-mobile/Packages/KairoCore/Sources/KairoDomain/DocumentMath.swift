import Foundation

public struct MathValidationResult: Equatable, Sendable {
    public let valid: Bool
    public let expectedTotal: Int
    public let diff: Int
    public let ivaWarning: String?

    public init(valid: Bool, expectedTotal: Int, diff: Int, ivaWarning: String? = nil) {
        self.valid = valid
        self.expectedTotal = expectedTotal
        self.diff = diff
        self.ivaWarning = ivaWarning
    }
}

public struct IvaBreakdown: Equatable, Sendable {
    public let netAmount: Int
    public let taxAmount: Int
    public let totalAmount: Int

    public init(netAmount: Int, taxAmount: Int, totalAmount: Int) {
        self.netAmount = netAmount
        self.taxAmount = taxAmount
        self.totalAmount = totalAmount
    }
}

public enum DocumentMath {
    /// Deterministic integer CLP math validation (`net + tax == total` and 19% IVA check ±5 CLP).
    public static func validate(
        netAmount: Int,
        taxAmount: Int,
        totalAmount: Int
    ) -> MathValidationResult {
        let expectedTotal = netAmount + taxAmount
        let diff = totalAmount - expectedTotal
        let expectedIva = Int((Double(netAmount) * 0.19).rounded())
        let ivaWarning: String? =
            taxAmount > 0 && abs(taxAmount - expectedIva) > 5
            ? "IVA (\(taxAmount)) difiere del 19% esperado (\(expectedIva))."
            : nil

        return MathValidationResult(
            valid: diff == 0,
            expectedTotal: expectedTotal,
            diff: diff,
            ivaWarning: ivaWarning
        )
    }

    /// Splits a gross CLP total into integer Net + 19% IVA (`net + tax == total` guaranteed).
    public static func splitTotalWithIva(_ totalAmount: Int) -> IvaBreakdown {
        let net = Int((Double(totalAmount) / 1.19).rounded())
        let tax = totalAmount - net
        return IvaBreakdown(netAmount: net, taxAmount: tax, totalAmount: totalAmount)
    }
}
