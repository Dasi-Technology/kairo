import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  detectDuplicates,
  validateDocumentMath,
  validateRutMod11,
} from "@/lib/deterministic";
import { evaluateReviewerPolicy } from "@/lib/agents";
import { auditCounterpartyWithCroma } from "@/lib/croma";
import {
  getSessionFromRequest,
  recordAuditLog,
  verifyWebhookSecret,
} from "@/lib/auth";
import { formatDocumentStatusLabel } from "@/lib/format";

/**
 * Webhook idempotente autenticado compartido entre el worker local (x-kairo-webhook-secret)
 * y el Simulador UI de WhatsApp (sesión autenticada).
 */
export async function POST(req: NextRequest) {
  try {
    const isWorkerAuth = verifyWebhookSecret(req);
    const session = isWorkerAuth ? null : await getSessionFromRequest(req);

    if (!isWorkerAuth && !session) {
      return NextResponse.json(
        { error: "Webhook no autorizado. Falta x-kairo-webhook-secret o sesión válida." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const {
      provider = "whatsapp-web.js",
      channelAccount = "+569-KAIRO-BOT",
      sourceMessageId,
      mimeType = "application/pdf",
      contentHash = null,
      attachmentRef = null,
      fundCode = null,
      extractedFields = {},
      organizationSlug,
    } = body;

    // Resolver organización (desde sesión o desde organizationSlug/default en worker)
    let organizationId = session?.organization.id ?? null;
    if (!organizationId) {
      const org = organizationSlug
        ? await prisma.organization.findUnique({ where: { slug: String(organizationSlug) } })
        : await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
      if (!org) {
        return NextResponse.json({ error: "Organización no encontrada." }, { status: 404 });
      }
      organizationId = org.id;
    }

    if (!sourceMessageId) {
      return NextResponse.json(
        { error: "sourceMessageId es obligatorio para idempotencia" },
        { status: 400 }
      );
    }

    const existingCapture = await prisma.documentCapture.findUnique({
      where: {
        provider_channelAccount_sourceMessageId: {
          provider,
          channelAccount,
          sourceMessageId,
        },
      },
      include: { document: { include: { counterparty: true } } },
    });

    if (existingCapture) {
      return NextResponse.json({
        idempotentReplay: true,
        capture: existingCapture,
        document: existingCapture.document,
      });
    }

    const rawRut = extractedFields.rut_emisor ?? "";
    const rutCheck = validateRutMod11(String(rawRut));
    const totalAmount = Number(extractedFields.monto_total ?? 0);
    const netAmount =
      extractedFields.monto_neto != null
        ? Number(extractedFields.monto_neto)
        : Math.round(totalAmount / 1.19);
    const taxAmount =
      extractedFields.iva != null ? Number(extractedFields.iva) : totalAmount - netAmount;
    const mathCheck = validateDocumentMath(netAmount, taxAmount, totalAmount);

    const missingRequired = !rawRut || !totalAmount || totalAmount <= 0;

    let document = null;
    let captureStatus = "REVIEW";

    if (!missingRequired) {
      const formattedRut = rutCheck.valid ? rutCheck.formatted : String(rawRut);
      let counterparty = await prisma.counterparty.findUnique({
        where: { organizationId_rut: { organizationId, rut: formattedRut } },
      });
      if (!counterparty) {
        counterparty = await prisma.counterparty.create({
          data: {
            organizationId,
            rut: formattedRut,
            name: extractedFields.razon_social || `Proveedor ${formattedRut}`,
            isSupplier: true,
          },
        });
      }

      let cromaSummary = "Antecedentes del proveedor ya verificados previamente.";
      let cromaRiskLevel = counterparty.cromaRiskLevel;
      if (rutCheck.valid && !counterparty.cromaCheckedAt) {
        try {
          const report = await auditCounterpartyWithCroma(formattedRut, counterparty.name);
          cromaRiskLevel = report.riskLevel;
          cromaSummary = report.riskSummary;
          counterparty = await prisma.counterparty.update({
            where: { id: counterparty.id },
            data: {
              name:
                report.resolvedName && !report.resolvedName.startsWith("Empresa ")
                  ? report.resolvedName
                  : counterparty.name,
              cromaRiskLevel: report.riskLevel,
              cromaReportJson: JSON.stringify(report),
              cromaCheckedAt: new Date(),
            },
          });
        } catch {
          cromaSummary = "No fue posible verificar antecedentes en este momento; revisable desde Proveedores.";
        }
      }

      const existingDocs = await prisma.document.findMany({
        where: { organizationId },
        include: { counterparty: true },
      });
      const dupCheck = detectDuplicates(
        {
          counterpartyRut: formattedRut,
          folio: extractedFields.folio ?? null,
          totalAmount,
          issueDate: extractedFields.fecha ? new Date(extractedFields.fecha) : new Date(),
          imageHash: contentHash,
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

      let fund = null;
      if (fundCode) {
        fund = await prisma.fund.findUnique({
          where: { organizationId_code: { organizationId, code: fundCode } },
        });
      }

      const direction = fund ? "EXPENSE" : "AP";
      const category = fund ? "Rendición Terreno" : "Compras WhatsApp";
      const parsedIssueDate = extractedFields.fecha
        ? new Date(extractedFields.fecha)
        : new Date();
      const docType = extractedFields.tipo_documento || "FACTURA";
      const reviewer = evaluateReviewerPolicy({
        direction,
        docType,
        totalAmount,
        category,
        folio: extractedFields.folio,
        issueDate: parsedIssueDate,
        fundCode: fund?.code ?? null,
        mathValid: mathCheck.valid,
        rutValid: rutCheck.valid,
      });

      const docStatus =
        dupCheck.status === "EXACT_IMAGE" ||
        dupCheck.status === "EXACT_DATA" ||
        reviewer.decision === "BLOCK" ||
        cromaRiskLevel === "HIGH"
          ? "BLOCKED"
          : dupCheck.status === "PARTIAL" ||
            reviewer.decision === "WARN" ||
            cromaRiskLevel === "MEDIUM" ||
            !extractedFields.folio
          ? "REVIEW"
          : "APPROVED";

      const noteParts: string[] = [];
      if (extractedFields.referencia_oc) {
        noteParts.push(`Ref: ${extractedFields.referencia_oc}`);
      }
      if (extractedFields.tiene_timbre_sii) {
        noteParts.push(
          extractedFields.resolucion_sii
            ? `Timbre SII (${extractedFields.resolucion_sii})`
            : "Timbre Electrónico SII presente"
        );
      }

      document = await prisma.document.create({
        data: {
          organizationId,
          direction,
          source: "WHATSAPP",
          docType,
          folio: extractedFields.folio ? String(extractedFields.folio) : null,
          issueDate: parsedIssueDate,
          netAmount,
          taxAmount,
          totalAmount,
          status: docStatus,
          duplicateStatus: dupCheck.status,
          imageHash: contentHash,
          category,
          notes: noteParts.length > 0 ? noteParts.join(" · ") : null,
          fundId: fund?.id ?? null,
          costCenterId: fund?.costCenterId ?? null,
          createdByUserId: session?.user.id ?? null,
          counterpartyId: counterparty.id,
        },
        include: { counterparty: true },
      });

      await prisma.agentTrace.createMany({
        data: [
          {
            documentId: document.id,
            agentName: "REVIEWER",
            decision: dupCheck.status !== "NONE" ? "BLOCK" : reviewer.decision,
            summary:
              dupCheck.reason ??
              `Recibido por WhatsApp: ${reviewer.summary}${
                noteParts.length > 0 ? ` (${noteParts.join(" · ")})` : ""
              }`,
            evidence:
              reviewer.alerts.length > 0
                ? JSON.stringify({ alerts: reviewer.alerts })
                : null,
          },
          {
            documentId: document.id,
            agentName: "AUDITOR",
            decision:
              cromaRiskLevel === "HIGH"
                ? "BLOCK"
                : cromaRiskLevel === "MEDIUM"
                ? "WARN"
                : "PASS",
            summary: cromaSummary,
          },
        ],
      });

      await recordAuditLog({
        organizationId,
        userId: session?.user.id ?? null,
        userName: session?.user.name ?? "Canal WhatsApp",
        userRole: session?.user.role ?? "SYSTEM",
        action: "WHATSAPP_INGESTED",
        entityType: "DOCUMENT",
        entityId: document.id,
        summary: `Documento #${document.folio ?? "S/N"} de ${counterparty.name} recibido vía WhatsApp · ${formatDocumentStatusLabel(docStatus)}.`,
      });

      captureStatus = "LINKED";
    }

    const capture = await prisma.documentCapture.create({
      data: {
        organizationId,
        provider,
        channelAccount,
        sourceMessageId,
        mimeType,
        contentHash,
        attachmentRef,
        extractedFields: JSON.stringify(extractedFields),
        status: captureStatus,
        documentId: document?.id ?? null,
      },
      include: { document: { include: { counterparty: true } } },
    });

    return NextResponse.json(
      { idempotentReplay: false, capture, document },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
