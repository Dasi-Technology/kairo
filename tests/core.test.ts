import test from "node:test";
import assert from "node:assert/strict";

import {
  validateRutMod11,
  validateDocumentMath,
  detectDuplicates,
  calculateNettingOpportunities,
} from "../src/lib/deterministic";
import { evaluatePolicyEngine } from "../src/lib/policy-engine";
import { runReconciliationEngine } from "../src/lib/agents";
import { evaluateCounterpartyRisk } from "../src/lib/croma";
import {
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  createFundPortalToken,
  verifyFundPortalToken,
  canUserApproveDocument,
} from "../src/lib/auth";
import { validatePayrollBatch, buildStrictPayrollData } from "../src/lib/payroll";
import {
  computeReceivablesSummary,
  buildCollectionReminderText,
} from "../src/lib/receivables";
import {
  buildJournalEntryForDocument,
  exportJournalEntriesToErp,
  DEFAULT_CHILEAN_ACCOUNTS,
} from "../src/lib/accounting";

test("Deterministic: RUT Módulo 11, matemática CLP, duplicados y netting", () => {
  assert.equal(validateRutMod11("96.792.430-K").valid, true);
  assert.equal(validateRutMod11("76.539.813-4").valid, true);
  assert.equal(validateRutMod11("76.539.813-9").valid, false);

  assert.equal(validateDocumentMath(100000, 19000, 119000).valid, true);
  assert.equal(validateDocumentMath(100000, 19000, 120000).valid, false);

  const dup = detectDuplicates(
    {
      counterpartyRut: "96.792.430-K",
      folio: "88120",
      totalAmount: 245000,
      issueDate: new Date("2026-12-04"),
    },
    [
      {
        id: "d1",
        folio: "88120",
        totalAmount: 245000,
        issueDate: new Date("2026-12-04"),
        imageHash: null,
        counterpartyRut: "96.792.430-K",
      },
    ]
  );
  assert.equal(dup.status, "EXACT_DATA");

  const netting = calculateNettingOpportunities([
    {
      id: "ap1",
      direction: "AP",
      status: "APPROVED",
      totalAmount: 1250000,
      counterpartyId: "c1",
      counterparty: { rut: "96.792.430-K", name: "Sodimac S.A." },
    },
    {
      id: "ar1",
      direction: "AR",
      status: "APPROVED",
      totalAmount: 850000,
      counterpartyId: "c1",
      counterparty: { rut: "96.792.430-K", name: "Sodimac S.A." },
    },
  ]);
  assert.equal(netting.length, 1);
  assert.equal(netting[0].cashSaved, 850000);
  assert.equal(netting[0].netBalance, 400000);
});

test("Policy Engine: prioridades BLOCK > WARN > PASS y restricciones por fondo", () => {
  const blocked = evaluatePolicyEngine(
    {
      direction: "EXPENSE",
      docType: "BOLETA",
      totalAmount: 90000,
      category: "Materiales de Obra",
      issueDate: new Date("2026-12-01"),
      fundCode: "#MantencionSur",
      mathValid: true,
      rutValid: true,
    },
    { referenceDate: new Date("2026-12-05") }
  );
  assert.equal(blocked.decision, "BLOCK");
  assert.ok(blocked.alerts.some((a) => a.code === "FUND_RESTRICTION"));

  const warnPo = evaluatePolicyEngine(
    {
      direction: "AP",
      docType: "FACTURA",
      totalAmount: 3000000,
      issueDate: new Date("2026-12-01"),
      mathValid: true,
      rutValid: true,
      ocThresholdClp: 2500000,
    },
    { referenceDate: new Date("2026-12-05") }
  );
  assert.equal(warnPo.decision, "WARN");
  assert.ok(warnPo.alerts.some((a) => a.code === "PO_REQUIRED"));
});

test("Reconciliation Engine: Nivel 1 (RUT+monto), Nivel 2 (Memoria) y Nivel 3 (1:N)", () => {
  const proposals = runReconciliationEngine(
    [
      {
        id: "tx1",
        date: new Date("2026-12-03"),
        description: "CARGO BANCO ITAU 97023000-9",
        amount: -185000,
        status: "UNMATCHED",
      },
      {
        id: "tx2",
        date: new Date("2026-12-04"),
        description: "TEF A JUAN PEREZ REPRESENTANTE",
        amount: -480000,
        status: "UNMATCHED",
      },
      {
        id: "tx3",
        date: new Date("2026-12-04"),
        description: "PAGO HEALTH CONSULTING",
        amount: -1200000,
        status: "UNMATCHED",
      },
    ],
    [
      {
        id: "d1",
        direction: "AP",
        folio: "55102",
        totalAmount: 185000,
        issueDate: new Date("2026-12-02"),
        status: "APPROVED",
        counterpartyId: "itau",
        counterparty: { rut: "97.023.000-9", name: "Banco Itaú Chile" },
      },
      {
        id: "d2",
        direction: "AP",
        folio: "104",
        totalAmount: 480000,
        issueDate: new Date("2026-12-03"),
        status: "APPROVED",
        counterpartyId: "abas",
        counterparty: { rut: "78.078.262-5", name: "Abastecimiento Ágil SpA" },
      },
      {
        id: "d3",
        direction: "AP",
        folio: "4821",
        totalAmount: 450000,
        issueDate: new Date("2026-12-01"),
        status: "APPROVED",
        counterpartyId: "hcp",
        counterparty: { rut: "76.539.813-4", name: "Health Consulting Partners SpA" },
      },
      {
        id: "d4",
        direction: "AP",
        folio: "4890",
        totalAmount: 750000,
        issueDate: new Date("2026-12-02"),
        status: "APPROVED",
        counterpartyId: "hcp",
        counterparty: { rut: "76.539.813-4", name: "Health Consulting Partners SpA" },
      },
    ],
    [
      {
        id: "r1",
        pattern: "JUAN PEREZ",
        action: "MAP_COUNTERPARTY:78.078.262-5",
        description: "Juan Perez -> Abastecimiento Ágil",
      },
    ]
  );

  assert.equal(proposals.length, 3);
  assert.equal(proposals[0].level, 1);
  assert.equal(proposals[0].autoConfirm, true);
  assert.equal(proposals[1].level, 2);
  assert.equal(proposals[1].ruleIdUsed, "r1");
  assert.equal(proposals[2].level, 3);
  assert.deepEqual(proposals[2].documentIds, ["d3", "d4"]);
});

test("Croma Risk Engine: evita falsos positivos en bancos vs PYME con cobranza laboral", () => {
  const bankRisk = evaluateCounterpartyRisk({
    resolvedName: "BANCO ITAÚ CHILE",
    siiProfile: {
      constitutionDate: "01/01/1993",
      sizeClassification: "Gran empresa",
      activities: ["641910 — Actividades bancarias"],
    },
    cmfTotal: 6,
    civilTotal: 500,
    laborTotal: 40,
    laborCollectionTotal: 4,
    ttaTotal: 10,
  });
  assert.equal(bankRisk.riskLevel, "LOW");

  const riskyPyme = evaluateCounterpartyRisk({
    resolvedName: "Subcontratista Riesgoso SpA",
    siiProfile: {
      constitutionDate: "01/01/2025",
      sizeClassification: "Microempresa",
      capital: "$500.000",
    },
    cmfTotal: 0,
    civilTotal: 2,
    laborTotal: 1,
    laborCollectionTotal: 3,
    ttaTotal: 0,
  });
  assert.equal(riskyPyme.riskLevel, "HIGH");
});

test("Auth & RBAC: passwords scrypt, tokens firmados y segregación de funciones", () => {
  const hash = hashPassword("kairo123");
  assert.equal(verifyPassword("kairo123", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);

  const sessionToken = createSessionToken({
    userId: "u1",
    organizationId: "org1",
    role: "APPROVER",
  });
  const parsed = verifySessionToken(sessionToken);
  assert.equal(parsed?.userId, "u1");
  assert.equal(verifySessionToken(`${sessionToken}tampered`), null);

  const portalTok = createFundPortalToken("f1", "org1");
  const parsedPortal = verifyFundPortalToken(portalTok);
  assert.equal(parsedPortal?.fundId, "f1");

  // Segregación: APPROVER no puede aprobar documento que él mismo creó
  const selfApprove = canUserApproveDocument({
    role: "APPROVER",
    userId: "u1",
    createdByUserId: "u1",
    enforceSegregation: true,
  });
  assert.equal(selfApprove.allowed, false);

  // APPROVER sí puede aprobar documento creado por otro usuario
  const otherApprove = canUserApproveDocument({
    role: "APPROVER",
    userId: "u1",
    createdByUserId: "u2",
    enforceSegregation: true,
  });
  assert.equal(otherApprove.allowed, true);

  // TREASURER no puede aprobar documentos
  const treasurerApprove = canUserApproveDocument({
    role: "TREASURER",
    userId: "u3",
    createdByUserId: "u2",
    enforceSegregation: true,
  });
  assert.equal(treasurerApprove.allowed, false);
});

test("Strict Payroll: bloquea cuentas faltantes y genera ancho fijo Banco de Chile (106 chars)", () => {
  const badValidation = validatePayrollBatch(
    [
      {
        folio: "100",
        totalAmount: 500000,
        isFactoringCeded: false,
        factoringEntity: null,
        counterparty: {
          rut: "96.792.430-K",
          name: "Sodimac S.A.",
          bankAccountInfo: null,
        },
      },
    ],
    "00-76842190-01"
  );
  assert.equal(badValidation.valid, false);
  assert.ok(badValidation.errors.some((e) => e.code === "MISSING_BANK_ACCOUNT"));

  const built = buildStrictPayrollData(
    "banco_chile_txt",
    [
      {
        folio: "4821",
        totalAmount: 450000,
        isFactoringCeded: false,
        factoringEntity: null,
        counterparty: {
          rut: "76.539.813-4",
          name: "Health Consulting Partners SpA",
          bankAccountInfo: JSON.stringify({
            bank: "Banco Santander",
            accountType: "Cuenta Corriente",
            accountNumber: "00-76539813-40",
          }),
        },
      },
    ],
    { payerAccount: "00-76842190-01" }
  );
  assert.equal(built.validation.valid, true);
  assert.equal(built.content.length, 106);
});

test("Receivables (AR): cálculo de aging, DSO y texto de recordatorio", () => {
  const summary = computeReceivablesSummary(
    [
      {
        id: "ar1",
        folio: "305",
        issueDate: new Date("2026-12-01"),
        dueDate: new Date("2026-12-16"),
        totalAmount: 850000,
        paidAmount: 0,
        status: "APPROVED",
        counterparty: { id: "c1", name: "Sodimac S.A.", rut: "96.792.430-K" },
      },
      {
        id: "ar2",
        folio: "271",
        issueDate: new Date("2026-09-25"),
        dueDate: new Date("2026-10-25"),
        totalAmount: 1750000,
        paidAmount: 0,
        status: "APPROVED",
        counterparty: { id: "c2", name: "Logística Central", rut: "77.112.890-4" },
      },
    ],
    new Date("2026-12-06")
  );
  assert.equal(summary.totalReceivable, 2600000);
  assert.equal(summary.aging.current, 850000);
  assert.equal(summary.aging.days31to60, 1750000);
  assert.equal(summary.overdueTotal, 1750000);

  const text = buildCollectionReminderText({
    companyName: "Constructora Andes SpA",
    customerName: "Logística Central",
    folio: "271",
    amount: 1750000,
    dueDate: new Date("2026-10-25"),
    daysOverdue: 42,
  });
  assert.ok(text.includes("#271"));
  assert.ok(text.includes("42 días"));
});

test("Accounting & ERP Export: cuadratura Debe === Haber y formatos Nubox/Softland/Defontana", () => {
  const accounts = DEFAULT_CHILEAN_ACCOUNTS.map((a, idx) => ({
    id: `acc-${idx}`,
    code: a.code,
    name: a.name,
    type: a.type,
    categoryMap: a.categoryMap ?? null,
  }));

  const apEntry = buildJournalEntryForDocument(
    {
      id: "doc-ap",
      direction: "AP",
      docType: "FACTURA",
      folio: "774102",
      issueDate: new Date("2026-12-04"),
      netAmount: 1050420,
      taxAmount: 199580,
      totalAmount: 1250000,
      category: "Materiales de Obra",
      fundId: null,
      costCenterId: "cc1",
      counterparty: { rut: "96.792.430-K", name: "Sodimac S.A." },
    },
    accounts
  );
  assert.equal(apEntry.balanced, true);
  assert.equal(apEntry.totalDebit, 1250000);
  assert.equal(apEntry.totalCredit, 1250000);

  const exportable = [
    {
      entryNumber: 1,
      date: apEntry.date,
      gloss: apEntry.gloss,
      sourceType: apEntry.sourceType,
      lines: apEntry.lines.map((l) => ({
        account: { code: l.accountCode, name: "Cuenta" },
        costCenter: { code: "CC-OBRA-N", name: "Obra Norte" },
        counterpartyRut: l.counterpartyRut,
        description: l.description,
        debit: l.debit,
        credit: l.credit,
      })),
    },
  ];

  const nubox = exportJournalEntriesToErp(exportable, "NUBOX");
  const softland = exportJournalEntriesToErp(exportable, "SOFTLAND");
  const defontana = exportJournalEntriesToErp(exportable, "DEFONTANA");

  assert.equal(nubox.rowCount, 3);
  assert.ok(nubox.content.includes("TipoComprobante;Numero;Fecha"));
  assert.ok(softland.content.includes("TIPO_COMP;NUM_COMP;FECHA"));
  assert.ok(defontana.content.includes("CentroNegocio;RutAuxiliar;Debe;Haber"));
});
