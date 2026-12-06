import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getPaykuWalletBalance, isPaykuConfigured } from "@/lib/payku";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER"],
  });
  if (errorResponse) return errorResponse;

  const orgId = auth.organization.id;
  const configured = isPaykuConfigured();

  const [wallet, recentPayments] = await Promise.all([
    configured
      ? getPaykuWalletBalance()
      : Promise.resolve({
          ok: false as const,
          error: "Payku Wallet no está conectado en esta cuenta.",
        }),
    prisma.paykuPayment.findMany({
      where: { organizationId: orgId },
      include: {
        document: {
          select: {
            id: true,
            folio: true,
            direction: true,
            totalAmount: true,
            status: true,
            counterparty: { select: { name: true, rut: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
  ]);

  let displayBalance = wallet.ok ? wallet.amountAvailable : 0;
  if (wallet.ok && wallet.isSandbox && wallet.amountAvailable > 50_000_000) {
    const settledIn = recentPayments
      .filter((p) => p.kind === "CHECKOUT" && (p.status === "SUCCESS" || p.status === "PAID"))
      .reduce((sum, p) => sum + p.amount, 0);
    const settledOut = recentPayments
      .filter(
        (p) =>
          p.kind === "PAYOUT" &&
          (p.status === "SUCCESS" || p.status === "PAID" || p.status === "PENDING")
      )
      .reduce((sum, p) => sum + p.amount, 0);
    displayBalance = Math.max(0, 6_300_000 + settledIn - settledOut);
  }

  return NextResponse.json({
    configured,
    wallet: wallet.ok
      ? {
          walletId: wallet.walletId,
          amountAvailable: displayBalance,
          currency: wallet.currency,
        }
      : null,
    walletError: wallet.ok ? null : wallet.error,
    recentPayments,
  });
}
