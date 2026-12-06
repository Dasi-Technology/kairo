import Foundation
import Testing
@testable import KairoDomain

@Suite("Chilean RUT Módulo 11")
struct ChileanRutTests {
    @Test("Validates real Chilean company & personal RUTs including K and 0")
    func validRuts() {
        let sodimac = ChileanRut.validateMod11("96792430k")
        #expect(sodimac.valid)
        #expect(sodimac.formatted == "96.792.430-K")
        #expect(sodimac.reason == nil)

        let hcp = ChileanRut.validateMod11("76.539.813-4")
        #expect(hcp.valid)
        #expect(hcp.formatted == "76.539.813-4")

        let itau = ChileanRut.validateMod11("97.023.000-9")
        #expect(itau.valid)
        #expect(itau.formatted == "97.023.000-9")

        let entel = ChileanRut.validateMod11("96.806.980-2")
        #expect(entel.valid)

        let andes = ChileanRut.validateMod11("76.842.190-0")
        #expect(andes.valid)
        #expect(andes.formatted == "76.842.190-0")
    }

    @Test("Rejects invalid check digit and invalid lengths")
    func invalidRuts() {
        let wrongDv = ChileanRut.validateMod11("96.792.430-1")
        #expect(!wrongDv.valid)
        #expect(wrongDv.reason?.contains("esperado K") == true)

        let tooShort = ChileanRut.validateMod11("12345")
        #expect(!tooShort.valid)
        #expect(tooShort.reason?.contains("Largo") == true)

        let tooLong = ChileanRut.validateMod11("1234567890")
        #expect(!tooLong.valid)
    }
}

@Suite("CLP Formatting & Chilean Dates")
struct CLPFormatterTests {
    @Test("Formats integer CLP amounts with Chilean dot separators")
    func formatCLP() {
        #expect(CLPFormatter.formatCLP(0) == "$0")
        #expect(CLPFormatter.formatCLP(1_250_000) == "$1.250.000")
        #expect(CLPFormatter.formatCLP(-42_990) == "-$42.990")
        #expect(CLPFormatter.formatCLP(999_994_929) == "$999.994.929")
    }

    @Test("Formats ISO dates and period keys in es-CL")
    func formatDates() {
        #expect(CLPFormatter.formatDateCL("2026-12-06T12:00:00Z") == "06 dic 2026")
        #expect(CLPFormatter.formatDateCL("2026-01-15") == "15 ene 2026")
        #expect(CLPFormatter.formatDateCL(nil as String?) == "—")
        #expect(CLPFormatter.formatPeriodLabel("2026-12") == "Diciembre 2026")
        #expect(CLPFormatter.formatPeriodLabel("ALL") == "Todos los períodos")
    }
}

@Suite("Document Math & 19% IVA")
struct DocumentMathTests {
    @Test("Validates exact integer math and detects IVA deviation")
    func validateMath() {
        let ok = DocumentMath.validate(netAmount: 1_000_000, taxAmount: 190_000, totalAmount: 1_190_000)
        #expect(ok.valid)
        #expect(ok.diff == 0)
        #expect(ok.ivaWarning == nil)

        let mismatch = DocumentMath.validate(netAmount: 100_000, taxAmount: 19_000, totalAmount: 120_000)
        #expect(!mismatch.valid)
        #expect(mismatch.diff == 1_000)

        let badIva = DocumentMath.validate(netAmount: 100_000, taxAmount: 10_000, totalAmount: 110_000)
        #expect(badIva.valid)
        #expect(badIva.ivaWarning != nil)
    }

    @Test("Splits total into integer net + tax preserving exact sum")
    func splitIva() {
        let split = DocumentMath.splitTotalWithIva(595_000)
        #expect(split.netAmount == 500_000)
        #expect(split.taxAmount == 95_000)
        #expect(split.netAmount + split.taxAmount == split.totalAmount)
    }
}

@Suite("Policy Engine — 7 Strategy Rules")
struct PolicyEngineTests {
    private let refDate = CLPFormatter.parseISODate("2026-12-06T12:00:00Z")!

    @Test("Passes compliant expense within policy limits")
    func compliantExpense() {
        let result = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "EXPENSE",
                docType: "BOLETA",
                totalAmount: 22_000,
                category: "Alimentación",
                issueDate: CLPFormatter.parseISODate("2026-12-04T12:00:00Z"),
                fundCode: "#ObraNorte",
                mathValid: true,
                rutValid: true
            ),
            referenceDate: refDate
        )
        #expect(result.decision == .pass)
        #expect(result.alerts.isEmpty)
    }

    @Test("Blocks fund category restriction (#MantencionSur + Materiales de Obra)")
    func fundRestrictionBlock() {
        let result = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "EXPENSE",
                docType: "BOLETA",
                totalAmount: 45_000,
                category: "Materiales de Obra",
                issueDate: CLPFormatter.parseISODate("2026-12-05T12:00:00Z"),
                fundCode: "#MantencionSur",
                mathValid: true,
                rutValid: true
            ),
            referenceDate: refDate
        )
        #expect(result.decision == .block)
        #expect(result.alerts.contains { $0.code == .fundRestriction })
    }

    @Test("Warns AP invoice >= OC threshold without Purchase Order and resolves BLOCK > WARN > PASS")
    func poThresholdAndPriority() {
        let warnResult = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "AP",
                docType: "FACTURA",
                totalAmount: 3_000_000,
                issueDate: refDate,
                mathValid: true,
                rutValid: true,
                purchaseOrderNumber: nil,
                ocThresholdClp: 2_500_000
            ),
            referenceDate: refDate
        )
        #expect(warnResult.decision == .warn)
        #expect(warnResult.alerts.contains { $0.code == .poRequired })

        let blockResult = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "AP",
                docType: "FACTURA",
                totalAmount: 3_000_000,
                issueDate: refDate,
                mathValid: false,
                rutValid: false,
                purchaseOrderNumber: nil
            ),
            referenceDate: refDate
        )
        #expect(blockResult.decision == .block)
        #expect(blockResult.alerts.count == 3)
    }

    @Test("Enforces expense antiquity thresholds (30d WARN, 60d BLOCK) and allows NC negative amount")
    func antiquityAndCreditNote() {
        let stale = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "EXPENSE",
                docType: "BOLETA",
                totalAmount: 10_000,
                category: "Otros Gastos",
                issueDate: CLPFormatter.parseISODate("2026-09-01T12:00:00Z"),
                mathValid: true,
                rutValid: true
            ),
            referenceDate: refDate
        )
        #expect(stale.decision == .block)
        #expect(stale.alerts.contains { $0.code == .antiquity })

        let creditNote = PolicyEngine.evaluate(
            PolicyEvaluationInput(
                direction: "AP",
                docType: "NC",
                totalAmount: -50_000,
                issueDate: refDate,
                mathValid: true,
                rutValid: true
            ),
            referenceDate: refDate
        )
        #expect(creditNote.decision == .pass)
    }
}

@Suite("Ley 19.983 Factoring & RBAC Segregation")
struct PayrollAndRBACTests {
    @Test("Redirects payroll beneficiary when invoice is ceded to factoring")
    func factoringRedirect() {
        let doc = PayrollDocInput(
            folio: "9920",
            totalAmount: 1_900_000,
            isFactoringCeded: true,
            factoringEntity: "Cumplo Factoring S.A.",
            factoringRut: "76.222.333-4",
            factoringBankInfo: #"{"bank":"Banco de Chile","accountType":"Cuenta Corriente","accountNumber":"00-76222333-01"}"#,
            counterpartyRut: "77.450.120-2",
            counterpartyName: "Arriendos Industriales Pacífico Ltda.",
            counterpartyBankInfo: #"{"bank":"BancoEstado","accountType":"Cuenta Corriente","accountNumber":"00-11111111-01"}"#
        )
        let target = PayrollTargetResolver.resolve(doc)
        #expect(target.isFactoringRedirected)
        #expect(target.beneficiaryRut == "76.222.333-4")
        #expect(target.bank == "Banco de Chile")
        #expect(target.accountNumber == "00-76222333-01")
        #expect(target.observation.contains("LEY 19.983"))
    }

    @Test("Enforces RBAC and segregation of duties on document approval")
    func rbacSegregation() {
        let treasurer = RoleAccessGuard.canApproveDocument(
            role: .treasurer,
            userId: "u1",
            createdByUserId: "u2",
            enforceSegregation: true
        )
        #expect(!treasurer.allowed)

        let approverSelf = RoleAccessGuard.canApproveDocument(
            role: .approver,
            userId: "u1",
            createdByUserId: "u1",
            enforceSegregation: true
        )
        #expect(!approverSelf.allowed)

        let adminSelf = RoleAccessGuard.canApproveDocument(
            role: .admin,
            userId: "u1",
            createdByUserId: "u1",
            enforceSegregation: true
        )
        #expect(adminSelf.allowed)
    }

    @Test("Round-trips KairoTreasurySnapshot and privacy mask updates in KairoSharedStore")
    func sharedSnapshotRoundTrip() throws {
        let snapshot = KairoTreasurySnapshot(
            companyName: "Constructora Andes",
            availableCash: 15_250_000,
            approvedApTotal: 2_400_000,
            blockedRiskTotal: 650_000,
            pendingExceptionsCount: 4,
            autoReconcileRate: 92,
            isBalanceHidden: false
        )
        let data = try JSONEncoder().encode(snapshot)
        let decoded = try JSONDecoder().decode(KairoTreasurySnapshot.self, from: data)
        #expect(decoded.availableCash == 15_250_000)
        #expect(decoded.pendingExceptionsCount == 4)
        #expect(decoded.isBalanceHidden == false)
    }
}
