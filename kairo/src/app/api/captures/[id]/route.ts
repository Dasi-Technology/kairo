import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  detectDuplicates,
  validateDocumentMath,
  validateRutMod11,
} from "@/lib/deterministic";
import { evaluateReviewerPolicy } from "@/lib/agents";
import { recordAuditLog, requireAuth } from "@/lib/auth";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const { id } = await context.params;
    const capture = await prisma.documentCapture.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!capture) {
      return NextResponse.json({ error: "Captura no encontrada" }, { status: 404 });
    }

    const body = await req.json();
    const {
      rut,
      supplierName,
      docType = "FACTURA",
      folio,
      totalAmount,
      category = "General",
      notes,
    } = body;

    const rutCheck = validateRutMod11(String(rut ?? ""));
    if (!rutCheck.valid) {
      return NextResponse.json(
        { error: rutCheck.reason ?? "RUT inválido" },
        { status: 400 }
      );
    }

    const parsedTotal = Math.round(Number(totalAmount ?? 0));
    if (parsedTotal <= 0) {
      return NextResponse.json({ error: "Monto total debe ser mayor a 0" }, { status: 400 });
    }
    const parsedNet = Math.round(parsedTotal / 1.19);
    const parsedTax = parsedTotal - parsedNet;
    const mathCheck = validateDocumentMath(parsedNet, parsedTax, parsedTotal);

    let counterparty = await prisma.counterparty.findUnique({
      where: { organizationId_rut: { organizationId: orgId, rut: rutCheck.formatted } },
    });
    if (!counterparty) {
      counterparty = await prisma.counterparty.create({
        data: {
          organizationId: orgId,
          rut: rutCheck.formatted,
          name: String(supplierName || "").trim() || `Proveedor ${rutCheck.formatted}`,
          isSupplier: true,
        },
      });
    }

    const existingDocs = await prisma.document.findMany({
      where: { organizationId: orgId },
      include: { counterparty: true },
    });
    const dupCheck = detectDuplicates(
      {
        counterpartyRut: rutCheck.formatted,
        folio: folio ?? null,
        totalAmount: parsedTotal,
        issueDate: new Date(),
        imageHash: capture.contentHash,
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

    const reviewer = evaluateReviewerPolicy({
      direction: "AP",
      totalAmount: parsedTotal,
      category,
      folio,
      mathValid: mathCheck.valid,
      rutValid: rutCheck.valid,
    });

    const status =
      dupCheck.status === "EXACT_IMAGE" || dupCheck.status === "EXACT_DATA"
        ? "BLOCKED"
        : reviewer.decision === "WARN" || dupCheck.status === "PARTIAL"
        ? "REVIEW"
        : "APPROVED";

    const doc = await prisma.document.create({
      data: {
        organizationId: orgId,
        direction: "AP",
        source: "WHATSAPP",
        docType,
        folio: folio ? String(folio) : null,
        issueDate: new Date(),
        netAmount: parsedNet,
        taxAmount: parsedTax,
        totalAmount: parsedTotal,
        status,
        duplicateStatus: dupCheck.status,
        imageHash: capture.contentHash,
        category,
        notes: notes || "Completado manualmente desde captura de WhatsApp.",
        createdByUserId: auth.user.id,
        counterpartyId: counterparty.id,
      },
      include: { counterparty: true, traces: true, captures: true },
    });

    await prisma.documentCapture.update({
      where: { id },
      data: {
        status: "LINKED",
        documentId: doc.id,
        extractedFields: JSON.stringify({
          tipo_documento: docType,
          rut_emisor: rutCheck.formatted,
          razon_social: counterparty.name,
          folio: folio ?? null,
          monto_total: parsedTotal,
          completado_manual: true,
        }),
      },
    });

    await prisma.agentTrace.create({
      data: {
        documentId: doc.id,
        agentName: "ADMINISTRATOR",
        decision: status === "BLOCKED" ? "BLOCK" : status === "REVIEW" ? "WARN" : "PASS",
        summary: `Captura de WhatsApp completada manualmente por ${auth.user.name} (${counterparty.name} #${folio ?? "S/N"}).`,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "CAPTURE_COMPLETED",
      entityType: "DOCUMENT",
      entityId: doc.id,
      summary: `Captura WhatsApp completada manualmente: ${counterparty.name} #${folio ?? "S/N"}.`,
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
