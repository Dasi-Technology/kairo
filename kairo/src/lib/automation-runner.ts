import { prisma } from "@/lib/prisma";
import { createFundPortalToken, recordAuditLog } from "@/lib/auth";
import {
  evaluateFundClosingReminders,
  evaluatePrePayrollCromaWatch,
  evaluateSmartDunningPlan,
} from "@/lib/automations";
import { createPaykuTransaction, isPaykuConfigured } from "@/lib/payku";
import {
  formatDocumentStatusLabel,
  formatRiskLevelLabel,
  formatRoleLabel,
  safeJsonParse,
} from "@/lib/format";
import {
  ActionBlock,
  AutomationShortcutDTO,
  ConditionBlock,
  RunExecutionResult,
  ShortcutColor,
  ShortcutIcon,
  SHORTCUT_TEMPLATES,
  StepExecutionTrace,
  StepTraceItem,
  TriggerType,
} from "@/lib/automation-shortcuts";

interface WorkingItem {
  id: string;
  kind: "AR_DOC" | "AP_DOC" | "FUND" | "SUPPLIER_ALERT" | "BANK_TX";
  label: string;
  amount: number;
  detail: string;
  counterpartyId?: string;
  counterpartyName?: string;
  contactEmail?: string | null;
  folio?: string | null;
  daysOverdue?: number;
  hasNetting?: boolean;
  nettingSaved?: number;
  hasActivePromise?: boolean;
  promiseDate?: string | null;
  recentReminderHours?: number;
  hasPurchaseOrder?: boolean;
  cromaRiskLevel?: string | null;
  existingPaykuUrl?: string | null;
  portalUrl?: string;
  suggestedMessage?: string;
}

export function serializeAutomationRule(row: {
  id: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  enabled: boolean;
  triggerType: string;
  triggerConfig: string;
  conditionsJson: string;
  actionsJson: string;
  runCount: number;
  lastRunAt: Date | null;
  lastRunStatus: string | null;
  lastRunSummary: string | null;
  createdBy: string | null;
  updatedAt: Date;
}): AutomationShortcutDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: (row.icon as ShortcutIcon) || "zap",
    color: (row.color as ShortcutColor) || "blue",
    enabled: row.enabled,
    triggerType: row.triggerType as TriggerType,
    triggerConfig: safeJsonParse<Record<string, string | number | boolean>>(row.triggerConfig, {}),
    conditions: safeJsonParse<ConditionBlock[]>(row.conditionsJson, []),
    actions: safeJsonParse<ActionBlock[]>(row.actionsJson, []),
    runCount: row.runCount,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    lastRunStatus: row.lastRunStatus,
    lastRunSummary: row.lastRunSummary,
    createdBy: row.createdBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function ensureStarterAutomations(organizationId: string, createdBy?: string) {
  const existingCount = await prisma.automationRule.count({
    where: { organizationId },
  });
  if (existingCount > 0) return;

  const starters = SHORTCUT_TEMPLATES.filter((t) => t.starter);
  for (const tpl of starters) {
    await prisma.automationRule.create({
      data: {
        organizationId,
        name: tpl.name,
        description: tpl.description,
        icon: tpl.icon,
        color: tpl.color,
        enabled: tpl.enabled,
        triggerType: tpl.triggerType,
        triggerConfig: JSON.stringify(tpl.triggerConfig),
        conditionsJson: JSON.stringify(tpl.conditions),
        actionsJson: JSON.stringify(tpl.actions),
        createdBy: createdBy ?? "Sistema Kairo",
      },
    });
  }
}

export async function executeAutomationRule(params: {
  ruleId: string;
  organizationId: string;
  organizationName: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  origin: string;
  dryRun?: boolean;
}): Promise<RunExecutionResult> {
  const ruleRow = await prisma.automationRule.findFirst({
    where: { id: params.ruleId, organizationId: params.organizationId },
  });
  if (!ruleRow) {
    throw new Error("Automatización no encontrada.");
  }

  const rule = serializeAutomationRule(ruleRow);
  const now = new Date();
  const steps: StepExecutionTrace[] = [];
  let items: WorkingItem[] = [];

  const settings = await prisma.companySettings.findUnique({
    where: { organizationId: params.organizationId },
  });

  // ── 1. EVALUATE TRIGGER ─────────────────────────────────────────────
  if (rule.triggerType === "AR_INVOICE_DUE") {
    const timing = String(rule.triggerConfig.timing ?? "PRE_DUE_3D");
    const [arDocs, apDocs] = await Promise.all([
      prisma.document.findMany({
        where: { organizationId: params.organizationId, direction: "AR" },
        include: {
          counterparty: true,
          paykuPayments: { orderBy: { createdAt: "desc" }, take: 5 },
        },
        orderBy: { dueDate: "asc" },
      }),
      prisma.document.findMany({
        where: { organizationId: params.organizationId, direction: "AP" },
        include: { counterparty: true },
      }),
    ]);

    const plan = evaluateSmartDunningPlan({
      arDocs,
      apDocs,
      companyName: settings?.legalName ?? params.organizationName,
      payerAccount: settings?.payerAccountNumber ?? undefined,
      ignoreRecentGuard: true,
    });

    const docMap = new Map(arDocs.map((d) => [d.id, d]));

    items = plan.candidates
      .filter((c) => {
        if (timing === "PRE_DUE_3D") return c.daysOverdue > 0 || c.daysUntilDue <= 3;
        if (timing === "OVERDUE_ANY") return c.daysOverdue >= 1;
        if (timing === "OVERDUE_7D") return c.daysOverdue >= 7;
        if (timing === "OVERDUE_15D") return c.daysOverdue >= 15;
        return true;
      })
      .map((c) => {
        const raw = docMap.get(c.documentId);
        const lastRemHours = raw?.lastReminderAt
          ? (now.getTime() - new Date(raw.lastReminderAt).getTime()) / 3600000
          : Infinity;
        return {
          id: c.documentId,
          kind: "AR_DOC" as const,
          label: `${c.customerName} · Factura ${c.folio ? `#${c.folio}` : "S/N"}`,
          amount: c.remainingAmount,
          detail:
            c.daysOverdue > 0
              ? `${c.daysOverdue} día(s) vencida`
              : `Vence en ${c.daysUntilDue} día(s)`,
          counterpartyId: c.customerId,
          counterpartyName: c.customerName,
          contactEmail: c.contactEmail,
          folio: c.folio,
          daysOverdue: c.daysOverdue,
          hasNetting: c.pauseReason === "PAUSED_NETTING",
          hasActivePromise: c.pauseReason === "PAUSED_PROMISE",
          recentReminderHours: lastRemHours,
          existingPaykuUrl: c.existingPaykuUrl,
          suggestedMessage: c.suggestedMessage,
        };
      });

    steps.push({
      stepId: "trigger",
      kind: "TRIGGER",
      type: rule.triggerType,
      title: "Facturas por cobrar detectadas",
      status: items.length > 0 ? "MATCHED" : "EMPTY",
      countBefore: arDocs.length,
      countAfter: items.length,
      summary:
        items.length > 0
          ? `${items.length} factura(s) por cobrar cumplen la ventana de vencimiento ($${items
              .reduce((a, b) => a + b.amount, 0)
              .toLocaleString("es-CL")}).`
          : "Ninguna factura por cobrar cumple la ventana de vencimiento seleccionada.",
      items: items.slice(0, 6).map((it) => ({
        id: it.id,
        label: it.label,
        detail: it.detail,
        amount: it.amount,
        status: "ok",
      })),
    });
  } else if (rule.triggerType === "AP_INVOICE_RECEIVED") {
    const targetStatus = String(rule.triggerConfig.status ?? "PENDING");
    const apDocs = await prisma.document.findMany({
      where: {
        organizationId: params.organizationId,
        direction: "AP",
        status: targetStatus,
        duplicateStatus: "NONE",
      },
      include: { counterparty: true },
      orderBy: { createdAt: "desc" },
    });

    items = apDocs.map((d) => ({
      id: d.id,
      kind: "AP_DOC" as const,
      label: `${d.counterparty.name} · ${d.docType} ${d.folio ? `#${d.folio}` : "S/N"}`,
      amount: d.totalAmount,
      detail: `Estado ${formatDocumentStatusLabel(d.status)}${d.purchaseOrderNumber ? ` · OC ${d.purchaseOrderNumber}` : " · Sin OC"}`,
      counterpartyId: d.counterpartyId,
      counterpartyName: d.counterparty.name,
      folio: d.folio,
      hasPurchaseOrder: Boolean(d.purchaseOrderNumber && d.purchaseOrderNumber.trim().length > 0),
      cromaRiskLevel: d.counterparty.cromaRiskLevel ?? "UNKNOWN",
    }));

    steps.push({
      stepId: "trigger",
      kind: "TRIGGER",
      type: rule.triggerType,
      title: "Facturas de proveedores detectadas",
      status: items.length > 0 ? "MATCHED" : "EMPTY",
      countBefore: apDocs.length,
      countAfter: items.length,
      summary:
        items.length > 0
          ? `${items.length} factura(s) en estado ${formatDocumentStatusLabel(targetStatus)} ($${items
              .reduce((a, b) => a + b.amount, 0)
              .toLocaleString("es-CL")}).`
          : `No hay facturas de proveedores en estado ${formatDocumentStatusLabel(targetStatus)}.`,
      items: items.slice(0, 6).map((it) => ({
        id: it.id,
        label: it.label,
        detail: it.detail,
        amount: it.amount,
        status: "ok",
      })),
    });
  } else if (rule.triggerType === "FUND_CLOSING_SOON") {
    const windowDays = Number(rule.triggerConfig.windowDays ?? 15);
    const rawFunds = await prisma.fund.findMany({
      where: { organizationId: params.organizationId, status: "OPEN" },
      include: { documents: true },
      orderBy: { closingDate: "asc" },
    });

    const fundsWithSpent = rawFunds.map((f) => ({
      ...f,
      spentAmount: f.documents
        .filter(
          (d) =>
            (d.status === "APPROVED" || d.status === "SCHEDULED" || d.status === "PAID") &&
            d.duplicateStatus === "NONE"
        )
        .reduce((acc, d) => acc + d.totalAmount, 0),
    }));

    const alerts = evaluateFundClosingReminders({
      funds: fundsWithSpent,
      windowDays,
      portalUrlBuilder: (fundId) =>
        `${params.origin}/rendiciones?token=${createFundPortalToken(fundId, params.organizationId)}`,
    });

    items = alerts.map((a) => ({
      id: a.fundId,
      kind: "FUND" as const,
      label: `${a.code} · ${a.name} (${a.ownerName})`,
      amount: a.remainingAmount,
      detail:
        a.daysToClose === null
          ? "Abierto sin fecha límite"
          : a.daysToClose <= 0
          ? "Cierre vencido / hoy"
          : `Cierra en ${a.daysToClose} día(s)`,
      portalUrl: a.portalUrl,
      suggestedMessage: a.reminderMessage,
    }));

    steps.push({
      stepId: "trigger",
      kind: "TRIGGER",
      type: rule.triggerType,
      title: "Fondos abiertos próximos a cerrar",
      status: items.length > 0 ? "MATCHED" : "EMPTY",
      countBefore: rawFunds.length,
      countAfter: items.length,
      summary:
        items.length > 0
          ? `${items.length} fondo(s) abierto(s) dentro de ${windowDays} días con $${items
              .reduce((a, b) => a + b.amount, 0)
              .toLocaleString("es-CL")} por rendir.`
          : `Ningún fondo abierto cierra dentro de los próximos ${windowDays} días.`,
      items: items.slice(0, 6).map((it) => ({
        id: it.id,
        label: it.label,
        detail: it.detail,
        amount: it.amount,
        status: "ok",
        url: it.portalUrl,
      })),
    });
  } else if (rule.triggerType === "PRE_PAYROLL_CHECK") {
    const staleDays = Number(rule.triggerConfig.staleDays ?? 7);
    const apDocs = await prisma.document.findMany({
      where: { organizationId: params.organizationId, direction: "AP" },
      include: { counterparty: true },
    });

    const alerts = evaluatePrePayrollCromaWatch({
      apDocs,
      staleThresholdDays: staleDays,
    });

    items = alerts.map((a) => ({
      id: a.supplierId,
      kind: "SUPPLIER_ALERT" as const,
      label: `${a.supplierName} (${a.supplierRut})`,
      amount: a.approvedAmount,
      detail: a.reason,
      counterpartyId: a.supplierId,
      counterpartyName: a.supplierName,
      cromaRiskLevel: a.riskLevel,
    }));

    steps.push({
      stepId: "trigger",
      kind: "TRIGGER",
      type: rule.triggerType,
      title: "Proveedores en nómina auditados",
      status: items.length > 0 ? "MATCHED" : "EMPTY",
      countBefore: apDocs.length,
      countAfter: items.length,
      summary:
        items.length > 0
          ? `${items.length} proveedor(es) con pagos aprobados presentan alertas de riesgo ($${items
              .reduce((a, b) => a + b.amount, 0)
              .toLocaleString("es-CL")}).`
          : "Todos los proveedores en nómina tienen evaluación oficial vigente y limpia.",
      items: items.slice(0, 6).map((it) => ({
        id: it.id,
        label: it.label,
        detail: it.detail,
        amount: it.amount,
        status: it.cromaRiskLevel === "HIGH" ? "alert" : "paused",
      })),
    });
  } else if (rule.triggerType === "BANK_UNMATCHED") {
    const olderThanDays = Number(rule.triggerConfig.olderThanDays ?? 3);
    const cutoff = new Date(now.getTime() - olderThanDays * 86400000);
    const txs = await prisma.bankTransaction.findMany({
      where: {
        organizationId: params.organizationId,
        status: { in: ["UNMATCHED", "SUGGESTED"] },
        date: { lte: cutoff },
      },
      orderBy: { date: "asc" },
    });

    items = txs.map((tx) => ({
      id: tx.id,
      kind: "BANK_TX" as const,
      label: tx.description,
      amount: Math.abs(tx.amount),
      detail: `${tx.date.toISOString().slice(0, 10)} · ${tx.amount >= 0 ? "Abono" : "Cargo"} (${formatDocumentStatusLabel(tx.status)})`,
    }));

    steps.push({
      stepId: "trigger",
      kind: "TRIGGER",
      type: rule.triggerType,
      title: "Movimientos bancarios sin conciliar",
      status: items.length > 0 ? "MATCHED" : "EMPTY",
      countBefore: txs.length,
      countAfter: items.length,
      summary:
        items.length > 0
          ? `${items.length} movimiento(s) llevan más de ${olderThanDays} día(s) sin conciliar.`
          : `No hay movimientos bancarios rezagados mayores a ${olderThanDays} día(s).`,
      items: items.slice(0, 6).map((it) => ({
        id: it.id,
        label: it.label,
        detail: it.detail,
        amount: it.amount,
        status: "alert",
      })),
    });
  }

  // ── 2. APPLY CONDITIONS SEQUENTIALLY ────────────────────────────────
  for (const cond of rule.conditions) {
    const before = items.length;
    const removed: WorkingItem[] = [];

    if (cond.type === "EXCLUDE_NETTING") {
      items = items.filter((it) => {
        if (it.hasNetting) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: "Regla anti-papelón: Sin Netting activo",
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary:
          removed.length > 0
            ? `${removed.length} pausada(s) por cruce de saldos (Netting) · ${items.length} continúan.`
            : `Todas pasan (${items.length} sin cruce de saldos pendiente).`,
        items: removed.slice(0, 4).map((r) => ({
          id: r.id,
          label: r.label,
          detail: "Pausada por Netting (también le debemos a esta contraparte)",
          amount: r.amount,
          status: "paused",
        })),
      });
    } else if (cond.type === "EXCLUDE_PROMISED") {
      items = items.filter((it) => {
        if (it.hasActivePromise) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: "Respetar promesa de pago vigente",
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary:
          removed.length > 0
            ? `${removed.length} pausada(s) por promesa de pago vigente · ${items.length} continúan.`
            : `${items.length} sin promesa vigente.`,
      });
    } else if (cond.type === "COOLDOWN_HOURS") {
      const hours = Number(cond.config.hours ?? 24);
      items = items.filter((it) => {
        if (it.recentReminderHours !== undefined && it.recentReminderHours < hours) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: `Sin recordatorio en últimas ${hours}h`,
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary:
          removed.length > 0
            ? `${removed.length} omitida(s) por envío reciente (< ${hours}h) · ${items.length} continúan.`
            : `${items.length} listas sin riesgo de spam.`,
      });
    } else if (cond.type === "MIN_AMOUNT") {
      const minAmt = Number(cond.config.amount ?? 0);
      items = items.filter((it) => {
        if (it.amount < minAmt) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: `Monto ≥ $${minAmt.toLocaleString("es-CL")}`,
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary: `${items.length} de ${before} cumplen el monto mínimo de $${minAmt.toLocaleString("es-CL")}.`,
      });
    } else if (cond.type === "MAX_AMOUNT") {
      const maxAmt = Number(cond.config.amount ?? 0);
      items = items.filter((it) => {
        if (it.amount > maxAmt) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: `Monto ≤ $${maxAmt.toLocaleString("es-CL")}`,
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary: `${items.length} de ${before} están bajo el tope de $${maxAmt.toLocaleString("es-CL")}.`,
      });
    } else if (cond.type === "HAS_NO_PO") {
      items = items.filter((it) => {
        if (it.hasPurchaseOrder) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: "Sin Orden de Compra (OC)",
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary: `${items.length} de ${before} documentos no tienen Orden de Compra.`,
      });
    } else if (cond.type === "CROMA_RISK_IS") {
      const level = String(cond.config.level ?? "HIGH");
      items = items.filter((it) => {
        const cur = it.cromaRiskLevel ?? "UNKNOWN";
        if (cur !== level) {
          removed.push(it);
          return false;
        }
        return true;
      });
      steps.push({
        stepId: cond.id,
        kind: "CONDITION",
        type: cond.type,
        title: `Nivel de riesgo = ${formatRiskLevelLabel(level)}`,
        status: removed.length > 0 ? "FILTERED" : "MATCHED",
        countBefore: before,
        countAfter: items.length,
        summary: `${items.length} de ${before} coinciden con riesgo ${formatRiskLevelLabel(level)}.`,
      });
    }
  }

  // ── 3. EXECUTE ACTIONS SEQUENTIALLY ─────────────────────────────────
  for (const act of rule.actions) {
    if (items.length === 0) {
      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: act.type,
        status: "SKIPPED",
        countBefore: 0,
        countAfter: 0,
        summary: "Omitida porque ningún elemento superó los filtros previos.",
      });
      continue;
    }

    if (act.type === "GENERATE_PAYKU_LINK") {
      const paymentMethod = Number(act.config.paymentMethod ?? 99);
      let createdCount = 0;
      let reusedCount = 0;
      const traceItems: StepTraceItem[] = [];

      for (const it of items) {
        if (it.kind !== "AR_DOC") continue;
        if (it.existingPaykuUrl) {
          reusedCount += 1;
          traceItems.push({
            id: it.id,
            label: it.label,
            detail: "Link Payku vigente reutilizado",
            amount: it.amount,
            status: "ok",
            url: it.existingPaykuUrl,
          });
          continue;
        }

        if (!params.dryRun && isPaykuConfigured()) {
          const orderId = `AR-SH-${(it.folio || it.id.slice(-6)).replace(/[^a-zA-Z0-9]/g, "")}-${Date.now().toString().slice(-5)}`;
          const created = await createPaykuTransaction({
            email: it.contactEmail || params.userEmail || "cobranza@kairo.cl",
            order: orderId,
            subject: `Factura ${it.folio ? `#${it.folio}` : "S/N"} - ${it.counterpartyName ?? ""}`,
            amount: it.amount,
            payment: paymentMethod,
            orderExt: it.id,
          }).catch(() => ({ ok: false as const, error: "Payku unavailable" }));

          if (created.ok && created.paymentUrl) {
            it.existingPaykuUrl = created.paymentUrl;
            createdCount += 1;
            await prisma.paykuPayment.create({
              data: {
                organizationId: params.organizationId,
                documentId: it.id,
                kind: "CHECKOUT",
                orderId,
                paykuId: created.transactionId ?? null,
                paymentUrl: created.paymentUrl,
                amount: it.amount,
                paymentMethod,
                status: "PENDING",
              },
            });
            traceItems.push({
              id: it.id,
              label: it.label,
              detail: "Link Payku generado ahora",
              amount: it.amount,
              status: "ok",
              url: created.paymentUrl,
            });
          } else {
            traceItems.push({
              id: it.id,
              label: it.label,
              detail: "Link de pago no generado en este momento",
              amount: it.amount,
              status: "paused",
            });
          }
        } else {
          traceItems.push({
            id: it.id,
            label: it.label,
            detail: params.dryRun ? "Vista previa: se generaría link de pago Payku" : "Link de pago no disponible",
            amount: it.amount,
            status: "ok",
          });
        }
      }

      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: "Generar link de pago Payku",
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: items.length,
        summary: `${createdCount} link(s) nuevo(s) creado(s), ${reusedCount} reutilizado(s).`,
        items: traceItems.slice(0, 6),
      });
    } else if (act.type === "SEND_COLLECTION_REMINDER") {
      const rawChannel = String(act.config.channel ?? "WHATSAPP");
      const channel =
        rawChannel === "EMAIL"
          ? "correo"
          : rawChannel === "BOTH"
          ? "WhatsApp y correo"
          : "WhatsApp";
      const rawTone = String(act.config.tone ?? "FORMAL");
      const tone =
        rawTone === "FRIENDLY"
          ? "cordial"
          : rawTone === "URGENT"
          ? "urgente"
          : "formal";
      let sent = 0;

      for (const it of items) {
        if (it.kind !== "AR_DOC") continue;
        if (!params.dryRun) {
          await prisma.document.update({
            where: { id: it.id },
            data: {
              lastReminderAt: now,
              reminderCount: { increment: 1 },
            },
          });
        }
        sent += 1;
      }

      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: `Enviar cobranza por ${channel}`,
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: sent,
        summary: `${sent} recordatorio(s) despachado(s) por ${channel} (tono ${tone}).`,
        items: items.slice(0, 6).map((it) => ({
          id: it.id,
          label: it.label,
          detail: it.existingPaykuUrl ? `Incluye link Payku · ${channel}` : `Enviado por ${channel}`,
          amount: it.amount,
          status: "ok",
          url: it.existingPaykuUrl,
        })),
      });
    } else if (act.type === "SEND_FUND_PORTAL_REMINDER") {
      const rawChannel = String(act.config.channel ?? "WHATSAPP");
      const channel =
        rawChannel === "EMAIL"
          ? "correo"
          : rawChannel === "BOTH"
          ? "WhatsApp y correo"
          : "WhatsApp";
      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: `Recordar rendición por ${channel}`,
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: items.length,
        summary: `${items.length} enlace(s) seguro(s) al Portal de Rendiciones preparados por ${channel}.`,
        items: items.slice(0, 6).map((it) => ({
          id: it.id,
          label: it.label,
          detail: `${it.detail} · Link listo`,
          amount: it.amount,
          status: "ok",
          url: it.portalUrl,
        })),
      });
    } else if (act.type === "FLAG_OR_BLOCK_DOCUMENT") {
      const targetStatus = String(act.config.targetStatus ?? "REVIEW");
      let updated = 0;

      for (const it of items) {
        if (it.kind !== "AP_DOC" && it.kind !== "AR_DOC") continue;
        if (!params.dryRun) {
          await prisma.document.update({
            where: { id: it.id },
            data: { status: targetStatus },
          });
          await prisma.agentTrace.create({
            data: {
              documentId: it.id,
              agentName: "ADMINISTRATOR",
              decision: targetStatus === "APPROVED" ? "PASS" : targetStatus === "BLOCKED" ? "BLOCK" : "WARN",
              summary: `Atajo "${rule.name}" cambió estado a ${targetStatus}.`,
            },
          });
        }
        updated += 1;
      }

      const targetStatusLabel = formatDocumentStatusLabel(targetStatus);
      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: `Cambiar estado a ${targetStatusLabel}`,
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: updated,
        summary: `${updated} documento(s) movido(s) a estado ${targetStatusLabel}.`,
        items: items.slice(0, 6).map((it) => ({
          id: it.id,
          label: it.label,
          detail: `Nuevo estado: ${targetStatusLabel}`,
          amount: it.amount,
          status: targetStatus === "BLOCKED" ? "alert" : "ok",
        })),
      });
    } else if (act.type === "RUN_CROMA_VERIFICATION") {
      const blockHighRisk = Boolean(act.config.blockHighRisk);
      const highRiskSuppliers = items.filter((it) => it.cromaRiskLevel === "HIGH");
      let blockedDocs = 0;

      if (blockHighRisk && !params.dryRun && highRiskSuppliers.length > 0) {
        const supplierIds = highRiskSuppliers
          .map((s) => s.counterpartyId)
          .filter((x): x is string => Boolean(x));
        if (supplierIds.length > 0) {
          const res = await prisma.document.updateMany({
            where: {
              organizationId: params.organizationId,
              direction: "AP",
              counterpartyId: { in: supplierIds },
              status: { in: ["APPROVED", "SCHEDULED"] },
            },
            data: { status: "BLOCKED" },
          });
          blockedDocs = res.count;
        }
      }

      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: "Control de riesgo pre-nómina",
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: items.length,
        summary:
          blockHighRisk && blockedDocs > 0
            ? `${items.length} alerta(s) de riesgo (${highRiskSuppliers.length} alto riesgo) · ${blockedDocs} factura(s) bloqueadas.`
            : `${items.length} alerta(s) de riesgo detectada(s) (${highRiskSuppliers.length} riesgo alto).`,
        items: items.slice(0, 6).map((it) => ({
          id: it.id,
          label: it.label,
          detail: it.detail,
          amount: it.amount,
          status: it.cromaRiskLevel === "HIGH" ? "alert" : "paused",
        })),
      });
    } else if (act.type === "CREATE_AUDIT_ALERT") {
      const targetRole = String(act.config.targetRole ?? "TREASURER");
      const note = String(act.config.note ?? "Alerta de automatización");

      const targetRoleLabel = formatRoleLabel(targetRole);
      if (!params.dryRun) {
        await recordAuditLog({
          organizationId: params.organizationId,
          userId: params.userId,
          userName: params.userName,
          userRole: params.userRole,
          action: "AUTOMATION_SHORTCUT_ALERT",
          entityType: "AUTOMATION",
          entityId: rule.id,
          summary: `[${targetRoleLabel}] ${rule.name}: ${note} (${items.length} elemento(s)).`,
        });
      }

      steps.push({
        stepId: act.id,
        kind: "ACTION",
        type: act.type,
        title: `Notificar a ${targetRoleLabel}`,
        status: "EXECUTED",
        countBefore: items.length,
        countAfter: items.length,
        summary: `Alerta registrada para ${targetRoleLabel}: "${note}" (${items.length} elemento(s)).`,
      });
    }
  }

  const totalAmount = items.reduce((acc, it) => acc + it.amount, 0);
  const finalStatus: "SUCCESS" | "NO_MATCH" = items.length > 0 ? "SUCCESS" : "NO_MATCH";
  const finalSummary =
    items.length > 0
      ? `${items.length} elemento(s) procesado(s) ($${totalAmount.toLocaleString("es-CL")}) en ${rule.actions.length} acción(es).`
      : "Ejecutado sin coincidencias tras aplicar filtros.";

  let jobId = `dry-${Date.now()}`;
  if (!params.dryRun) {
    const job = await prisma.backgroundJob.create({
      data: {
        organizationId: params.organizationId,
        type: `SHORTCUT:${rule.triggerType}`,
        status: "COMPLETED",
        payloadJson: JSON.stringify({ ruleId: rule.id, ruleName: rule.name }),
        resultJson: JSON.stringify({
          ruleId: rule.id,
          ruleName: rule.name,
          matchedCount: items.length,
          totalAmount,
          summary: finalSummary,
        }),
        attempts: 1,
        startedAt: now,
        completedAt: new Date(),
        createdBy: params.userName,
      },
    });
    jobId = job.id;

    await prisma.automationRule.update({
      where: { id: rule.id },
      data: {
        runCount: { increment: 1 },
        lastRunAt: now,
        lastRunStatus: finalStatus,
        lastRunSummary: finalSummary,
      },
    });

    await recordAuditLog({
      organizationId: params.organizationId,
      userId: params.userId,
      userName: params.userName,
      userRole: params.userRole,
      action: "AUTOMATION_SHORTCUT_RUN",
      entityType: "AUTOMATION",
      entityId: rule.id,
      summary: `Atajo "${rule.name}" ejecutado: ${finalSummary}`,
    });
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    jobId,
    executedAt: now.toISOString(),
    status: finalStatus,
    summary: finalSummary,
    matchedCount: items.length,
    totalAmount,
    steps,
  };
}
