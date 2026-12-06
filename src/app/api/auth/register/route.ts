import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateRutMod11 } from "@/lib/deterministic";
import {
  attachSessionCookie,
  createSessionToken,
  hashPassword,
  recordAuditLog,
  ROLE_PERMISSIONS,
} from "@/lib/auth";
import { DEFAULT_CHILEAN_ACCOUNTS } from "@/lib/accounting";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const companyName = String(body.companyName ?? "").trim();
    const companyRutRaw = String(body.companyRut ?? "").trim();
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!companyName || !companyRutRaw || !name || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Completa empresa, RUT, nombre, correo y contraseña (mínimo 6 caracteres)." },
        { status: 400 }
      );
    }

    const rutCheck = validateRutMod11(companyRutRaw);
    if (!rutCheck.valid) {
      return NextResponse.json(
        { error: rutCheck.reason ?? "RUT de empresa inválido." },
        { status: 400 }
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return NextResponse.json(
        { error: "Ya existe un usuario registrado con ese correo." },
        { status: 409 }
      );
    }

    const existingOrg = await prisma.organization.findUnique({
      where: { rut: rutCheck.formatted },
    });
    if (existingOrg) {
      return NextResponse.json(
        { error: "Ya existe una empresa registrada con ese RUT." },
        { status: 409 }
      );
    }

    const slugBase = companyName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = `${slugBase || "empresa"}-${Date.now().toString(36).slice(-4)}`;

    const org = await prisma.organization.create({
      data: {
        name: companyName,
        rut: rutCheck.formatted,
        slug,
        settings: {
          create: {
            legalName: companyName,
            rut: rutCheck.formatted,
            activeUserName: name,
            initialCashBalance: 0,
          },
        },
        costCenters: {
          create: [
            { code: "CC-ADMIN", name: "Administración General" },
            { code: "CC-OPER", name: "Operaciones" },
          ],
        },
        accounts: {
          create: DEFAULT_CHILEAN_ACCOUNTS.map((a) => ({
            code: a.code,
            name: a.name,
            type: a.type,
            categoryMap: a.categoryMap ?? null,
            isSystem: Boolean(a.isSystem),
          })),
        },
      },
    });

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: hashPassword(password),
        name,
        role: "ADMIN",
        organizationId: org.id,
      },
    });

    const token = createSessionToken({
      userId: user.id,
      organizationId: org.id,
      role: "ADMIN",
    });

    await recordAuditLog({
      organizationId: org.id,
      userId: user.id,
      userName: user.name,
      userRole: "ADMIN",
      action: "ORGANIZATION_CREATED",
      entityType: "ORGANIZATION",
      entityId: org.id,
      summary: `Empresa ${org.name} (${org.rut}) creada con plan de cuentas chileno inicial.`,
    });

    const res = NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          rut: user.rut,
          role: "ADMIN",
          organizationId: org.id,
        },
        organization: {
          id: org.id,
          name: org.name,
          rut: org.rut,
          slug: org.slug,
        },
        permissions: ROLE_PERMISSIONS.ADMIN,
      },
      { status: 201 }
    );

    return attachSessionCookie(res, token);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
