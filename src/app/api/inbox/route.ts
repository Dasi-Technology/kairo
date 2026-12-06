import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { calculateNettingOpportunities } from "@/lib/deterministic";
import { requireAuth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const [documents, transactions, traces, memoryRules, counterparties, funds, incompleteCapturesCount, settings] =
    await Promise.all([
      prisma.document.findMany({
        where: { organizationId: orgId },
        include: { counterparty: true, traces: true, fund: true, captures: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.bankTransaction.findMany({
        where: { organizationId: orgId },
        include: { matches: { include: { document: { include: { counterparty: true } } } } },
        orderBy: { date: "desc" },
      }),
      prisma.agentTrace.findMany({
        where: { document: { organizationId: orgId } },
        include: { document: { include: { counterparty: true } } },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.agentMemoryRule.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.counterparty.findMany({ where: { organizationId: orgId } }),
      prisma.fund.findMany({ where: { organizationId: orgId } }),
      prisma.documentCapture.count({
        where: {
          organizationId: orgId,
          status: { in: ["REVIEW", "FAILED"] },
          documentId: null,
        },
      }),
      prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
    ]);

  const rawExceptions = documents.filter(
    (d) =>
      d.status !== "REJECTED" &&
      (d.status === "PENDING" ||
        d.status === "REVIEW" ||
        d.status === "BLOCKED" ||
        d.duplicateStatus !== "NONE")
  );

  const exceptions = rawExceptions.map((doc) => {
    if (doc.duplicateStatus === "NONE") return doc;
    const original = documents.find(
      (other) =>
        other.id !== doc.id &&
        other.status !== "REJECTED" &&
        other.counterpartyId === doc.counterpartyId &&
        ((doc.folio && other.folio && other.folio === doc.folio) ||
          (doc.imageHash && other.imageHash && other.imageHash === doc.imageHash) ||
          other.totalAmount === doc.totalAmount)
    );
    return {
      ...doc,
      duplicateOf: original
        ? {
            id: original.id,
            folio: original.folio,
            issueDate: original.issueDate,
            totalAmount: original.totalAmount,
            status: original.status,
            counterpartyName: original.counterparty.name,
            fundCode: original.fund?.code ?? null,
          }
        : null,
    };
  });

  const openApDocs = documents.filter(
    (d) =>
      d.direction === "AP" &&
      d.status !== "PAID" &&
      d.status !== "REJECTED"
  );

  const approvedApTotal = documents
    .filter((d) => d.direction === "AP" && d.status === "APPROVED")
    .reduce((acc, d) => acc + d.totalAmount, 0);

  const blockedDocs = documents.filter(
    (d) =>
      d.status !== "REJECTED" &&
      (d.status === "BLOCKED" || d.duplicateStatus !== "NONE")
  );
  const blockedRiskTotal = blockedDocs.reduce((acc, d) => acc + d.totalAmount, 0);

  const matchedTxCount = transactions.filter((t) => t.status === "MATCHED").length;
  const autoReconcileRate =
    transactions.length > 0 ? Math.round((matchedTxCount / transactions.length) * 100) : 0;

  const netting = calculateNettingOpportunities(documents);
  const nettingSavings = netting.reduce((acc, n) => acc + n.cashSaved, 0);

  const baseCash = settings?.initialCashBalance ?? 0;
  const ocThresholdClp = settings?.ocThresholdClp ?? 2500000;
  const netFlow = transactions.reduce((acc, t) => acc + t.amount, 0);
  const availableCash = baseCash + netFlow;

  return NextResponse.json({
    kpis: {
      availableCash,
      approvedApTotal,
      openApCount: openApDocs.length,
      blockedRiskTotal,
      blockedCount: blockedDocs.length,
      autoReconcileRate,
      totalTransactions: transactions.length,
      matchedTransactions: matchedTxCount,
      pendingExceptionsCount: exceptions.length,
      incompleteCapturesCount,
      processedCount: Math.max(0, documents.length - exceptions.length),
      suppliersCount: counterparties.length,
      fundsCount: funds.length,
      nettingSavings,
      memoryRulesCount: memoryRules.length,
      ocThresholdClp,
    },
    exceptions,
    traces,
    memoryRules,
    netting,
    recentTransactions: transactions.slice(0, 12),
  });
}
