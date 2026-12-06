import Foundation

public enum PolicyDecision: String, Codable, Equatable, Sendable {
    case pass = "PASS"
    case warn = "WARN"
    case block = "BLOCK"
}

public enum PolicyAlertCode: String, Codable, Equatable, Sendable {
    case invalidRut = "INVALID_RUT"
    case mathMismatch = "MATH_MISMATCH"
    case negativeAmount = "NEGATIVE_AMOUNT"
    case antiquity = "ANTIQUITY"
    case categoryLimit = "CATEGORY_LIMIT"
    case fundRestriction = "FUND_RESTRICTION"
    case poRequired = "PO_REQUIRED"
}

public struct PolicyAlert: Codable, Equatable, Sendable, Identifiable {
    public var id: String { "\(code.rawValue)-\(decision.rawValue)" }
    public let code: PolicyAlertCode
    public let decision: PolicyDecision
    public let message: String

    public init(code: PolicyAlertCode, decision: PolicyDecision, message: String) {
        self.code = code
        self.decision = decision
        self.message = message
    }
}

public struct CategoryLimit: Equatable, Sendable {
    public let approvedUpTo: Int
    public let warnUpTo: Int

    public init(approvedUpTo: Int, warnUpTo: Int) {
        self.approvedUpTo = approvedUpTo
        self.warnUpTo = warnUpTo
    }
}

public struct FundCategoryRestriction: Equatable, Sendable {
    public let fundCode: String
    public let prohibitedCategory: String
    public let reason: String?

    public init(fundCode: String, prohibitedCategory: String, reason: String? = nil) {
        self.fundCode = fundCode
        self.prohibitedCategory = prohibitedCategory
        self.reason = reason
    }
}

public struct ExpensePolicy: Equatable, Sendable {
    public let antiquityWarnDays: Int
    public let antiquityBlockDays: Int
    public let categoryLimits: [String: CategoryLimit]
    public let fundRestrictions: [FundCategoryRestriction]
    public let apPoThresholdClp: Int

    public init(
        antiquityWarnDays: Int = 30,
        antiquityBlockDays: Int = 60,
        categoryLimits: [String: CategoryLimit] = ExpensePolicy.defaultCategoryLimits,
        fundRestrictions: [FundCategoryRestriction] = ExpensePolicy.defaultFundRestrictions,
        apPoThresholdClp: Int = 2_500_000
    ) {
        self.antiquityWarnDays = antiquityWarnDays
        self.antiquityBlockDays = antiquityBlockDays
        self.categoryLimits = categoryLimits
        self.fundRestrictions = fundRestrictions
        self.apPoThresholdClp = apPoThresholdClp
    }

    public static let defaultCategoryLimits: [String: CategoryLimit] = [
        "alimentacion": CategoryLimit(approvedUpTo: 35_000, warnUpTo: 70_000),
        "combustible y peajes": CategoryLimit(approvedUpTo: 80_000, warnUpTo: 150_000),
        "transporte / viaticos": CategoryLimit(approvedUpTo: 120_000, warnUpTo: 250_000),
        "materiales de obra": CategoryLimit(approvedUpTo: 300_000, warnUpTo: 600_000),
        "rendicion terreno": CategoryLimit(approvedUpTo: 150_000, warnUpTo: 350_000),
        "otros gastos": CategoryLimit(approvedUpTo: 50_000, warnUpTo: 120_000),
    ]

    public static let defaultFundRestrictions: [FundCategoryRestriction] = [
        FundCategoryRestriction(
            fundCode: "#MantencionSur",
            prohibitedCategory: "Materiales de Obra",
            reason: "Caja Chica Mantención Sur no puede rendir Materiales de Obra (usar #ObraNorte)."
        ),
    ]

    public static let `default` = ExpensePolicy()
}

public struct PolicyEvaluationInput: Equatable, Sendable {
    public let direction: String
    public let docType: String?
    public let totalAmount: Int
    public let category: String?
    public let folio: String?
    public let issueDate: Date?
    public let fundCode: String?
    public let mathValid: Bool
    public let rutValid: Bool
    public let purchaseOrderNumber: String?
    public let ocThresholdClp: Int?
    public let foodPolicyLimitClp: Int?

    public init(
        direction: String,
        docType: String? = nil,
        totalAmount: Int,
        category: String? = nil,
        folio: String? = nil,
        issueDate: Date? = nil,
        fundCode: String? = nil,
        mathValid: Bool,
        rutValid: Bool,
        purchaseOrderNumber: String? = nil,
        ocThresholdClp: Int? = nil,
        foodPolicyLimitClp: Int? = nil
    ) {
        self.direction = direction
        self.docType = docType
        self.totalAmount = totalAmount
        self.category = category
        self.folio = folio
        self.issueDate = issueDate
        self.fundCode = fundCode
        self.mathValid = mathValid
        self.rutValid = rutValid
        self.purchaseOrderNumber = purchaseOrderNumber
        self.ocThresholdClp = ocThresholdClp
        self.foodPolicyLimitClp = foodPolicyLimitClp
    }
}

public struct PolicyRuleContext: Sendable {
    public let input: PolicyEvaluationInput
    public let normalizedCategory: String
    public let daysSinceIssue: Int?
}

public protocol PolicyRule: Sendable {
    var name: String { get }
    func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert?
}

public struct PolicyEvaluationResult: Equatable, Sendable {
    public let decision: PolicyDecision
    public let summary: String
    public let alerts: [PolicyAlert]
    public let daysSinceIssue: Int?
}

// MARK: - 7 Deterministic Strategy Rules (Exact Parity with `src/lib/policy-engine.ts`)

public struct RutValidationRule: PolicyRule {
    public let name = "RutValidationRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        guard !context.input.rutValid else { return nil }
        return PolicyAlert(
            code: .invalidRut,
            decision: .block,
            message: "RUT emisor inválido según Módulo 11. Requiere corrección manual antes de aprobar."
        )
    }
}

public struct NegativeAmountRule: PolicyRule {
    public let name = "NegativeAmountRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        let isCreditNote = (context.input.docType ?? "").uppercased() == "NC"
        guard !isCreditNote && context.input.totalAmount <= 0 else { return nil }
        return PolicyAlert(
            code: .negativeAmount,
            decision: .block,
            message: "Monto inválido (\(CLPFormatter.formatCLP(context.input.totalAmount))). Solo las Notas de Crédito pueden tener monto negativo o cero."
        )
    }
}

public struct MathValidationRule: PolicyRule {
    public let name = "MathValidationRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        guard !context.input.mathValid else { return nil }
        return PolicyAlert(
            code: .mathMismatch,
            decision: .warn,
            message: "Diferencia matemática entre Neto + IVA y Total. Revisar y editar monto."
        )
    }
}

public struct AntiquityRule: PolicyRule {
    public let name = "AntiquityRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        guard let days = context.daysSinceIssue else { return nil }

        if days < -1 {
            return PolicyAlert(
                code: .antiquity,
                decision: .warn,
                message: "Fecha de emisión está en el futuro (\(abs(days)) días adelante). Requiere revisión."
            )
        }

        if context.input.direction == "EXPENSE" {
            if days > policy.antiquityBlockDays {
                return PolicyAlert(
                    code: .antiquity,
                    decision: .block,
                    message: "Rendición con \(days) días de antigüedad excede el máximo permitido (\(policy.antiquityBlockDays) días)."
                )
            }
            if days > policy.antiquityWarnDays {
                return PolicyAlert(
                    code: .antiquity,
                    decision: .warn,
                    message: "Rendición con \(days) días de antigüedad supera el umbral de aprobación directa (\(policy.antiquityWarnDays) días). Requiere revisión."
                )
            }
        }

        return nil
    }
}

public struct CategoryLimitRule: PolicyRule {
    public let name = "CategoryLimitRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        guard context.input.direction == "EXPENSE", !context.normalizedCategory.isEmpty else {
            return nil
        }
        guard let baseLimit = policy.categoryLimits[context.normalizedCategory] else {
            return nil
        }

        let limit: CategoryLimit
        if context.normalizedCategory == "alimentacion",
           let customFood = context.input.foodPolicyLimitClp,
           customFood > 0 {
            limit = CategoryLimit(
                approvedUpTo: customFood,
                warnUpTo: max(customFood * 2, baseLimit.warnUpTo)
            )
        } else {
            limit = baseLimit
        }

        let amount = context.input.totalAmount
        let label = context.input.category ?? context.normalizedCategory

        if amount > limit.warnUpTo {
            return PolicyAlert(
                code: .categoryLimit,
                decision: .block,
                message: "Gasto en \"\(label)\" (\(CLPFormatter.formatCLP(amount))) supera el tope máximo de política (\(CLPFormatter.formatCLP(limit.warnUpTo)))."
            )
        }
        if amount > limit.approvedUpTo {
            return PolicyAlert(
                code: .categoryLimit,
                decision: .warn,
                message: "Gasto en \"\(label)\" (\(CLPFormatter.formatCLP(amount))) excede aprobación automática (\(CLPFormatter.formatCLP(limit.approvedUpTo))). Requiere visto bueno de jefatura."
            )
        }
        return nil
    }
}

public struct FundRestrictionRule: PolicyRule {
    public let name = "FundRestrictionRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        guard context.input.direction == "EXPENSE",
              let rawFund = context.input.fundCode?.trimmingCharacters(in: .whitespacesAndNewlines),
              !rawFund.isEmpty,
              !context.normalizedCategory.isEmpty else {
            return nil
        }

        let normalizedFund = PolicyEngine.normalizeKey(rawFund)
        guard let match = policy.fundRestrictions.first(where: {
            PolicyEngine.normalizeKey($0.fundCode) == normalizedFund &&
            PolicyEngine.normalizeKey($0.prohibitedCategory) == context.normalizedCategory
        }) else {
            return nil
        }

        return PolicyAlert(
            code: .fundRestriction,
            decision: .block,
            message: match.reason ?? "El fondo \(rawFund) no tiene permitido rendir la categoría \"\(context.input.category ?? "")\"."
        )
    }
}

public struct ApPurchaseOrderRule: PolicyRule {
    public let name = "ApPurchaseOrderRule"
    public init() {}

    public func evaluate(context: PolicyRuleContext, policy: ExpensePolicy) -> PolicyAlert? {
        let ocThreshold = context.input.ocThresholdClp ?? policy.apPoThresholdClp
        let trimmedPO = context.input.purchaseOrderNumber?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard context.input.direction == "AP",
              context.input.totalAmount >= ocThreshold,
              trimmedPO.isEmpty else {
            return nil
        }

        return PolicyAlert(
            code: .poRequired,
            decision: .warn,
            message: "Factura sobre \(CLPFormatter.formatCLP(ocThreshold)) requiere validación de Orden de Compra (Three-Way Matching) antes de nómina."
        )
    }
}

// MARK: - Policy Engine

public enum PolicyEngine {
    public static let defaultRules: [any PolicyRule] = [
        RutValidationRule(),
        NegativeAmountRule(),
        MathValidationRule(),
        AntiquityRule(),
        CategoryLimitRule(),
        FundRestrictionRule(),
        ApPurchaseOrderRule(),
    ]

    public static func normalizeKey(_ value: String) -> String {
        value
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_CL"))
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
    }

    public static func computeDaysSinceIssue(issueDate: Date?, referenceDate: Date) -> Int? {
        guard let issueDate else { return nil }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt

        let refDay = cal.startOfDay(for: referenceDate)
        let issueDay = cal.startOfDay(for: issueDate)
        return cal.dateComponents([.day], from: issueDay, to: refDay).day
    }

    /// Evaluates all strategy rules and resolves priority strictly as `BLOCK > WARN > PASS`.
    public static func evaluate(
        _ input: PolicyEvaluationInput,
        policy: ExpensePolicy = .default,
        rules: [any PolicyRule] = defaultRules,
        referenceDate: Date = Date()
    ) -> PolicyEvaluationResult {
        let daysSinceIssue = computeDaysSinceIssue(issueDate: input.issueDate, referenceDate: referenceDate)
        let context = PolicyRuleContext(
            input: input,
            normalizedCategory: input.category.map(normalizeKey) ?? "",
            daysSinceIssue: daysSinceIssue
        )

        let alerts = rules.compactMap { $0.evaluate(context: context, policy: policy) }

        let decision: PolicyDecision
        if alerts.contains(where: { $0.decision == .block }) {
            decision = .block
        } else if alerts.contains(where: { $0.decision == .warn }) {
            decision = .warn
        } else {
            decision = .pass
        }

        let summary: String
        if alerts.isEmpty {
            let trimmedPO = input.purchaseOrderNumber?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            summary = trimmedPO.isEmpty
                ? "Cumple políticas internas, antigüedad, RUT Módulo 11 y cuadratura matemática exacta."
                : "Cumple políticas internas, RUT Módulo 11 válido y Orden de Compra \(trimmedPO) registrada."
        } else {
            summary = alerts.map(\.message).joined(separator: " · ")
        }

        return PolicyEvaluationResult(
            decision: decision,
            summary: summary,
            alerts: alerts,
            daysSinceIssue: daysSinceIssue
        )
    }
}
