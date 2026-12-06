import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { analyzeBankTransactionWithGemini } from "@/lib/gemini";
import { requireAuth } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const { bankTransactionId } = (await req.json()) as {
      bankTransactionId?: string;
    };
    if (!bankTransactionId) {
      return NextResponse.json(
        { error: "bankTransactionId es obligatorio" },
        { status: 400 }
      );
    }

    const [tx, openDocs, memoryRules] = await Promise.all([
      prisma.bankTransaction.findFirst({
        where: { id: bankTransactionId, organizationId: orgId },
      }),
      prisma.document.findMany({
        where: {
          organizationId: orgId,
          status: { notIn: ["PAID", "BLOCKED", "REJECTED", "REVIEW", "PENDING"] },
          duplicateStatus: "NONE",
        },
        include: { counterparty: true },
      }),
      prisma.agentMemoryRule.findMany({ where: { organizationId: orgId } }),
    ]);

    if (!tx) {
      return NextResponse.json(
        { error: "Movimiento bancario no encontrado" },
        { status: 404 }
      );
    }

    const suggestion = await analyzeBankTransactionWithGemini(
      {
        date: tx.date.toISOString().slice(0, 10),
        description: tx.description,
        amount: tx.amount,
      },
      openDocs
        .map((d) => ({
          id: d.id,
          direction: d.direction,
          folio: d.folio,
          issueDate: d.issueDate.toISOString().slice(0, 10),
          totalAmount: Math.max(0, d.totalAmount - (d.paidAmount ?? 0)),
          counterparty: { name: d.counterparty.name, rut: d.counterparty.rut },
        }))
        .filter((d) => d.totalAmount > 0),
      memoryRules.map((r) => ({ pattern: r.pattern, description: r.description }))
    );

    return NextResponse.json({ bankTransactionId: tx.id, suggestion });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
