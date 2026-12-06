import Foundation
import Testing
@testable import KairoDomain
@testable import KairoNetworking

@Suite("Networking, Multipart & DTO Decoding")
struct NetworkingTests {
    @Test("Encodes RFC-compliant multipart/form-data payload for /api/uploads")
    func multipartEncoding() {
        var form = MultipartFormData(boundary: "TestBoundary123")
        form.append(name: "extract", value: "true")
        form.appendFile(
            name: "file",
            filename: "boleta.heic",
            mimeType: "image/heic",
            data: Data([0x01, 0x02, 0x03])
        )
        let encoded = form.encode()
        let text = String(decoding: encoded, as: UTF8.self)
        #expect(form.contentTypeHeader == "multipart/form-data; boundary=TestBoundary123")
        #expect(text.contains("name=\"extract\""))
        #expect(text.contains("filename=\"boleta.heic\""))
        #expect(text.contains("Content-Type: image/heic"))
        #expect(text.contains("--TestBoundary123--"))
    }

    @Test("Builds authenticated attachment requests for /api/files and /uploads")
    func attachmentRequestBuilder() async throws {
        let store = InMemorySessionStore(initialToken: "signed.token")
        let client = APIClient(
            configuration: ServerConfiguration(baseURLString: "http://192.168.1.50:3000/"),
            tokenStorage: store
        )

        let fileReq = try await client.attachmentRequest(for: "/api/files/abc123.pdf")
        #expect(fileReq.url?.absoluteString == "http://192.168.1.50:3000/api/files/abc123.pdf")
        #expect(fileReq.value(forHTTPHeaderField: "Authorization") == "Bearer signed.token")
        #expect(fileReq.value(forHTTPHeaderField: "Cookie") == "kairo_session=signed.token")

        let portalReq = try await client.attachmentRequest(
            for: "/api/files/receipt.jpg",
            portalToken: "ptok",
            fundCode: "#ObraNorte",
            pin: "1234"
        )
        #expect(portalReq.url?.absoluteString.contains("token=ptok") == true)
        #expect(portalReq.value(forHTTPHeaderField: "x-kairo-fund-code") == "#ObraNorte")
        #expect(portalReq.value(forHTTPHeaderField: "x-kairo-fund-pin") == "1234")
    }

    @Test("Decodes AuthResponse, InboxResponse, and Supplier Croma JSON cleanly")
    func dtoDecoding() throws {
        let authJSON = Data("""
        {
          "token": "abc.def",
          "user": { "id": "u1", "email": "admin@constructoraandes.cl", "name": "Luis", "rut": null, "role": "ADMIN", "organizationId": "org1" },
          "organization": { "id": "org1", "name": "Constructora Andes SpA", "rut": "76.842.190-0", "slug": "constructora-andes" }
        }
        """.utf8)
        let auth = try JSONDecoder().decode(AuthResponse.self, from: authJSON)
        #expect(auth.token == "abc.def")
        #expect(auth.user?.role == .admin)
        #expect(auth.organization?.rut == "76.842.190-0")

        let supplierJSON = Data("""
        {
          "id": "sup1",
          "rut": "96.792.430-K",
          "name": "Sodimac S.A.",
          "isSupplier": true,
          "isCustomer": true,
          "bankAccountInfo": "{\\"bank\\":\\"BancoEstado\\",\\"accountType\\":\\"Cuenta Corriente\\",\\"accountNumber\\":\\"00-96792430-01\\"}",
          "cromaRiskLevel": "LOW",
          "cromaReportJson": "{\\"rut\\":\\"96.792.430-K\\",\\"resolvedName\\":\\"Sodimac S.A.\\",\\"checkedAt\\":\\"2026-12-06T00:00:00Z\\",\\"riskLevel\\":\\"LOW\\",\\"riskScore\\":94,\\"riskSummary\\":\\"Gran empresa consolidada.\\",\\"siiProfile\\":{\\"activities\\":[\\"Ferretería\\"]},\\"cmfSanctions\\":{\\"total\\":0,\\"items\\":[]},\\"pjud\\":{\\"civilTotal\\":0,\\"laborTotal\\":0,\\"laborCollectionTotal\\":0,\\"ttaTotal\\":0}}",
          "corporateGraphJson": null,
          "documents": []
        }
        """.utf8)
        let supplier = try JSONDecoder().decode(SupplierDTO.self, from: supplierJSON)
        #expect(supplier.parsedCromaReport?.riskScore == 94)
        #expect(BankAccountJSON.parse(supplier.bankAccountInfo)?.bank == "BancoEstado")
    }

    @Test("Decodes Phase 2 PayrollPreviewResponse, PaykuPayoutResponse, and FieldPortalResponse")
    func payablesAndPortalDTOs() throws {
        let payrollJSON = Data("""
        {
          "filename": "nomina-banco_estado-2026-12-06.csv",
          "delimiter": ";",
          "headers": ["RUT", "Beneficiario", "Monto"],
          "rows": [["76123456K", "Tanner Factoring (Cesión Fact. #450)", 1190000]],
          "missingBankSuppliers": ["Proveedor Nuevo SpA"],
          "totalAmount": 1190000,
          "count": 1
        }
        """.utf8)
        let payroll = try JSONDecoder().decode(PayrollPreviewResponse.self, from: payrollJSON)
        #expect(payroll.count == 1)
        #expect(payroll.totalAmount == 1_190_000)
        #expect(payroll.rows.first?.last?.displayString == "1190000")
        #expect(payroll.missingBankSuppliers == ["Proveedor Nuevo SpA"])

        let payoutJSON = Data("""
        {
          "ok": true,
          "succeeded": 1,
          "failed": 0,
          "results": [
            {
              "documentId": "doc1",
              "folio": "450",
              "supplier": "Ferretería Sur",
              "beneficiary": "Tanner Factoring",
              "amount": 1000,
              "ok": true,
              "orderId": "kairo-payout-1",
              "paykuId": "pk_123",
              "error": null
            }
          ]
        }
        """.utf8)
        let payout = try JSONDecoder().decode(PaykuPayoutResponse.self, from: payoutJSON)
        #expect(payout.ok == true)
        #expect(payout.succeeded == 1)
        #expect(payout.results?.first?.beneficiary == "Tanner Factoring")

        let portalJSON = Data("""
        {
          "locked": false,
          "accessMode": "PIN",
          "workerRut": null,
          "organizationName": "Constructora Andes SpA",
          "funds": [
            {
              "id": "f1",
              "code": "#ObraNorte",
              "name": "Obra Norte",
              "ownerName": "Matías Rojas",
              "status": "OPEN",
              "budgetAmount": 500000,
              "spentAmount": 120000
            }
          ]
        }
        """.utf8)
        let portal = try JSONDecoder().decode(FieldPortalResponse.self, from: portalJSON)
        #expect(portal.locked == false)
        #expect(portal.accessMode == "PIN")
        #expect(portal.funds?.first?.code == "#ObraNorte")
    }

    @Test("Decodes Phase 3 Reconciliation, Smart Dunning, and Payku Checkout DTOs")
    func reconciliationAndReceivablesDTOs() throws {
        let dunningJSON = Data("""
        {
          "dunningPlan": {
            "eligibleCount": 2,
            "eligibleAmount": 3500000,
            "pausedCount": 1,
            "pausedByNettingCount": 1,
            "pausedByPromiseCount": 0,
            "candidates": [
              {
                "documentId": "ar1",
                "folio": "1020",
                "customerName": "Inmobiliaria Pacífico",
                "remainingAmount": 1890000,
                "daysOverdue": 12,
                "eligible": true,
                "stageLabel": "Recordatorio cordial",
                "pauseReason": null,
                "pauseExplanation": null,
                "existingPaykuUrl": null
              }
            ]
          }
        }
        """.utf8)
        let overview = try JSONDecoder().decode(AutomationsOverviewResponse.self, from: dunningJSON)
        #expect(overview.dunningPlan?.eligibleCount == 2)
        #expect(overview.dunningPlan?.pausedByNettingCount == 1)
        #expect(overview.dunningPlan?.candidates.first?.folio == "1020")

        let checkoutJSON = Data("""
        {
          "ok": true,
          "payment": {
            "id": "pay1",
            "kind": "CHECKOUT",
            "orderId": "AR-1020-123456",
            "paykuId": "trx_999",
            "paymentUrl": "https://des.payku.cl/gateway/pago?id=trx_999",
            "amount": 1890000,
            "status": "PENDING",
            "paidAt": null,
            "createdAt": "2026-12-06T12:00:00Z"
          },
          "paymentUrl": "https://des.payku.cl/gateway/pago?id=trx_999",
          "reminderMessage": "Estimados..."
        }
        """.utf8)
        let checkout = try JSONDecoder().decode(PaykuCheckoutResponse.self, from: checkoutJSON)
        #expect(checkout.ok == true)
        #expect(checkout.payment.orderId == "AR-1020-123456")
        #expect(checkout.payment.amount == 1_890_000)

        let autoRunJSON = Data("""
        { "ok": true, "autoMatched": 4, "suggestedCount": 2 }
        """.utf8)
        let autoRun = try JSONDecoder().decode(ReconciliationRunAutoResponse.self, from: autoRunJSON)
        #expect(autoRun.autoMatched == 4)
        #expect(autoRun.suggestedCount == 2)
    }

    @Test("Decodes Phase 4 Corporate Graph, Accounting Summary, and Automation Run Trace DTOs")
    func intelligenceAndSettingsDTOs() throws {
        let graphJSON = Data("""
        {
          "graph": {
            "rootRut": "96.792.430-K",
            "rootName": "Sodimac S.A.",
            "generatedAt": "2026-12-06T12:00:00Z",
            "nodes": [
              { "id": "n0", "name": "Sodimac S.A.", "rut": "96.792.430-K", "type": "COMPANY", "depth": 0, "riskLevel": "LOW", "cmfSanctions": 0, "pjudCases": 0 },
              { "id": "n1", "name": "Falabella S.A.", "rut": "90.749.000-9", "type": "COMPANY", "depth": 1, "riskLevel": "LOW", "cmfSanctions": 0, "pjudCases": 2 }
            ],
            "edges": [
              { "from": "n0", "to": "n1", "relation": "CONTROLADOR" }
            ]
          },
          "cached": true
        }
        """.utf8)
        let graphRes = try JSONDecoder().decode(SupplierGraphResponse.self, from: graphJSON)
        #expect(graphRes.graph?.nodes.count == 2)
        #expect(graphRes.graph?.edges.first?.relation == "CONTROLADOR")

        let traceJSON = Data("""
        {
          "ok": true,
          "result": {
            "ruleId": "r1",
            "ruleName": "Cobranza Anti-Papelón",
            "jobId": "j1",
            "executedAt": "2026-12-06T12:00:00Z",
            "status": "SUCCESS",
            "summary": "2 facturas evaluadas",
            "matchedCount": 2,
            "totalAmount": 1500000,
            "steps": [
              {
                "stepId": "s1",
                "kind": "TRIGGER",
                "type": "AR_INVOICE_DUE",
                "title": "Facturas AR vencidas",
                "status": "MATCHED",
                "countBefore": 0,
                "countAfter": 2,
                "summary": "2 facturas encontradas",
                "items": []
              }
            ]
          }
        }
        """.utf8)
        let traceRes = try JSONDecoder().decode(AutomationRuleRunResponse.self, from: traceJSON)
        #expect(traceRes.ok == true)
        #expect(traceRes.result.steps.first?.countAfter == 2)
    }
}
