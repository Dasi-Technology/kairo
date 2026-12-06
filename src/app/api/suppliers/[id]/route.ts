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

    const existing = await prisma.counterparty.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Proveedor no encontrado" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim().length >= 2) {
      data.name = body.name.trim();
    }
    if (typeof body.contactEmail === "string") {
      data.contactEmail = body.contactEmail.trim() || null;
    }
    if (typeof body.contactPhone === "string") {
      data.contactPhone = body.contactPhone.trim() || null;
    }
    if (body.bankAccountInfo !== undefined) {
      data.bankAccountInfo =
        typeof body.bankAccountInfo === "string"
          ? body.bankAccountInfo
          : JSON.stringify(body.bankAccountInfo);
    }

    const updated = await prisma.counterparty.update({
      where: { id },
      data,
      include: { documents: { orderBy: { createdAt: "desc" } } },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "SUPPLIER_UPDATED",
      entityType: "SUPPLIER",
      entityId: id,
      summary: `Datos bancarios/contacto actualizados para ${updated.name} (${updated.rut}).`,
    });

    return NextResponse.json({ supplier: updated });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
