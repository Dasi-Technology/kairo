import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.fund.findFirst({
      where: { id, organizationId: orgId },
      include: { documents: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Fondo no encontrado" }, { status: 404 });
    }

    const computedSpent = existing.documents
      .filter(
        (d) =>
          (d.status === "APPROVED" || d.status === "SCHEDULED" || d.status === "PAID") &&
          d.duplicateStatus === "NONE"
      )
      .reduce((acc, d) => acc + d.totalAmount, 0);

    const data: Record<string, unknown> = { spentAmount: computedSpent };
    if (body.status === "OPEN" || body.status === "CLOSED") {
      data.status = body.status;
      if (body.status === "CLOSED" && !existing.closingDate) {
        data.closingDate = new Date();
      }
    }
    if (body.budgetAmount !== undefined && Number(body.budgetAmount) > 0) {
      data.budgetAmount = Math.round(Number(body.budgetAmount));
    }
    if (typeof body.ownerName === "string" && body.ownerName.trim()) {
      data.ownerName = body.ownerName.trim();
    }
    if (typeof body.name === "string" && body.name.trim()) {
      data.name = body.name.trim();
    }
    if (typeof body.accessPin === "string" && body.accessPin.trim().length >= 4) {
      data.accessPin = body.accessPin.trim();
    }

    const updated = await prisma.fund.update({
      where: { id },
      data,
      include: { documents: { include: { counterparty: true } } },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "FUND_UPDATED",
      entityType: "FUND",
      entityId: id,
      summary: `Fondo ${updated.code} actualizado (estado: ${updated.status}).`,
    });

    return NextResponse.json({
      fund: { ...updated, spentAmount: computedSpent },
      settlement: {
        budgetAmount: updated.budgetAmount,
        spentAmount: computedSpent,
        difference: updated.budgetAmount - computedSpent,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
