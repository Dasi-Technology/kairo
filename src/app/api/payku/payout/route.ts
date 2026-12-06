import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import { resolvePayrollTarget, validateRutMod11 } from "@/lib/deterministic";
import {
  createPaykuWalletPayout,
  isPaykuConfigured,
  toPaykuAccountType,
  toPaykuSbifCode,
} from "@/lib/payku";

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER"],
  });
  if (errorResponse) return errorResponse;

  if (!isPaykuConfigured()) {
    return NextResponse.json(
      { error: "La dispersión directa vía Payku no está habilitada en esta cuenta." },
      { status: 500 }
    );
  }

  const orgId = auth.organization.id;

  try {
    const body = (await req.json()) as {
      documentIds?: string[];
    };

    const ids = Array.isArray(body.documentIds)
      ? body.documentIds.filter(Boolean)
      : [];

    if (ids.length === 0) {
      return NextResponse.json(
        { error: "Selecciona al menos una factura aprobada para pagar vía Payku." },
        { status: 400 }
      );
    }

    const docs = await prisma.document.findMany({
      where: {
        organizationId: orgId,
        id: { in: ids },
        direction: "AP",
        duplicateStatus: "NONE",
        status: { in: ["APPROVED", "SCHEDULED"] },
      },
      include: { counterparty: true },
    });

    if (docs.length === 0) {
      return NextResponse.json(
        {
          error:
            "Ninguno de los documentos seleccionados está elegible (deben ser facturas aprobadas o en nómina y sin duplicados).",
        },
        { status: 422 }
      );
    }

    const results: Array<{
      documentId: string;
      folio: string | null;
      supplier: string;
      beneficiary: string;
      amount: number;
      ok: boolean;
      orderId?: string;
      paykuId?: string;
      error?: string;
    }> = [];

    for (const doc of docs) {
      const target = resolvePayrollTarget(doc);
      const rutCheck = validateRutMod11(target.beneficiaryRut);
      const remaining = Math.max(0, doc.totalAmount - doc.paidAmount);
      const amountToPay = remaining;

      if (!rutCheck.valid) {
        results.push({
          documentId: doc.id,
          folio: doc.folio,
          supplier: doc.counterparty.name,
          beneficiary: target.beneficiaryName,
          amount: amountToPay,
          ok: false,
          error: `RUT beneficiario inválido (${target.beneficiaryRut}).`,
        });
        continue;
      }

      if (
        !target.bank ||
        target.bank === "SIN_BANCO" ||
        !target.accountNumber ||
        target.accountNumber === "SIN_CUENTA"
      ) {
        results.push({
          documentId: doc.id,
          folio: doc.folio,
          supplier: doc.counterparty.name,
          beneficiary: target.beneficiaryName,
          amount: amountToPay,
          ok: false,
          error: `Faltan datos bancarios para ${target.beneficiaryName}.`,
        });
        continue;
      }

      if (amountToPay <= 0) {
        results.push({
          documentId: doc.id,
          folio: doc.folio,
          supplier: doc.counterparty.name,
          beneficiary: target.beneficiaryName,
          amount: amountToPay,
          ok: false,
          error: "El saldo pendiente es $0.",
        });
        continue;
      }

      const sbif = toPaykuSbifCode(target.bank);
      const accountType = toPaykuAccountType(target.accountType);
      const orderId = `AP-${(doc.folio || doc.id.slice(-6)).replace(/[^a-zA-Z0-9]/g, "")}-${Date.now().toString().slice(-6)}`;
      const email =
        doc.counterparty.contactEmail?.trim() || auth.user.email || "pagos@kairo.cl";
      const phone = doc.counterparty.contactPhone?.trim() || "912345678";

      const payoutRes = await createPaykuWalletPayout({
        email,
        phone,
        subject: `Pago Factura ${doc.folio ? `#${doc.folio}` : "S/N"} - ${target.beneficiaryName}`,
        order: orderId,
        amount: amountToPay,
        accountBankName: target.beneficiaryName,
        accountBankRut: target.beneficiaryRut,
        accountBankSbif: sbif,
        accountBankType: accountType,
        accountBankNum: target.accountNumber,
      });

      if (!payoutRes.ok) {
        await prisma.paykuPayment.create({
          data: {
            organizationId: orgId,
            documentId: doc.id,
            kind: "PAYOUT",
            orderId,
            amount: amountToPay,
            currency: "CLP",
            status: "FAILED",
            beneficiaryName: target.beneficiaryName,
            beneficiaryRut: target.beneficiaryRut,
            errorMessage: payoutRes.error,
            rawResponseJson: JSON.stringify(payoutRes.raw),
            createdByUserId: auth.user.id,
          },
        });
        results.push({
          documentId: doc.id,
          folio: doc.folio,
          supplier: doc.counterparty.name,
          beneficiary: target.beneficiaryName,
          amount: amountToPay,
          ok: false,
          orderId,
          error: payoutRes.error,
        });
        continue;
      }

      await prisma.paykuPayment.create({
        data: {
          organizationId: orgId,
          documentId: doc.id,
          kind: "PAYOUT",
          orderId,
          paykuId: payoutRes.payoutId,
          amount: amountToPay,
          currency: "CLP",
          status: "PENDING",
          beneficiaryName: target.beneficiaryName,
          beneficiaryRut: target.beneficiaryRut,
          rawResponseJson: JSON.stringify(payoutRes.raw),
          createdByUserId: auth.user.id,
        },
      });

      if (doc.status === "APPROVED") {
        await prisma.document.update({
          where: { id: doc.id },
          data: { status: "SCHEDULED" },
        });
      }

      await prisma.agentTrace.create({
        data: {
          documentId: doc.id,
          agentName: "ADMINISTRATOR",
          decision: "PASS",
          summary: `Pago enviado desde Payku Wallet (${payoutRes.payoutId}) por $${amountToPay.toLocaleString("es-CL")} hacia ${target.beneficiaryName} (${target.bank}) por ${auth.user.name}.`,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "PAYKU_PAYOUT_EXECUTED",
        entityType: "DOCUMENT",
        entityId: doc.id,
        summary: `Pago vía Payku enviado a ${target.beneficiaryName} (Fact. #${doc.folio ?? "S/N"}) por $${amountToPay.toLocaleString("es-CL")}.`,
        metadata: {
          orderId,
          paykuId: payoutRes.payoutId,
          amount: amountToPay,
          bank: target.bank,
          sbif,
          factoringCeded: doc.isFactoringCeded,
        },
      });

      results.push({
        documentId: doc.id,
        folio: doc.folio,
        supplier: doc.counterparty.name,
        beneficiary: target.beneficiaryName,
        amount: amountToPay,
        ok: true,
        orderId,
        paykuId: payoutRes.payoutId,
      });
    }

    const succeeded = results.filter((r) => r.ok).length;
    const failed = results.length - succeeded;

    return NextResponse.json({
      ok: succeeded > 0,
      succeeded,
      failed,
      results,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
