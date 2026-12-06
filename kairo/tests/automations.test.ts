import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateFundClosingReminders,
  evaluatePrePayrollCromaWatch,
  evaluateSmartDunningPlan,
} from "../src/lib/automations";

test("Smart Dunning AR: pausa por Netting y Promesa de pago, y activa cobranza en vencidas", () => {
  const ref = new Date("2026-12-06T12:00:00Z");

  const plan = evaluateSmartDunningPlan({
    companyName: "Constructora Andes SpA",
    payerAccount: "00-76842190-01",
    referenceDate: ref,
    arDocs: [
      {
        id: "ar-sodimac",
        folio: "305",
        issueDate: new Date("2026-11-01T12:00:00Z"),
        dueDate: new Date("2026-12-01T12:00:00Z"),
        totalAmount: 850000,
        paidAmount: 0,
        status: "APPROVED",
        counterparty: { id: "cp-sodimac", name: "Sodimac S.A.", rut: "96.792.430-K" },
      },
      {
        id: "ar-promesa",
        folio: "290",
        issueDate: new Date("2026-11-01T12:00:00Z"),
        dueDate: new Date("2026-11-25T12:00:00Z"),
        totalAmount: 3500000,
        paidAmount: 0,
        status: "PROMISED_TO_PAY",
        promisedPayDate: new Date("2026-12-15T12:00:00Z"),
        counterparty: { id: "cp-promesa", name: "Inmobiliaria Norte", rut: "76.111.222-3" },
      },
      {
        id: "ar-vencida",
        folio: "271",
        issueDate: new Date("2026-10-01T12:00:00Z"),
        dueDate: new Date("2026-11-01T12:00:00Z"),
        totalAmount: 1750000,
        paidAmount: 0,
        status: "APPROVED",
        counterparty: { id: "cp-logistica", name: "Logística Central SpA", rut: "76.543.210-3" },
      },
    ],
    apDocs: [
      {
        id: "ap-sodimac",
        direction: "AP",
        totalAmount: 1250000,
        paidAmount: 0,
        status: "APPROVED",
        counterpartyId: "cp-sodimac",
        counterparty: { id: "cp-sodimac", name: "Sodimac S.A.", rut: "96.792.430-K" },
      },
    ],
  });

  assert.equal(plan.eligibleCount, 1);
  assert.equal(plan.eligibleAmount, 1750000);
  assert.equal(plan.pausedByNettingCount, 1);
  assert.equal(plan.pausedByPromiseCount, 1);

  const sodimac = plan.candidates.find((c) => c.documentId === "ar-sodimac");
  assert.equal(sodimac?.pauseReason, "PAUSED_NETTING");

  const promesa = plan.candidates.find((c) => c.documentId === "ar-promesa");
  assert.equal(promesa?.pauseReason, "PAUSED_PROMISE");

  const vencida = plan.candidates.find((c) => c.documentId === "ar-vencida");
  assert.equal(vencida?.eligible, true);
  assert.equal(vencida?.stage, "OVERDUE_ESCALATED");
});

test("Fund Closing Reminders & Pre-Payroll Croma Watch", () => {
  const ref = new Date("2026-12-27T12:00:00Z");

  const fundAlerts = evaluateFundClosingReminders({
    referenceDate: ref,
    funds: [
      {
        id: "f1",
        code: "#ObraNorte",
        name: "Fondo Obra Norte",
        ownerName: "Carlos Méndez",
        budgetAmount: 1500000,
        spentAmount: 245000,
        status: "OPEN",
        closingDate: new Date("2026-12-30T12:00:00Z"),
      },
    ],
    portalUrlBuilder: (id) => `http://localhost:3000/rendiciones?token=tok-${id}`,
  });

  assert.equal(fundAlerts.length, 1);
  assert.equal(fundAlerts[0].urgent, true);
  assert.equal(fundAlerts[0].remainingAmount, 1255000);
  assert.ok(fundAlerts[0].reminderMessage.includes("tok-f1"));

  const cromaAlerts = evaluatePrePayrollCromaWatch({
    referenceDate: ref,
    apDocs: [
      {
        id: "d1",
        status: "APPROVED",
        duplicateStatus: "NONE",
        totalAmount: 950000,
        counterparty: {
          id: "s1",
          name: "Proveedor Riesgo Alto SpA",
          rut: "77.450.120-7",
          cromaRiskLevel: "HIGH",
          cromaCheckedAt: ref,
        },
      },
    ],
  });

  assert.equal(cromaAlerts.length, 1);
  assert.equal(cromaAlerts[0].severity, "HIGH");
});
