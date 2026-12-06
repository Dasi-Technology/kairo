import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getPaykuPayoutStatus,
  getPaykuTransactionStatus,
  normalizePaykuStatus,
  settlePaykuPayment,
} from "@/lib/payku";

/**
 * Webhook público para notificaciones de Payku (urlnotify para checkout y url_notify para payouts).
 * Para evitar spoofing, siempre re-verificamos el estado real consultando la API de Payku.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      order?: string;
      transaction_id?: string;
      payment_key?: string;
      id?: string;
      identifier_payout?: string;
      status?: string;
    };

    const orderId = body.order?.trim();
    const externalId =
      body.identifier_payout?.trim() ||
      body.payment_key?.trim() ||
      body.id?.trim() ||
      body.transaction_id?.trim();

    if (!orderId && !externalId) {
      return NextResponse.json(
        { error: "Payload de webhook Payku sin order ni identificador." },
        { status: 400 }
      );
    }

    const payment = await prisma.paykuPayment.findFirst({
      where: {
        OR: [
          ...(orderId ? [{ orderId }] : []),
          ...(externalId ? [{ paykuId: externalId }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
    });

    if (!payment) {
      return NextResponse.json(
        { ok: false, error: "Operación Payku no encontrada en Kairo." },
        { status: 404 }
      );
    }

    // Re-verificación contra la API de Payku (fuente de verdad)
    let verifiedStatus = normalizePaykuStatus(body.status);
    let verifiedPayload: Record<string, unknown> = body as Record<string, unknown>;

    if (payment.paykuId) {
      const liveCheck =
        payment.kind === "CHECKOUT"
          ? await getPaykuTransactionStatus(payment.paykuId)
          : await getPaykuPayoutStatus(payment.paykuId);

      if (liveCheck.ok) {
        verifiedStatus = liveCheck.status;
        verifiedPayload = { webhook: body, verified: liveCheck.raw };
      }
    }

    const settled = await settlePaykuPayment({
      paymentId: payment.id,
      nextStatus: verifiedStatus,
      actorName: "Webhook Payku",
      actorRole: "SYSTEM",
      rawPayload: verifiedPayload,
      errorMessage: verifiedStatus === "FAILED" ? String(body.status || "failed") : null,
    });

    return NextResponse.json({
      ok: true,
      orderId: payment.orderId,
      status: verifiedStatus,
      settledNow: settled.ok ? settled.settledNow : false,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
