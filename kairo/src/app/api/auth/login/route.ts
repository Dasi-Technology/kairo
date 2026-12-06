import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  attachSessionCookie,
  createSessionToken,
  recordAuditLog,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  UserRole,
  verifyPassword,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!email || !password) {
      return NextResponse.json(
        { error: "Correo y contraseña son obligatorios." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { organization: true },
    });

    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json(
        { error: "Credenciales inválidas o cuenta desactivada." },
        { status: 401 }
      );
    }

    const role = user.role as UserRole;
    const token = createSessionToken({
      userId: user.id,
      organizationId: user.organizationId,
      role,
    });

    await recordAuditLog({
      organizationId: user.organizationId,
      userId: user.id,
      userName: user.name,
      userRole: role,
      action: "USER_LOGIN",
      entityType: "USER",
      entityId: user.id,
      summary: `Inicio de sesión de ${user.name} (${ROLE_LABELS[role] ?? role}).`,
    });

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        rut: user.rut,
        role,
        organizationId: user.organizationId,
      },
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        rut: user.organization.rut,
        slug: user.organization.slug,
      },
      permissions: ROLE_PERMISSIONS[role],
    });

    return attachSessionCookie(res, token);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
