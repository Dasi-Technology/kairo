import { calculateNettingOpportunities } from "./deterministic";
import { formatDateCL } from "./format";
import { buildCollectionReminderText, ReceivableDocInput } from "./receivables";

export type DunningStage =
  | "PRE_DUE"
  | "OVERDUE_EARLY"
  | "OVERDUE_FORMAL"
  | "OVERDUE_ESCALATED";

export type DunningPauseReason =
  | "PAUSED_NETTING"
  | "PAUSED_PROMISE"
  | "PAUSED_PAYKU_PENDING"
  | "PAUSED_RECENT_REMINDER"
  | "SCHEDULED_FUTURE";

export interface DunningCandidate {
  documentId: string;
  folio: string | null;
  customerId: string;
  customerName: string;
  customerRut: string;
  contactEmail: string | null;
  contactPhone: string | null;
  remainingAmount: number;
  dueDate: string | null;
  daysOverdue: number;
  daysUntilDue: number;
  eligible: boolean;
  stage: DunningStage | null;
  stageLabel: string;
  pauseReason: DunningPauseReason | null;
  pauseExplanation: string | null;
  existingPaykuUrl: string | null;
  suggestedMessage: string;
}

export interface SmartDunningPlan {
  evaluatedAt: string;
  eligibleCount: number;
  eligibleAmount: number;
  pausedCount: number;
  pausedByNettingCount: number;
  pausedByPromiseCount: number;
  candidates: DunningCandidate[];
}

export interface ApBalanceDocInput {
  id: string;
  direction: string;
  totalAmount: number;
  paidAmount?: number;
  status: string;
  counterpartyId: string;
  counterparty: {
    id: string;
    name: string;
    rut: string;
  };
}

export function evaluateSmartDunningPlan(params: {
  arDocs: ReceivableDocInput[];
  apDocs: ApBalanceDocInput[];
  companyName: string;
  payerAccount?: string;
  referenceDate?: Date;
  ignoreRecentGuard?: boolean;
}): SmartDunningPlan {
  const ref = params.referenceDate ?? new Date();
  const refUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());
  const nowMs = ref.getTime();

  // 1. Detectar oportunidades de Netting (Cruce de saldos) para no cobrar a quien le debemos
  const nettingDocs = [
    ...params.arDocs
      .filter((d) => d.status !== "PAID" && d.status !== "REJECTED")
      .map((d) => ({
        id: d.id,
        direction: "AR",
        totalAmount: Math.max(0, d.totalAmount - (d.paidAmount ?? 0)),
        status: d.status,
        counterpartyId: d.counterparty.id,
        counterparty: { id: d.counterparty.id, name: d.counterparty.name, rut: d.counterparty.rut },
      })),
    ...params.apDocs
      .filter((d) => d.status !== "PAID" && d.status !== "REJECTED")
      .map((d) => ({
        id: d.id,
        direction: "AP",
        totalAmount: Math.max(0, d.totalAmount - (d.paidAmount ?? 0)),
        status: d.status,
        counterpartyId: d.counterpartyId,
        counterparty: d.counterparty,
      })),
  ].filter((d) => d.totalAmount > 0);

  const nettingOpportunities = calculateNettingOpportunities(nettingDocs);
  const nettingByCounterparty = new Map(
    nettingOpportunities.map((n) => [n.counterpartyId, n])
  );

  const candidates: DunningCandidate[] = [];

  for (const doc of params.arDocs) {
    if (doc.status === "PAID" || doc.status === "REJECTED") continue;
    const remaining = Math.max(0, doc.totalAmount - (doc.paidAmount ?? 0));
    if (remaining <= 0) continue;

    const due = doc.dueDate ?? new Date(doc.issueDate.getTime() + 30 * 86400000);
    const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
    const diffDays = Math.floor((refUtc - dueUtc) / 86400000);
    const daysOverdue = Math.max(0, diffDays);
    const daysUntilDue = Math.max(0, -diffDays);

    const activePayku = doc.paykuPayments?.find(
      (p) => p.status === "PENDING" && p.paymentUrl
    );
    const activePaykuAgeHours = activePayku
      ? (nowMs - new Date(activePayku.createdAt).getTime()) / 3600000
      : Infinity;

    const lastRemAgeHours = doc.lastReminderAt
      ? (nowMs - new Date(doc.lastReminderAt).getTime()) / 3600000
      : Infinity;

    // Reglas "anti-papelón" (prioridad estricta)
    let pauseReason: DunningPauseReason | null = null;
    let pauseExplanation: string | null = null;

    const netting = nettingByCounterparty.get(doc.counterparty.id);
    if (netting) {
      const partyName = doc.counterparty.name.replace(/\.+$/, "");
      pauseReason = "PAUSED_NETTING";
      pauseExplanation = `Pausada por Cruce de Saldos (Netting): también le debes $${netting.apTotal.toLocaleString("es-CL")} a ${partyName}. Compensa $${netting.cashSaved.toLocaleString("es-CL")} en Conciliación en vez de cobrar.`;
    } else if (
      doc.status === "PROMISED_TO_PAY" &&
      doc.promisedPayDate &&
      new Date(doc.promisedPayDate).getTime() >= refUtc
    ) {
      pauseReason = "PAUSED_PROMISE";
      pauseExplanation = `Pausada por promesa de pago vigente hasta el ${formatDateCL(doc.promisedPayDate)}.`;
    } else if (!params.ignoreRecentGuard && activePayku && activePaykuAgeHours < 24) {
      pauseReason = "PAUSED_PAYKU_PENDING";
      pauseExplanation = `Ya existe un link de pago Payku enviado hace menos de 24 horas.`;
    } else if (!params.ignoreRecentGuard && lastRemAgeHours < 24) {
      pauseReason = "PAUSED_RECENT_REMINDER";
      pauseExplanation = `Ya se envió un recordatorio hace menos de 24 horas.`;
    } else if (daysUntilDue > 3) {
      pauseReason = "SCHEDULED_FUTURE";
      pauseExplanation = `Vence en ${daysUntilDue} días (entrará en secuencia automática a 3 días del vencimiento).`;
    }

    let stage: DunningStage | null = null;
    let stageLabel = "Pausada";
    if (!pauseReason) {
      if (daysOverdue === 0) {
        stage = "PRE_DUE";
        stageLabel = "T-3 Preventivo";
      } else if (daysOverdue <= 7) {
        stage = "OVERDUE_EARLY";
        stageLabel = "T+1 Vencida reciente";
      } else if (daysOverdue <= 15) {
        stage = "OVERDUE_FORMAL";
        stageLabel = "T+8 Cobranza formal";
      } else {
        stage = "OVERDUE_ESCALATED";
        stageLabel = "T+16 Escalamiento gerencial";
      }
    }

    const baseMsg = buildCollectionReminderText({
      companyName: params.companyName,
      customerName: doc.counterparty.name,
      folio: doc.folio,
      amount: remaining,
      dueDate: doc.dueDate,
      daysOverdue,
      payerAccount: params.payerAccount,
    });

    const suggestedMessage = activePayku?.paymentUrl
      ? `${baseMsg}\n\nPaga en línea en 1 clic con Payku: ${activePayku.paymentUrl}`
      : baseMsg;

    candidates.push({
      documentId: doc.id,
      folio: doc.folio,
      customerId: doc.counterparty.id,
      customerName: doc.counterparty.name,
      customerRut: doc.counterparty.rut,
      contactEmail: doc.counterparty.contactEmail ?? null,
      contactPhone: doc.counterparty.contactPhone ?? null,
      remainingAmount: remaining,
      dueDate: doc.dueDate ? doc.dueDate.toISOString().slice(0, 10) : null,
      daysOverdue,
      daysUntilDue,
      eligible: pauseReason === null,
      stage,
      stageLabel,
      pauseReason,
      pauseExplanation,
      existingPaykuUrl: activePayku?.paymentUrl ?? null,
      suggestedMessage,
    });
  }

  const eligible = candidates.filter((c) => c.eligible);
  const paused = candidates.filter((c) => !c.eligible);

  return {
    evaluatedAt: ref.toISOString(),
    eligibleCount: eligible.length,
    eligibleAmount: eligible.reduce((acc, c) => acc + c.remainingAmount, 0),
    pausedCount: paused.length,
    pausedByNettingCount: paused.filter((c) => c.pauseReason === "PAUSED_NETTING").length,
    pausedByPromiseCount: paused.filter((c) => c.pauseReason === "PAUSED_PROMISE").length,
    candidates,
  };
}

export interface FundClosingAlert {
  fundId: string;
  code: string;
  name: string;
  ownerName: string;
  budgetAmount: number;
  spentAmount: number;
  remainingAmount: number;
  closingDate: string | null;
  daysToClose: number | null;
  urgent: boolean;
  portalUrl?: string;
  reminderMessage: string;
}

export function evaluateFundClosingReminders(params: {
  funds: Array<{
    id: string;
    code: string;
    name: string;
    ownerName: string;
    budgetAmount: number;
    spentAmount: number;
    status: string;
    closingDate: Date | null;
  }>;
  portalUrlBuilder?: (fundId: string) => string;
  referenceDate?: Date;
  windowDays?: number;
}): FundClosingAlert[] {
  const ref = params.referenceDate ?? new Date();
  const refUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());
  const windowDays = params.windowDays ?? 30;
  const alerts: FundClosingAlert[] = [];

  for (const f of params.funds) {
    if (f.status !== "OPEN") continue;
    const remaining = Math.max(0, f.budgetAmount - f.spentAmount);
    if (remaining <= 0) continue;

    let daysToClose: number | null = null;
    if (f.closingDate) {
      const closeUtc = Date.UTC(
        f.closingDate.getUTCFullYear(),
        f.closingDate.getUTCMonth(),
        f.closingDate.getUTCDate()
      );
      daysToClose = Math.floor((closeUtc - refUtc) / 86400000);
    }

    const urgent = daysToClose !== null && daysToClose <= 5;
    if (daysToClose !== null && daysToClose > windowDays) continue;

    const portalUrl = params.portalUrlBuilder ? params.portalUrlBuilder(f.id) : undefined;
    const duePhrase =
      daysToClose === null
        ? "se encuentra abierto"
        : daysToClose < 0
        ? `venció hace ${Math.abs(daysToClose)} día(s)`
        : daysToClose === 0
        ? "cierra hoy"
        : `cierra en ${daysToClose} día(s) (${f.closingDate!.toISOString().slice(0, 10)})`;

    const reminderMessage = [
      `Hola ${f.ownerName},`,
      `Tu fondo por rendir ${f.code} (${f.name}) ${duePhrase} y aún tiene $${remaining.toLocaleString("es-CL")} por rendir de un presupuesto de $${f.budgetAmount.toLocaleString("es-CL")}.`,
      portalUrl
        ? `Sube tus boletas en 15 segundos desde tu enlace seguro: ${portalUrl}`
        : `Sube tus boletas desde el Portal de Rendiciones de Kairo.`,
    ].join("\n");

    alerts.push({
      fundId: f.id,
      code: f.code,
      name: f.name,
      ownerName: f.ownerName,
      budgetAmount: f.budgetAmount,
      spentAmount: f.spentAmount,
      remainingAmount: remaining,
      closingDate: f.closingDate ? f.closingDate.toISOString().slice(0, 10) : null,
      daysToClose,
      urgent,
      portalUrl,
      reminderMessage,
    });
  }

  return alerts.sort((a, b) => (a.daysToClose ?? 999) - (b.daysToClose ?? 999));
}

export interface PrePayrollCromaAlert {
  supplierId: string;
  supplierName: string;
  supplierRut: string;
  riskLevel: string;
  approvedAmount: number;
  approvedDocsCount: number;
  staleDays: number | null;
  reason: string;
  severity: "HIGH" | "WARN";
}

export function evaluatePrePayrollCromaWatch(params: {
  apDocs: Array<{
    id: string;
    status: string;
    duplicateStatus: string;
    totalAmount: number;
    counterparty: {
      id: string;
      name: string;
      rut: string;
      cromaRiskLevel: string | null;
      cromaCheckedAt: Date | null;
    };
  }>;
  referenceDate?: Date;
  staleThresholdDays?: number;
}): PrePayrollCromaAlert[] {
  const ref = params.referenceDate ?? new Date();
  const staleLimit = params.staleThresholdDays ?? 7;

  const bySupplier = new Map<
    string,
    {
      supplier: (typeof params.apDocs)[number]["counterparty"];
      total: number;
      count: number;
    }
  >();

  for (const d of params.apDocs) {
    if (d.duplicateStatus !== "NONE") continue;
    if (d.status !== "APPROVED" && d.status !== "SCHEDULED") continue;
    const entry = bySupplier.get(d.counterparty.id) ?? {
      supplier: d.counterparty,
      total: 0,
      count: 0,
    };
    entry.total += d.totalAmount;
    entry.count += 1;
    bySupplier.set(d.counterparty.id, entry);
  }

  const alerts: PrePayrollCromaAlert[] = [];
  for (const { supplier, total, count } of bySupplier.values()) {
    const staleDays = supplier.cromaCheckedAt
      ? Math.floor((ref.getTime() - new Date(supplier.cromaCheckedAt).getTime()) / 86400000)
      : null;

    if (supplier.cromaRiskLevel === "HIGH") {
      alerts.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierRut: supplier.rut,
        riskLevel: supplier.cromaRiskLevel ?? "HIGH",
        approvedAmount: total,
        approvedDocsCount: count,
        staleDays,
        severity: "HIGH",
        reason: "Proveedor con riesgo alto en antecedentes oficiales (SII/CMF/PJUD) incluido en pagos aprobados.",
      });
    } else if (!supplier.cromaRiskLevel || supplier.cromaRiskLevel === "UNKNOWN" || staleDays === null) {
      alerts.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierRut: supplier.rut,
        riskLevel: supplier.cromaRiskLevel ?? "UNKNOWN",
        approvedAmount: total,
        approvedDocsCount: count,
        staleDays,
        severity: "WARN",
        reason: "Proveedor sin evaluación oficial vigente antes de liberar nómina.",
      });
    } else if (staleDays > staleLimit) {
      alerts.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierRut: supplier.rut,
        riskLevel: supplier.cromaRiskLevel ?? "UNKNOWN",
        approvedAmount: total,
        approvedDocsCount: count,
        staleDays,
        severity: "WARN",
        reason: `Evaluación de antecedentes desactualizada (hace ${staleDays} días). Se recomienda actualizar.`,
      });
    }
  }

  return alerts.sort((a, b) => (a.severity === "HIGH" ? -1 : 1) - (b.severity === "HIGH" ? -1 : 1));
}
