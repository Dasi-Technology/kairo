import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateRutMod11 } from "@/lib/deterministic";
import {
  createFundPortalToken,
  recordAuditLog,
  requireAuth,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const rawFunds = await prisma.fund.findMany({
    where: { organizationId: orgId },
    include: {
      costCenter: true,
      documents: { include: { counterparty: true, traces: true, captures: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const canSeeFundSecrets =
    auth.user.role === "ADMIN" ||
    auth.user.role === "TREASURER" ||
    auth.user.role === "APPROVER";

  const funds = rawFunds.map((f) => {
    const computedSpent = f.documents
      .filter(
        (d) =>
          (d.status === "APPROVED" || d.status === "SCHEDULED" || d.status === "PAID") &&
          d.duplicateStatus === "NONE"
      )
      .reduce((acc, d) => acc + d.totalAmount, 0);
    const portalToken = canSeeFundSecrets ? createFundPortalToken(f.id, orgId) : null;
    return {
      ...f,
      accessPin: canSeeFundSecrets ? f.accessPin : undefined,
      spentAmount: computedSpent,
      portalUrl: portalToken
        ? `/rendiciones?token=${encodeURIComponent(portalToken)}`
        : undefined,
    };
  });

  return NextResponse.json({ funds });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const { name, code, ownerName, ownerRut, budgetAmount, closingDate, accessPin, costCenterId } =
      body as {
        name?: string;
        code?: string;
        ownerName?: string;
        ownerRut?: string;
        budgetAmount?: number;
        closingDate?: string | null;
        accessPin?: string | null;
        costCenterId?: string | null;
      };

    if (!name?.trim() || !ownerName?.trim()) {
      return NextResponse.json(
        { error: "Nombre del fondo y responsable son obligatorios." },
        { status: 400 }
      );
    }

    const parsedBudget = Math.round(Number(budgetAmount ?? 0));
    if (parsedBudget <= 0) {
      return NextResponse.json(
        { error: "El monto asignado debe ser mayor a $0." },
        { status: 400 }
      );
    }

    let formattedOwnerRut: string | null = null;
    if (ownerRut?.trim()) {
      const check = validateRutMod11(ownerRut);
      if (!check.valid) {
        return NextResponse.json(
          { error: check.reason ?? "RUT del responsable inválido." },
          { status: 400 }
        );
      }
      formattedOwnerRut = check.formatted;
    }

    const rawCode = (code?.trim() || name.trim().replace(/\s+/g, "")).replace(/^#+/, "");
    const normalizedCode = `#${rawCode}`;

    const existingCode = await prisma.fund.findUnique({
      where: { organizationId_code: { organizationId: orgId, code: normalizedCode } },
    });
    if (existingCode) {
      return NextResponse.json(
        { error: `Ya existe un fondo con el código ${normalizedCode}.` },
        { status: 409 }
      );
    }

    const parsedClosing =
      closingDate && /^\d{4}-\d{2}-\d{2}/.test(closingDate)
        ? new Date(`${closingDate.slice(0, 10)}T12:00:00Z`)
        : null;

    const pin = accessPin?.trim() || String(Math.floor(1000 + Math.random() * 9000));

    const fund = await prisma.fund.create({
      data: {
        organizationId: orgId,
        name: name.trim(),
        code: normalizedCode,
        ownerName: ownerName.trim(),
        ownerRut: formattedOwnerRut,
        accessPin: pin,
        budgetAmount: parsedBudget,
        spentAmount: 0,
        status: "OPEN",
        closingDate: parsedClosing,
        costCenterId: costCenterId || null,
      },
      include: { documents: { include: { counterparty: true } }, costCenter: true },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "FUND_CREATED",
      entityType: "FUND",
      entityId: fund.id,
      summary: `Fondo ${fund.code} (${fund.name}) creado con presupuesto $${parsedBudget.toLocaleString("es-CL")}.`,
    });

    const portalToken = createFundPortalToken(fund.id, orgId);
    return NextResponse.json(
      {
        fund: {
          ...fund,
          portalUrl: `/rendiciones?token=${encodeURIComponent(portalToken)}`,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
