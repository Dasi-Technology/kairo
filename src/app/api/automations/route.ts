import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createFundPortalToken, recordAuditLog, requireAuth } from "@/lib/auth";
import {
  evaluateFundClosingReminders,
  evaluatePrePayrollCromaWatch,
  evaluateSmartDunningPlan,
} from "@/lib/automations";
import { createPaykuTransaction, isPaykuConfigured } from "@/lib/payku";
import { safeJsonParse } from "@/lib/format";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const [arDocs, apDocs, rawFunds, settings, recentJobs] = await Promise.all([
    prisma.document.findMany({
      where: { organizationId: orgId, direction: "AR" },
      include: {
        counterparty: true,
        paykuPayments: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: { dueDate: "asc" },
    }),
    prisma.document.findMany({
      where: { organizationId: orgId, direction: "AP" },
      include: { counterparty: true },
    }),
    prisma.fund.findMany({
      where: { organizationId: orgId, status: "OPEN" },
      include: { documents: true },
      orderBy: { closingDate: "asc" },
    }),
    prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
    prisma.backgroundJob.findMany({
      where: {
        organizationId: orgId,
        type: { in: ["SMART_DUNNING", "FUND_CLOSING_REMINDER", "PRE_PAYROLL_CROMA_WATCH"] },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  const dunningPlan = evaluateSmartDunningPlan({
    arDocs,
    apDocs,
    companyName: settings?.legalName ?? auth.organization.name,
    payerAccount: settings?.payerAccountNumber ?? undefined,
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

  const origin = req.nextUrl.origin;
  const fundAlerts = evaluateFundClosingReminders({
    funds: fundsWithSpent,
    portalUrlBuilder: (fundId) =>
      `${origin}/rendiciones?token=${createFundPortalToken(fundId, orgId)}`,
  });

  const cromaAlerts = evaluatePrePayrollCromaWatch({ apDocs });

  return NextResponse.json({
    dunningPlan,
    fundAlerts,
    cromaAlerts,
    recentRuns: recentJobs.map((j) => ({
      id: j.id,
      type: j.type,
      status: j.status,
      createdBy: j.createdBy,
      createdAt: j.createdAt,
      completedAt: j.completedAt,
      result: safeJsonParse(j.resultJson, null),
    })),
  });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const action = String(body.action ?? "");
    const now = new Date();
    const origin = req.nextUrl.origin;

    if (action === "RUN_SMART_DUNNING") {
      const targetIds = Array.isArray(body.documentIds)
        ? new Set<string>(body.documentIds.map(String))
        : null;
      const generatePaykuLinks = body.generatePaykuLinks !== false;
      const ignoreRecentGuard = Boolean(body.ignoreRecentGuard);

      const [arDocs, apDocs, settings] = await Promise.all([
        prisma.document.findMany({
          where: { organizationId: orgId, direction: "AR" },
          include: {
            counterparty: true,
            paykuPayments: { orderBy: { createdAt: "desc" }, take: 5 },
          },
          orderBy: { dueDate: "asc" },
        }),
        prisma.document.findMany({
          where: { organizationId: orgId, direction: "AP" },
          include: { counterparty: true },
        }),
        prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
      ]);

      const plan = evaluateSmartDunningPlan({
        arDocs,
        apDocs,
        companyName: settings?.legalName ?? auth.organization.name,
        payerAccount: settings?.payerAccountNumber ?? undefined,
        ignoreRecentGuard,
      });

      const toProcess = plan.candidates.filter(
        (c) => c.eligible && (!targetIds || targetIds.has(c.documentId))
      );

      const dispatched: Array<{
        documentId: string;
        folio: string | null;
        customerName: string;
        amount: number;
        stageLabel: string;
        paykuUrl: string | null;
        paykuCreatedNow: boolean;
        message: string;
      }> = [];

      for (const c of toProcess) {
        let paykuUrl = c.existingPaykuUrl;
        let paykuCreatedNow = false;

        if (!paykuUrl && generatePaykuLinks && isPaykuConfigured()) {
          const orderId = `AR-AUTO-${(c.folio || c.documentId.slice(-6)).replace(/[^a-zA-Z0-9]/g, "")}-${Date.now().toString().slice(-5)}`;
          const created = await createPaykuTransaction({
            email: c.contactEmail || auth.user.email || "cobranza@kairo.cl",
            order: orderId,
            subject: `Factura ${c.folio ? `#${c.folio}` : "S/N"} - ${c.customerName}`,
            amount: c.remainingAmount,
            payment: 99,
            orderExt: c.documentId,
          }).catch(() => ({ ok: false as const, error: "Payku unavailable" }));

          if (created.ok && created.paymentUrl) {
            paykuUrl = created.paymentUrl;
            paykuCreatedNow = true;
            await prisma.paykuPayment.create({
              data: {
                organizationId: orgId,
                documentId: c.documentId,
                kind: "CHECKOUT",
                orderId,
                paykuId: created.transactionId ?? null,
                paymentUrl: created.paymentUrl,
                amount: c.remainingAmount,
                status: "PENDING",
              },
            });
          }
        }

        await prisma.document.update({
          where: { id: c.documentId },
          data: {
            lastReminderAt: now,
            reminderCount: { increment: 1 },
          },
        });

        const finalMessage =
          paykuUrl && !c.suggestedMessage.includes(paykuUrl)
            ? `${c.suggestedMessage}\n\nPaga en línea en 1 clic con Payku: ${paykuUrl}`
            : c.suggestedMessage;

        dispatched.push({
          documentId: c.documentId,
          folio: c.folio,
          customerName: c.customerName,
          amount: c.remainingAmount,
          stageLabel: c.stageLabel,
          paykuUrl,
          paykuCreatedNow,
          message: finalMessage,
        });
      }

      const resultSummary = {
        sentCount: dispatched.length,
        pausedCount: plan.pausedCount,
        pausedByNettingCount: plan.pausedByNettingCount,
        pausedByPromiseCount: plan.pausedByPromiseCount,
        totalAmountTargeted: dispatched.reduce((acc, d) => acc + d.amount, 0),
        paykuLinksCreated: dispatched.filter((d) => d.paykuCreatedNow).length,
      };

      const job = await prisma.backgroundJob.create({
        data: {
          organizationId: orgId,
          type: "SMART_DUNNING",
          status: "COMPLETED",
          payloadJson: JSON.stringify({
            generatePaykuLinks,
            ignoreRecentGuard,
          }),
          resultJson: JSON.stringify(resultSummary),
          attempts: 1,
          startedAt: now,
          completedAt: new Date(),
          createdBy: auth.user.name,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AUTOMATION_SMART_DUNNING_RUN",
        entityType: "AUTOMATION",
        entityId: job.id,
        summary: `Cobranza Automática ejecutada: ${dispatched.length} recordatorio(s) gestionados ($${resultSummary.totalAmountTargeted.toLocaleString("es-CL")}), ${plan.pausedCount} pausado(s) por reglas anti-papelón.`,
      });

      return NextResponse.json({
        ok: true,
        jobId: job.id,
        summary: resultSummary,
        dispatched,
        paused: plan.candidates.filter((c) => !c.eligible),
      });
    }

    if (action === "RUN_FUND_CLOSING_REMINDERS") {
      const rawFunds = await prisma.fund.findMany({
        where: { organizationId: orgId, status: "OPEN" },
        include: { documents: true },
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
        portalUrlBuilder: (fundId) =>
          `${origin}/rendiciones?token=${createFundPortalToken(fundId, orgId)}`,
      });

      const resultSummary = {
        fundsReminded: alerts.length,
        urgentCount: alerts.filter((a) => a.urgent).length,
        totalUnspentAmount: alerts.reduce((acc, a) => acc + a.remainingAmount, 0),
      };

      const job = await prisma.backgroundJob.create({
        data: {
          organizationId: orgId,
          type: "FUND_CLOSING_REMINDER",
          status: "COMPLETED",
          payloadJson: JSON.stringify({}),
          resultJson: JSON.stringify(resultSummary),
          attempts: 1,
          startedAt: now,
          completedAt: new Date(),
          createdBy: auth.user.name,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AUTOMATION_FUND_REMINDERS_RUN",
        entityType: "AUTOMATION",
        entityId: job.id,
        summary: `Recordatorio de cierre de fondos generado para ${alerts.length} fondo(s) abierto(s) con $${resultSummary.totalUnspentAmount.toLocaleString("es-CL")} por rendir.`,
      });

      return NextResponse.json({ ok: true, jobId: job.id, summary: resultSummary, alerts });
    }

    if (action === "RUN_CROMA_WATCH") {
      const apDocs = await prisma.document.findMany({
        where: { organizationId: orgId, direction: "AP" },
        include: { counterparty: true },
      });

      const alerts = evaluatePrePayrollCromaWatch({ apDocs });
      const resultSummary = {
        flaggedSuppliers: alerts.length,
        highRiskCount: alerts.filter((a) => a.severity === "HIGH").length,
        atRiskAmount: alerts.reduce((acc, a) => acc + a.approvedAmount, 0),
      };

      const job = await prisma.backgroundJob.create({
        data: {
          organizationId: orgId,
          type: "PRE_PAYROLL_CROMA_WATCH",
          status: "COMPLETED",
          payloadJson: JSON.stringify({}),
          resultJson: JSON.stringify(resultSummary),
          attempts: 1,
          startedAt: now,
          completedAt: new Date(),
          createdBy: auth.user.name,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AUTOMATION_CROMA_WATCH_RUN",
        entityType: "AUTOMATION",
        entityId: job.id,
        summary: `Control de riesgo pre-nómina ejecutado: ${alerts.length} proveedor(es) con alerta ($${resultSummary.atRiskAmount.toLocaleString("es-CL")}).`,
      });

      return NextResponse.json({ ok: true, jobId: job.id, summary: resultSummary, alerts });
    }

    return NextResponse.json({ error: "Acción de automatización no soportada." }, { status: 400 });
  } catch (error) {
    console.error("POST /api/automations error:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
