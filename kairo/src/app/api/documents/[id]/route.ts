import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canUserApproveDocument,
  recordAuditLog,
  requireAuth,
} from "@/lib/auth";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const { id } = await context.params;
  const doc = await prisma.document.findFirst({
    where: { id, organizationId: orgId },
    include: {
      counterparty: true,
      traces: { orderBy: { createdAt: "desc" } },
      fund: true,
      captures: true,
      paykuPayments: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!doc) {
    return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });
  }

  let duplicateOf: {
    id: string;
    folio: string | null;
    issueDate: Date;
    totalAmount: number;
    status: string;
    counterpartyName: string;
    fundCode: string | null;
  } | null = null;

  if (doc.duplicateStatus !== "NONE") {
    const others = await prisma.document.findMany({
      where: {
        organizationId: orgId,
        id: { not: doc.id },
        status: { not: "REJECTED" },
        counterpartyId: doc.counterpartyId,
      },
      include: { counterparty: true, fund: true },
      orderBy: { createdAt: "asc" },
    });
    const original = others.find(
      (other) =>
        (doc.folio && other.folio && other.folio === doc.folio) ||
        (doc.imageHash && other.imageHash && other.imageHash === doc.imageHash) ||
        other.totalAmount === doc.totalAmount
    );
    if (original) {
      duplicateOf = {
        id: original.id,
        folio: original.folio,
        issueDate: original.issueDate,
        totalAmount: original.totalAmount,
        status: original.status,
        counterpartyName: original.counterparty.name,
        fundCode: original.fund?.code ?? null,
      };
    }
  }

  return NextResponse.json({ document: { ...doc, duplicateOf } });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.document.findFirst({
      where: { id, organizationId: orgId },
      include: { counterparty: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });
    }

    // Control RBAC + Segregación de funciones al aprobar/rechazar/bloquear
    if (
      body.status &&
      body.status !== existing.status &&
      ["APPROVED", "REJECTED", "BLOCKED"].includes(String(body.status))
    ) {
      const settings = await prisma.companySettings.findUnique({
        where: { organizationId: orgId },
      });
      const check = canUserApproveDocument({
        role: auth.user.role,
        userId: auth.user.id,
        createdByUserId: existing.createdByUserId,
        enforceSegregation: settings?.enforceSegregation ?? true,
      });
      if (!check.allowed) {
        return NextResponse.json({ error: check.reason }, { status: 403 });
      }
    }

    const data: Record<string, unknown> = {};
    if (body.status) {
      data.status = body.status;
      if (body.status === "APPROVED") {
        data.approvedByUserId = auth.user.id;
      }
    }
    if (body.folio !== undefined) data.folio = body.folio;
    if (body.issueDate !== undefined && body.issueDate) {
      data.issueDate = new Date(`${String(body.issueDate).slice(0, 10)}T12:00:00Z`);
    }
    if (body.dueDate !== undefined) {
      data.dueDate = body.dueDate
        ? new Date(`${String(body.dueDate).slice(0, 10)}T12:00:00Z`)
        : null;
    }
    if (body.netAmount !== undefined) data.netAmount = Number(body.netAmount);
    if (body.taxAmount !== undefined) data.taxAmount = Number(body.taxAmount);
    if (body.totalAmount !== undefined) data.totalAmount = Number(body.totalAmount);
    if (body.category !== undefined) data.category = body.category;
    if (body.costCenterId !== undefined) data.costCenterId = body.costCenterId || null;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.duplicateStatus !== undefined) data.duplicateStatus = body.duplicateStatus;
    if (body.isFactoringCeded !== undefined) data.isFactoringCeded = Boolean(body.isFactoringCeded);
    if (body.factoringEntity !== undefined) data.factoringEntity = body.factoringEntity;
    if (body.factoringRut !== undefined) data.factoringRut = body.factoringRut;
    if (body.factoringBankInfo !== undefined) {
      data.factoringBankInfo =
        body.factoringBankInfo === null
          ? null
          : typeof body.factoringBankInfo === "string"
          ? body.factoringBankInfo
          : JSON.stringify(body.factoringBankInfo);
    }
    if (body.purchaseOrderNumber !== undefined) {
      data.purchaseOrderNumber = body.purchaseOrderNumber || null;
    }

    const updated = await prisma.document.update({
      where: { id },
      data,
      include: { counterparty: true, traces: true, fund: true, captures: true, costCenter: true },
    });

    if (updated.fundId) {
      const approvedFundDocs = await prisma.document.findMany({
        where: {
          organizationId: orgId,
          fundId: updated.fundId,
          status: { in: ["APPROVED", "SCHEDULED", "PAID"] },
          duplicateStatus: "NONE",
        },
      });
      const spent = approvedFundDocs.reduce((acc, d) => acc + d.totalAmount, 0);
      await prisma.fund.update({
        where: { id: updated.fundId },
        data: { spentAmount: spent },
      });
    }

    if (body.auditReason || (body.status && body.status !== existing.status)) {
      const summary = body.auditReason
        ? `Acción de ${auth.user.name}: ${body.auditReason}`
        : `Estado cambiado de ${existing.status} a ${updated.status} por ${auth.user.name}.`;

      await prisma.agentTrace.create({
        data: {
          documentId: id,
          agentName: "ADMINISTRATOR",
          decision:
            updated.status === "APPROVED"
              ? "PASS"
              : updated.status === "REJECTED" || updated.status === "BLOCKED"
              ? "BLOCK"
              : "WARN",
          summary,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action:
          updated.status === "APPROVED"
            ? "DOCUMENT_APPROVED"
            : updated.status === "REJECTED"
            ? "DOCUMENT_REJECTED"
            : "DOCUMENT_UPDATED",
        entityType: "DOCUMENT",
        entityId: id,
        summary: `${existing.counterparty.name} #${updated.folio ?? "S/N"}: ${summary}`,
      });
    }

    return NextResponse.json({ document: updated });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
