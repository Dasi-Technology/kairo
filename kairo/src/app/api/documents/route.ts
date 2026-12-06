import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  detectDuplicates,
  validateDocumentMath,
  validateRutMod11,
} from "@/lib/deterministic";
import { evaluateReviewerPolicy } from "@/lib/agents";
import { auditCounterpartyWithCroma, isGenericCompanyName } from "@/lib/croma";
import { createFundPortalToken, recordAuditLog, requireAuth } from "@/lib/auth";
import { formatDocumentStatusLabel } from "@/lib/format";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const direction = req.nextUrl.searchParams.get("direction");
  const where = {
    organizationId: orgId,
    ...(direction ? { direction } : {}),
  };

  const [documents, rawFunds, captures, costCenters] = await Promise.all([
    prisma.document.findMany({
      where,
      include: {
        counterparty: true,
        traces: true,
        fund: true,
        captures: true,
        costCenter: true,
        paykuPayments: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.fund.findMany({
      where: { organizationId: orgId },
      include: {
        costCenter: true,
        documents: { include: { counterparty: true, traces: true, captures: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.documentCapture.findMany({
      where: { organizationId: orgId },
      include: { document: { include: { counterparty: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.costCenter.findMany({
      where: { organizationId: orgId, active: true },
      orderBy: { code: "asc" },
    }),
  ]);

  const canSeeFundSecrets =
    auth.user.role === "ADMIN" ||
    auth.user.role === "TREASURER" ||
    auth.user.role === "APPROVER";
  const origin = req.nextUrl.origin;

  const funds = rawFunds.map((f) => {
    const computedSpent = f.documents
      .filter(
        (d) =>
          (d.status === "APPROVED" || d.status === "SCHEDULED" || d.status === "PAID") &&
          d.duplicateStatus === "NONE"
      )
      .reduce((acc, d) => acc + d.totalAmount, 0);
    return {
      ...f,
      accessPin: canSeeFundSecrets ? f.accessPin : undefined,
      portalUrl: canSeeFundSecrets
        ? `${origin}/rendiciones?token=${createFundPortalToken(f.id, orgId)}`
        : undefined,
      spentAmount: computedSpent,
    };
  });

  const sanitizedDocuments = documents.map((d) => ({
    ...d,
    fund: d.fund
      ? {
          ...d.fund,
          accessPin: canSeeFundSecrets ? d.fund.accessPin : undefined,
        }
      : null,
  }));

  return NextResponse.json({
    documents: sanitizedDocuments,
    funds,
    captures,
    costCenters,
    userRole: auth.user.role,
  });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const {
      direction = "AP",
      source = "WEB_UPLOAD",
      docType = "FACTURA",
      folio,
      issueDate,
      dueDate,
      netAmount,
      taxAmount,
      totalAmount,
      rut,
      supplierName,
      category = "General",
      isFactoringCeded = false,
      factoringEntity = null,
      factoringRut = null,
      factoringBankInfo = null,
      purchaseOrderNumber = null,
      fundId = null,
      costCenterId = null,
      imageHash = null,
      attachmentRef = null,
      mimeType = null,
      extractedFields = null,
      notes = null,
      runLiveCroma = false,
    } = body;

    const rutCheck = validateRutMod11(String(rut ?? ""));
    const formattedRut = rutCheck.formatted;

    const parsedNet = Number(netAmount ?? Math.round(Number(totalAmount ?? 0) / 1.19));
    const parsedTax = Number(taxAmount ?? Number(totalAmount ?? 0) - parsedNet);
    const parsedTotal = Number(totalAmount ?? parsedNet + parsedTax);
    const mathCheck = validateDocumentMath(parsedNet, parsedTax, parsedTotal);

    let counterparty = await prisma.counterparty.findUnique({
      where: { organizationId_rut: { organizationId: orgId, rut: formattedRut } },
    });

    if (!counterparty) {
      counterparty = await prisma.counterparty.create({
        data: {
          organizationId: orgId,
          rut: formattedRut,
          name: supplierName || `Proveedor ${formattedRut}`,
          isSupplier: direction !== "AR",
          isCustomer: direction === "AR",
        },
      });
    }

    const existingDocs = await prisma.document.findMany({
      where: { organizationId: orgId },
      include: { counterparty: true },
    });
    const dupCheck = detectDuplicates(
      {
        counterpartyRut: formattedRut,
        folio: folio ?? null,
        totalAmount: parsedTotal,
        issueDate: issueDate ? new Date(issueDate) : new Date(),
        imageHash,
      },
      existingDocs.map((d) => ({
        id: d.id,
        folio: d.folio,
        totalAmount: d.totalAmount,
        issueDate: d.issueDate,
        imageHash: d.imageHash,
        counterpartyRut: d.counterparty.rut,
      }))
    );

    const [settings, linkedFund] = await Promise.all([
      prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
      fundId
        ? prisma.fund.findFirst({ where: { id: fundId, organizationId: orgId } })
        : Promise.resolve(null),
    ]);

    const parsedIssueDate = issueDate
      ? new Date(`${String(issueDate).slice(0, 10)}T12:00:00Z`)
      : new Date();
    const reviewer = evaluateReviewerPolicy({
      direction,
      docType,
      totalAmount: parsedTotal,
      category,
      folio,
      issueDate: parsedIssueDate,
      fundCode: linkedFund?.code ?? null,
      mathValid: mathCheck.valid,
      rutValid: rutCheck.valid,
      purchaseOrderNumber,
      ocThresholdClp: settings?.ocThresholdClp,
      foodPolicyLimitClp: settings?.foodPolicyLimitClp,
    });

    let cromaRiskLevel = counterparty.cromaRiskLevel;
    let cromaSummary = "Antecedentes oficiales del proveedor verificados previamente.";
    if (runLiveCroma || !counterparty.cromaCheckedAt) {
      const report = await auditCounterpartyWithCroma(formattedRut, counterparty.name);
      cromaRiskLevel = report.riskLevel;
      cromaSummary = report.riskSummary;
      const shouldUpdateName =
        isGenericCompanyName(counterparty.name) && !isGenericCompanyName(report.resolvedName);
      counterparty = await prisma.counterparty.update({
        where: { id: counterparty.id },
        data: {
          ...(shouldUpdateName ? { name: report.resolvedName } : {}),
          cromaRiskLevel: report.riskLevel,
          cromaReportJson: JSON.stringify(report),
          cromaCheckedAt: new Date(),
        },
      });
    }

    let status = "APPROVED";
    if (
      isFactoringCeded ||
      dupCheck.status === "EXACT_IMAGE" ||
      dupCheck.status === "EXACT_DATA" ||
      cromaRiskLevel === "HIGH" ||
      reviewer.decision === "BLOCK"
    ) {
      status = "BLOCKED";
    } else if (
      dupCheck.status === "PARTIAL" ||
      reviewer.decision === "WARN" ||
      cromaRiskLevel === "MEDIUM" ||
      (auth.user.role === "SUBMITTER" && direction === "AP") ||
      (direction === "AP" &&
        (settings?.enforceSegregation ?? true) &&
        auth.user.role !== "ADMIN")
    ) {
      status = "REVIEW";
    }

    const doc = await prisma.document.create({
      data: {
        organizationId: orgId,
        direction,
        source,
        docType,
        folio: folio ? String(folio) : null,
        issueDate: parsedIssueDate,
        dueDate: dueDate ? new Date(`${String(dueDate).slice(0, 10)}T12:00:00Z`) : null,
        netAmount: parsedNet,
        taxAmount: parsedTax,
        totalAmount: parsedTotal,
        status,
        isFactoringCeded: Boolean(isFactoringCeded),
        factoringEntity: factoringEntity || null,
        factoringRut: factoringRut || null,
        factoringBankInfo: factoringBankInfo
          ? typeof factoringBankInfo === "string"
            ? factoringBankInfo
            : JSON.stringify(factoringBankInfo)
          : null,
        purchaseOrderNumber: purchaseOrderNumber ? String(purchaseOrderNumber).trim() : null,
        duplicateStatus: dupCheck.status,
        imageHash,
        category,
        notes,
        createdByUserId: auth.user.id,
        approvedByUserId: status === "APPROVED" ? auth.user.id : null,
        fundId: linkedFund?.id ?? null,
        costCenterId: costCenterId || linkedFund?.costCenterId || null,
        counterpartyId: counterparty.id,
      },
      include: { counterparty: true },
    });

    if (attachmentRef) {
      await prisma.documentCapture.create({
        data: {
          organizationId: orgId,
          provider: "web-upload",
          channelAccount: auth.user.email,
          sourceMessageId: `web-${doc.id}`,
          mimeType: String(mimeType || "application/octet-stream"),
          contentHash: imageHash || null,
          attachmentRef: String(attachmentRef),
          extractedFields: extractedFields
            ? typeof extractedFields === "string"
              ? extractedFields
              : JSON.stringify(extractedFields)
            : null,
          status: "LINKED",
          documentId: doc.id,
        },
      });
    }

    if (linkedFund && status === "APPROVED") {
      await prisma.fund.update({
        where: { id: linkedFund.id },
        data: { spentAmount: { increment: parsedTotal } },
      });
    }

    await prisma.agentTrace.createMany({
      data: [
        {
          documentId: doc.id,
          agentName: "REVIEWER",
          decision: dupCheck.status !== "NONE" ? "BLOCK" : reviewer.decision,
          summary: dupCheck.reason ?? reviewer.summary,
          evidence:
            reviewer.alerts.length > 0 ? JSON.stringify({ alerts: reviewer.alerts }) : null,
        },
        {
          documentId: doc.id,
          agentName: "AUDITOR",
          decision:
            isFactoringCeded || cromaRiskLevel === "HIGH"
              ? "BLOCK"
              : cromaRiskLevel === "MEDIUM"
              ? "WARN"
              : "PASS",
          summary: isFactoringCeded
            ? `Factura cedida a Factoring (${factoringEntity ?? "Tercero"}) según Ley 19.983. Bloqueado pago directo.`
            : cromaSummary,
        },
      ],
    });

    const dirLabel =
      doc.direction === "AR"
        ? "Venta"
        : doc.direction === "EXPENSE"
        ? "Rendición"
        : "Compra";
    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "DOCUMENT_CREATED",
      entityType: "DOCUMENT",
      entityId: doc.id,
      summary: `${dirLabel} #${doc.folio ?? "S/N"} de ${counterparty.name} ($${parsedTotal.toLocaleString("es-CL")}) · ${formatDocumentStatusLabel(status)}.`,
    });

    const fullDoc = await prisma.document.findUnique({
      where: { id: doc.id },
      include: { counterparty: true, traces: true, fund: true, costCenter: true },
    });

    const canSeeFundSecrets =
      auth.user.role === "ADMIN" ||
      auth.user.role === "TREASURER" ||
      auth.user.role === "APPROVER";

    const sanitizedDoc = fullDoc
      ? {
          ...fullDoc,
          fund: fullDoc.fund
            ? {
                ...fullDoc.fund,
                accessPin: canSeeFundSecrets ? fullDoc.fund.accessPin : undefined,
              }
            : null,
        }
      : null;

    return NextResponse.json({ document: sanitizedDoc }, { status: 201 });
  } catch (error) {
    console.error("POST /api/documents error:", error);
    return NextResponse.json(
      { error: "Error creando documento", details: String(error) },
      { status: 500 }
    );
  }
}
