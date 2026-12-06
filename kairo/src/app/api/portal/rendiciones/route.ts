import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getSessionFromRequest,
  recordAuditLog,
  verifyFundPortalToken,
} from "@/lib/auth";
import {
  detectDuplicates,
  validateDocumentMath,
  validateRutMod11,
} from "@/lib/deterministic";
import { evaluateReviewerPolicy } from "@/lib/agents";

/**
 * Endpoint seguro para el Portal Móvil de Rendiciones (`/rendiciones`).
 * Acepta:
 * 1) Link firmado con `?token=<HMAC>` (asociado a un Fondo y Organización específicos), O
 * 2) Código de fondo + PIN de acceso (`code` + `pin`), O
 * 3) Sesión autenticada de usuario.
 */
async function resolvePortalAccess(req: NextRequest, body?: { token?: string; fundCode?: string; pin?: string }) {
  const token = body?.token ?? req.nextUrl.searchParams.get("token") ?? undefined;
  if (token) {
    const verified = verifyFundPortalToken(token);
    if (!verified) return { error: "El enlace de rendición es inválido o expiró." };
    const fund = await prisma.fund.findFirst({
      where: { id: verified.fundId, organizationId: verified.organizationId, status: "OPEN" },
      include: { organization: true },
    });
    if (!fund) return { error: "El fondo asociado a este enlace está cerrado o no existe." };
    return { organizationId: verified.organizationId, funds: [fund], accessMode: "TOKEN" as const };
  }

  const fundCode = (body?.fundCode ?? req.nextUrl.searchParams.get("fundCode") ?? "").trim();
  const pin = (body?.pin ?? req.nextUrl.searchParams.get("pin") ?? "").trim();
  if (fundCode && pin) {
    const normalizedCode = fundCode.startsWith("#") ? fundCode : `#${fundCode}`;
    const fund = await prisma.fund.findFirst({
      where: { code: normalizedCode, accessPin: pin, status: "OPEN" },
      include: { organization: true },
    });
    if (!fund) {
      return { error: "Código de fondo o PIN incorrecto (o el fondo está cerrado)." };
    }
    return { organizationId: fund.organizationId, funds: [fund], accessMode: "PIN" as const };
  }

  const session = await getSessionFromRequest(req);
  if (session) {
    const funds = await prisma.fund.findMany({
      where: { organizationId: session.organization.id, status: "OPEN" },
      include: { organization: true },
      orderBy: { createdAt: "desc" },
    });
    return {
      organizationId: session.organization.id,
      funds,
      accessMode: "SESSION" as const,
      workerRut: session.user.rut ?? null,
    };
  }

  return {
    error: "Acceso restringido: ingresa con un enlace firmado de fondo, código + PIN, o inicia sesión.",
  };
}

export async function GET(req: NextRequest) {
  const access = await resolvePortalAccess(req);
  if ("error" in access) {
    return NextResponse.json({ error: access.error, locked: true }, { status: 401 });
  }

  return NextResponse.json({
    locked: false,
    accessMode: access.accessMode,
    workerRut: "workerRut" in access ? access.workerRut : null,
    organizationName: access.funds[0]?.organization?.name ?? "Kairo",
    funds: access.funds.map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name,
      ownerName: f.ownerName,
      status: f.status,
      budgetAmount: f.budgetAmount,
      spentAmount: f.spentAmount,
    })),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const access = await resolvePortalAccess(req, body);
    if ("error" in access) {
      return NextResponse.json({ error: access.error, locked: true }, { status: 401 });
    }

    // Desbloqueo seguro por POST (evita enviar PIN en query string)
    if (body.action === "UNLOCK") {
      return NextResponse.json({
        locked: false,
        accessMode: access.accessMode,
        workerRut: "workerRut" in access ? access.workerRut : null,
        organizationName: access.funds[0]?.organization?.name ?? "Kairo",
        funds: access.funds.map((f) => ({
          id: f.id,
          code: f.code,
          name: f.name,
          ownerName: f.ownerName,
          status: f.status,
          budgetAmount: f.budgetAmount,
          spentAmount: f.spentAmount,
        })),
      });
    }

    const { organizationId } = access;
    const targetFund =
      access.funds.find((f) => f.id === body.fundId) ?? access.funds[0];
    if (!targetFund) {
      return NextResponse.json({ error: "Fondo no autorizado." }, { status: 403 });
    }

    const rutCheck = validateRutMod11(String(body.rut ?? ""));
    if (!rutCheck.valid) {
      return NextResponse.json(
        { error: rutCheck.reason ?? "RUT del comercio inválido." },
        { status: 400 }
      );
    }

    const workerRutCheck = validateRutMod11(String(body.workerRut ?? ""));
    if (!workerRutCheck.valid) {
      return NextResponse.json(
        { error: workerRutCheck.reason ?? "RUT del colaborador inválido." },
        { status: 400 }
      );
    }

    const parsedTotal = Math.round(Number(body.totalAmount ?? 0));
    const parsedNet =
      body.netAmount != null
        ? Math.round(Number(body.netAmount))
        : Math.round(parsedTotal / 1.19);
    const parsedTax =
      body.taxAmount != null
        ? Math.round(Number(body.taxAmount))
        : parsedTotal - parsedNet;
    const mathCheck = validateDocumentMath(parsedNet, parsedTax, parsedTotal);

    let counterparty = await prisma.counterparty.findUnique({
      where: {
        organizationId_rut: { organizationId, rut: rutCheck.formatted },
      },
    });
    if (!counterparty) {
      counterparty = await prisma.counterparty.create({
        data: {
          organizationId,
          rut: rutCheck.formatted,
          name: String(body.supplierName || `Comercio ${rutCheck.formatted}`).trim(),
          isSupplier: true,
        },
      });
    }

    const existingDocs = await prisma.document.findMany({
      where: { organizationId },
      include: { counterparty: true },
    });

    const parsedIssueDate = body.issueDate
      ? new Date(`${String(body.issueDate).slice(0, 10)}T12:00:00Z`)
      : new Date();

    const dupCheck = detectDuplicates(
      {
        counterpartyRut: rutCheck.formatted,
        folio: body.folio ?? null,
        totalAmount: parsedTotal,
        issueDate: parsedIssueDate,
        imageHash: body.imageHash ?? null,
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

    const settings = await prisma.companySettings.findUnique({
      where: { organizationId },
    });

    const reviewer = evaluateReviewerPolicy({
      direction: "EXPENSE",
      docType: body.docType || "BOLETA",
      totalAmount: parsedTotal,
      category: body.category || "Otros Gastos",
      folio: body.folio ?? null,
      issueDate: parsedIssueDate,
      fundCode: targetFund.code,
      mathValid: mathCheck.valid,
      rutValid: rutCheck.valid,
      ocThresholdClp: settings?.ocThresholdClp,
      foodPolicyLimitClp: settings?.foodPolicyLimitClp,
    });

    let status = "APPROVED";
    if (
      dupCheck.status === "EXACT_IMAGE" ||
      dupCheck.status === "EXACT_DATA" ||
      reviewer.decision === "BLOCK"
    ) {
      status = "BLOCKED";
    } else if (dupCheck.status === "PARTIAL" || reviewer.decision === "WARN") {
      status = "REVIEW";
    }

    const doc = await prisma.document.create({
      data: {
        organizationId,
        direction: "EXPENSE",
        source: "PORTAL",
        docType: body.docType || "BOLETA",
        folio: body.folio ? String(body.folio) : null,
        issueDate: parsedIssueDate,
        netAmount: parsedNet,
        taxAmount: parsedTax,
        totalAmount: parsedTotal,
        status,
        duplicateStatus: dupCheck.status,
        imageHash: body.imageHash ?? null,
        category: body.category || "Otros Gastos",
        notes: `Rendido en portal móvil por RUT ${workerRutCheck.formatted}`,
        fundId: targetFund.id,
        costCenterId: targetFund.costCenterId ?? null,
        counterpartyId: counterparty.id,
      },
      include: {
        counterparty: true,
        fund: {
          select: {
            id: true,
            code: true,
            name: true,
            ownerName: true,
            status: true,
            budgetAmount: true,
            spentAmount: true,
          },
        },
      },
    });

    if (body.attachmentRef) {
      await prisma.documentCapture.create({
        data: {
          organizationId,
          provider: "portal-rendiciones",
          channelAccount: workerRutCheck.formatted,
          sourceMessageId: `portal-${doc.id}`,
          mimeType: String(body.mimeType || "application/octet-stream"),
          contentHash: body.imageHash ?? null,
          attachmentRef: String(body.attachmentRef),
          extractedFields: body.extractedFields ? JSON.stringify(body.extractedFields) : null,
          status: "LINKED",
          documentId: doc.id,
        },
      });
    }

    if (status === "APPROVED") {
      await prisma.fund.update({
        where: { id: targetFund.id },
        data: { spentAmount: { increment: parsedTotal } },
      });
    }

    await prisma.agentTrace.create({
      data: {
        documentId: doc.id,
        agentName: "REVIEWER",
        decision: dupCheck.status !== "NONE" ? "BLOCK" : reviewer.decision,
        summary: dupCheck.reason ?? reviewer.summary,
        evidence: reviewer.alerts.length > 0 ? JSON.stringify({ alerts: reviewer.alerts }) : null,
      },
    });

    await recordAuditLog({
      organizationId,
      userName: `Colaborador ${workerRutCheck.formatted}`,
      userRole: "SUBMITTER",
      action: "EXPENSE_SUBMITTED_PORTAL",
      entityType: "DOCUMENT",
      entityId: doc.id,
      summary: `Rendición ${doc.docType} #${doc.folio ?? "S/N"} ($${parsedTotal.toLocaleString("es-CL")}) en ${targetFund.code}.`,
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
