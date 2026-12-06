import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth, UserRole, VALID_ROLES } from "@/lib/auth";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req, { roles: ["ADMIN"] });
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await req.json();

    const target = await prisma.user.findFirst({
      where: { id, organizationId: auth.organization.id },
    });
    if (!target) {
      return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.role !== undefined) {
      const nextRole = String(body.role).toUpperCase() as UserRole;
      if (!VALID_ROLES.includes(nextRole)) {
        return NextResponse.json({ error: "Rol inválido." }, { status: 400 });
      }
      if (target.id === auth.user.id && nextRole !== "ADMIN") {
        return NextResponse.json(
          { error: "No puedes quitarte a ti mismo el rol de Administrador." },
          { status: 400 }
        );
      }
      data.role = nextRole;
    }

    if (body.active !== undefined) {
      if (target.id === auth.user.id && !body.active) {
        return NextResponse.json(
          { error: "No puedes desactivar tu propia cuenta." },
          { status: 400 }
        );
      }
      data.active = Boolean(body.active);
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        rut: true,
        role: true,
        active: true,
        createdAt: true,
      },
    });

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "USER_UPDATED",
      entityType: "USER",
      entityId: updated.id,
      summary: `Usuario ${updated.name} actualizado (rol: ${updated.role}, activo: ${updated.active}).`,
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
