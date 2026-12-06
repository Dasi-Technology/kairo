import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import {
  getPaykuPayoutStatus,
  getPaykuTransactionStatus,
  settlePaykuPayment,
} from "@/lib/payku";

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const orgId = auth.organization.id;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      paymentId?: string;
      orderId?: string;
      documentId?: string;
    };

    const where = {
      organizationId: orgId,
      ...(body.paymentId
        ? { id: body.paymentId }
        : body.orderId
        ? { orderId: body.orderId }
        : body.documentId
        ? { documentId: body.documentId }
        : { status: "PENDING" }),
    };

    const payments = await prisma.paykuPayment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: body.paymentId || body.orderId ? 1 : 20,
    });

    if (payments.length === 0) {
      return NextResponse.json({
        ok: true,
        checked: 0,
        settled: 0,
        results: [],
      });
    }

    const results: Array<{
      id: string;
      orderId: string;
      paykuId: string | null;
      kind: string;
      previousStatus: string;
      currentStatus: string;
      settledNow: boolean;
      message?: string | null;
    }> = [];

    let settledCount = 0;

    for (const p of payments) {
      if (!p.paykuId || p.status === "SUCCESS") {
        results.push({
          id: p.id,
          orderId: p.orderId,
          paykuId: p.paykuId,
          kind: p.kind,
          previousStatus: p.status,
          currentStatus: p.status,
          settledNow: false,
        });
        continue;
      }

      const check =
        p.kind === "CHECKOUT"
          ? await getPaykuTransactionStatus(p.paykuId)
          : await getPaykuPayoutStatus(p.paykuId);

      if (!check.ok) {
        results.push({
          id: p.id,
          orderId: p.orderId,
          paykuId: p.paykuId,
          kind: p.kind,
          previousStatus: p.status,
          currentStatus: p.status,
          settledNow: false,
          message: check.error,
        });
        continue;
      }

      const settled = await settlePaykuPayment({
        paymentId: p.id,
        nextStatus: check.status,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        actorUserId: auth.user.id,
        rawPayload: check.raw as Record<string, unknown>,
        errorMessage:
          check.status === "FAILED"
            ? ("message" in check && check.message ? check.message : check.rawStatus)
            : null,
      });

      if (settled.ok && settled.settledNow) {
        settledCount++;
      }

      results.push({
        id: p.id,
        orderId: p.orderId,
        paykuId: p.paykuId,
        kind: p.kind,
        previousStatus: p.status,
        currentStatus: check.status,
        settledNow: settled.ok ? settled.settledNow : false,
        message: "message" in check ? check.message : check.rawStatus,
      });
    }

    return NextResponse.json({
      ok: true,
      checked: results.length,
      settled: settledCount,
      results,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
