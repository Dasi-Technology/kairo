import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import { createPaykuTransaction, isPaykuConfigured } from "@/lib/payku";
import { buildCollectionReminderText } from "@/lib/receivables";

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;

  if (!isPaykuConfigured()) {
    return NextResponse.json(
      { error: "Los links de pago online Payku no están habilitados en esta cuenta." },
      { status: 500 }
    );
  }

  const orgId = auth.organization.id;

  try {
    const body = (await req.json()) as {
      documentId?: string;
      amount?: number;
      email?: string;
      paymentMethod?: number;
    };

    if (!body.documentId) {
      return NextResponse.json({ error: "documentId es obligatorio." }, { status: 400 });
    }

    const doc = await prisma.document.findFirst({
      where: { id: body.documentId, organizationId: orgId, direction: "AR" },
      include: { counterparty: true },
    });

    if (!doc) {
      return NextResponse.json(
        { error: "Factura por cobrar no encontrada en tu organización." },
        { status: 404 }
      );
    }

    const remaining = Math.max(0, doc.totalAmount - doc.paidAmount);
    if (remaining <= 0 || doc.status === "PAID") {
      return NextResponse.json(
        { error: "Esta factura ya se encuentra pagada en su totalidad." },
        { status: 400 }
      );
    }

    const chargeAmount =
      body.amount && Number(body.amount) > 0
        ? Math.min(remaining, Math.round(Number(body.amount)))
        : remaining;

    const email =
      body.email?.trim() ||
      doc.counterparty.contactEmail?.trim() ||
      auth.user.email ||
      "cobranza@kairo.cl";

    const orderId = `AR-${(doc.folio || doc.id.slice(-6)).replace(/[^a-zA-Z0-9]/g, "")}-${Date.now().toString().slice(-6)}`;
    const subject = `Factura ${doc.folio ? `#${doc.folio}` : "S/N"} - ${doc.counterparty.name}`;
    const paymentMethod = Number(body.paymentMethod ?? 99);

    const created = await createPaykuTransaction({
      email,
      order: orderId,
      subject,
      amount: chargeAmount,
      payment: paymentMethod,
      orderExt: doc.id,
    });

    if (!created.ok) {
      return NextResponse.json(
        { error: created.error, raw: created.raw },
        { status: 502 }
      );
    }

    const payment = await prisma.paykuPayment.create({
      data: {
        organizationId: orgId,
        documentId: doc.id,
        kind: "CHECKOUT",
        orderId,
        paykuId: created.transactionId,
        paymentUrl: created.paymentUrl,
        amount: chargeAmount,
        currency: "CLP",
        status: "PENDING",
        beneficiaryName: doc.counterparty.name,
        beneficiaryRut: doc.counterparty.rut,
        paymentMethod,
        rawResponseJson: JSON.stringify(created.raw),
        createdByUserId: auth.user.id,
      },
    });

    const settings = await prisma.companySettings.findUnique({
      where: { organizationId: orgId },
    });
    const due = doc.dueDate ?? doc.issueDate;
    const daysOverdue = Math.max(0, Math.floor((Date.now() - due.getTime()) / 86400000));

    const baseReminder = buildCollectionReminderText({
      companyName: settings?.legalName ?? auth.organization.name,
      customerName: doc.counterparty.name,
      folio: doc.folio,
      amount: chargeAmount,
      dueDate: doc.dueDate,
      daysOverdue,
      payerAccount: settings?.payerAccountNumber,
    });

    const reminderWithLink = `${baseReminder}\n\n🔗 Pagar online en 1 clic (Webpay / Transferencia vía Payku):\n${created.paymentUrl}`;

    await prisma.agentTrace.create({
      data: {
        documentId: doc.id,
        agentName: "ADMINISTRATOR",
        decision: "PASS",
        summary: `Link de cobro Payku generado (${created.transactionId}) por $${chargeAmount.toLocaleString("es-CL")} por ${auth.user.name}.`,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "PAYKU_CHECKOUT_CREATED",
      entityType: "DOCUMENT",
      entityId: doc.id,
      summary: `Link de cobro Payku generado para ${doc.counterparty.name} #${doc.folio ?? "S/N"} por $${chargeAmount.toLocaleString("es-CL")}.`,
      metadata: {
        orderId,
        paykuId: created.transactionId,
        paymentUrl: created.paymentUrl,
        amount: chargeAmount,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        payment,
        paymentUrl: created.paymentUrl,
        reminderMessage: reminderWithLink,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
