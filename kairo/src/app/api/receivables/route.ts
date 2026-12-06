import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import {
  buildCollectionReminderText,
  computeReceivablesSummary,
} from "@/lib/receivables";
import { validateRutMod11 } from "@/lib/deterministic";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const [arDocs, customers, costCenters, settings] = await Promise.all([
    prisma.document.findMany({
      where: {
        organizationId: orgId,
        direction: "AR",
        docType: { not: "INGRESO_BANCARIO" },
      },
      include: {
        counterparty: true,
        costCenter: true,
        paykuPayments: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    }),
    prisma.counterparty.findMany({
      where: { organizationId: orgId, isCustomer: true },
      orderBy: { name: "asc" },
    }),
    prisma.costCenter.findMany({
      where: { organizationId: orgId, active: true },
      orderBy: { code: "asc" },
    }),
    prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
  ]);

  const summary = computeReceivablesSummary(arDocs);

  return NextResponse.json({
    summary,
    customers,
    costCenters,
    companyName: settings?.legalName ?? auth.organization.name,
    payerAccount: settings?.payerAccountNumber ?? "",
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
    const { action } = body;

    if (action === "CREATE_INVOICE") {
      const rutCheck = validateRutMod11(String(body.rut ?? ""));
      if (!rutCheck.valid) {
        return NextResponse.json(
          { error: rutCheck.reason ?? "RUT del cliente inválido." },
          { status: 400 }
        );
      }

      const totalAmount = Math.round(Number(body.totalAmount ?? 0));
      if (totalAmount <= 0) {
        return NextResponse.json(
          { error: "El monto total debe ser mayor a $0." },
          { status: 400 }
        );
      }
      const netAmount = Math.round(totalAmount / 1.19);
      const taxAmount = totalAmount - netAmount;

      const customer = await prisma.counterparty.upsert({
        where: { organizationId_rut: { organizationId: orgId, rut: rutCheck.formatted } },
        update: {
          isCustomer: true,
          ...(body.customerName?.trim() ? { name: body.customerName.trim() } : {}),
          ...(body.contactEmail?.trim() ? { contactEmail: body.contactEmail.trim() } : {}),
          ...(body.contactPhone?.trim() ? { contactPhone: body.contactPhone.trim() } : {}),
        },
        create: {
          organizationId: orgId,
          rut: rutCheck.formatted,
          name: String(body.customerName || `Cliente ${rutCheck.formatted}`).trim(),
          contactEmail: body.contactEmail?.trim() || null,
          contactPhone: body.contactPhone?.trim() || null,
          isSupplier: false,
          isCustomer: true,
        },
      });

      const issueDate = body.issueDate
        ? new Date(`${String(body.issueDate).slice(0, 10)}T12:00:00Z`)
        : new Date();
      const dueDate = body.dueDate
        ? new Date(`${String(body.dueDate).slice(0, 10)}T12:00:00Z`)
        : new Date(issueDate.getTime() + 30 * 86400000);

      const doc = await prisma.document.create({
        data: {
          organizationId: orgId,
          direction: "AR",
          source: "WEB_UPLOAD",
          docType: "FACTURA",
          folio: body.folio ? String(body.folio).trim() : null,
          issueDate,
          dueDate,
          netAmount,
          taxAmount,
          totalAmount,
          status: "APPROVED",
          category: body.category?.trim() || "Ventas y Servicios",
          costCenterId: body.costCenterId || null,
          createdByUserId: auth.user.id,
          counterpartyId: customer.id,
        },
        include: { counterparty: true },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AR_INVOICE_CREATED",
        entityType: "DOCUMENT",
        entityId: doc.id,
        summary: `Factura de venta #${doc.folio ?? "S/N"} a ${customer.name} por $${totalAmount.toLocaleString("es-CL")}.`,
      });

      return NextResponse.json({ document: doc }, { status: 201 });
    }

    if (action === "SEND_REMINDER") {
      const doc = await prisma.document.findFirst({
        where: { id: String(body.documentId), organizationId: orgId, direction: "AR" },
        include: {
          counterparty: true,
          paykuPayments: {
            where: { kind: "CHECKOUT", status: "PENDING" },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      });
      if (!doc) {
        return NextResponse.json({ error: "Factura por cobrar no encontrada." }, { status: 404 });
      }

      const settings = await prisma.companySettings.findUnique({
        where: { organizationId: orgId },
      });
      const remaining = Math.max(0, doc.totalAmount - doc.paidAmount);
      const due = doc.dueDate ?? doc.issueDate;
      const daysOverdue = Math.max(
        0,
        Math.floor((Date.now() - due.getTime()) / 86400000)
      );

      const baseMessage = buildCollectionReminderText({
        companyName: settings?.legalName ?? auth.organization.name,
        customerName: doc.counterparty.name,
        folio: doc.folio,
        amount: remaining,
        dueDate: doc.dueDate,
        daysOverdue,
        payerAccount: settings?.payerAccountNumber,
      });
      const activePaykuUrl = doc.paykuPayments[0]?.paymentUrl;
      const message = activePaykuUrl
        ? `${baseMessage}\n\n🔗 Link de pago online (Webpay / Transferencia vía Payku):\n${activePaykuUrl}`
        : baseMessage;

      const updated = await prisma.document.update({
        where: { id: doc.id },
        data: {
          lastReminderAt: new Date(),
          reminderCount: { increment: 1 },
        },
        include: { counterparty: true },
      });

      await prisma.agentTrace.create({
        data: {
          documentId: doc.id,
          agentName: "ADMINISTRATOR",
          decision: "PASS",
          summary: `Recordatorio de cobranza #${updated.reminderCount} registrado por ${auth.user.name} para ${doc.counterparty.name}.`,
        },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AR_REMINDER_SENT",
        entityType: "DOCUMENT",
        entityId: doc.id,
        summary: `Recordatorio de cobranza #${updated.reminderCount} generado para ${doc.counterparty.name} (Fact. #${doc.folio ?? "S/N"}).`,
      });

      return NextResponse.json({ ok: true, document: updated, message });
    }

    if (action === "PROMISE_TO_PAY") {
      const { documentId, promisedPayDate, notes } = body as {
        documentId: string;
        promisedPayDate: string;
        notes?: string;
      };
      const doc = await prisma.document.findFirst({
        where: { id: documentId, organizationId: orgId, direction: "AR" },
        include: { counterparty: true },
      });
      if (!doc) {
        return NextResponse.json({ error: "Factura no encontrada." }, { status: 404 });
      }
      if (!promisedPayDate) {
        return NextResponse.json({ error: "Fecha comprometida obligatoria." }, { status: 400 });
      }

      const updated = await prisma.document.update({
        where: { id: doc.id },
        data: {
          status: "PROMISED_TO_PAY",
          promisedPayDate: new Date(`${promisedPayDate.slice(0, 10)}T12:00:00Z`),
          collectionNotes: notes?.trim() || doc.collectionNotes,
        },
        include: { counterparty: true },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AR_PROMISE_RECORDED",
        entityType: "DOCUMENT",
        entityId: doc.id,
        summary: `Promesa de pago registrada para ${doc.counterparty.name} #${doc.folio ?? "S/N"} al ${promisedPayDate.slice(0, 10)}.`,
      });

      return NextResponse.json({ ok: true, document: updated });
    }

    if (action === "REGISTER_PAYMENT") {
      const { documentId, amount, notes } = body as {
        documentId: string;
        amount: number;
        notes?: string;
      };
      const doc = await prisma.document.findFirst({
        where: { id: documentId, organizationId: orgId, direction: "AR" },
        include: { counterparty: true },
      });
      if (!doc) {
        return NextResponse.json({ error: "Factura no encontrada." }, { status: 404 });
      }

      const remaining = Math.max(0, doc.totalAmount - doc.paidAmount);
      const payment = Math.min(remaining, Math.max(0, Math.round(Number(amount || 0))));
      if (payment <= 0) {
        return NextResponse.json({ error: "Monto de pago inválido." }, { status: 400 });
      }

      const newPaid = doc.paidAmount + payment;
      const newStatus = newPaid >= doc.totalAmount ? "PAID" : "PARTIAL";

      const updated = await prisma.document.update({
        where: { id: doc.id },
        data: {
          paidAmount: newPaid,
          status: newStatus,
          collectionNotes: notes?.trim() || doc.collectionNotes,
        },
        include: { counterparty: true },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "AR_PAYMENT_REGISTERED",
        entityType: "DOCUMENT",
        entityId: doc.id,
        summary: `Abono de $${payment.toLocaleString("es-CL")} registrado en Factura #${doc.folio ?? "S/N"} (${doc.counterparty.name}) → ${newStatus}.`,
      });

      return NextResponse.json({ ok: true, document: updated });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
