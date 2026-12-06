import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hashPassword,
  recordAuditLog,
  requireAuth,
  UserRole,
  VALID_ROLES,
} from "@/lib/auth";
import { validateRutMod11 } from "@/lib/deterministic";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const users = await prisma.user.findMany({
    where: { organizationId: auth.organization.id },
    select: {
      id: true,
      email: true,
      name: true,
      rut: true,
      role: true,
      active: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ users });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, { roles: ["ADMIN"] });
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const name = String(body.name ?? "").trim();
    const password = String(body.password ?? "");
    const role = String(body.role ?? "SUBMITTER").toUpperCase() as UserRole;
    const rawRut = String(body.rut ?? "").trim();

    if (!email || !name || password.length < 6) {
      return NextResponse.json(
        { error: "Nombre, correo y contraseña (mínimo 6 caracteres) son obligatorios." },
        { status: 400 }
      );
    }

    if (!VALID_ROLES.includes(role)) {
      return NextResponse.json({ error: "Rol inválido." }, { status: 400 });
    }

    let formattedRut: string | null = null;
    if (rawRut) {
      const check = validateRutMod11(rawRut);
      if (!check.valid) {
        return NextResponse.json({ error: check.reason ?? "RUT inválido." }, { status: 400 });
      }
      formattedRut = check.formatted;
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "Ya existe un usuario con ese correo." },
        { status: 409 }
      );
    }

    const created = await prisma.user.create({
      data: {
        email,
        name,
        rut: formattedRut,
        role,
        passwordHash: hashPassword(password),
        organizationId: auth.organization.id,
      },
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
      action: "USER_CREATED",
      entityType: "USER",
      entityId: created.id,
      summary: `Usuario ${created.name} (${created.email}) creado con rol ${created.role}.`,
    });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
