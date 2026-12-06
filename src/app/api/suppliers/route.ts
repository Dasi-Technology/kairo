import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateRutMod11 } from "@/lib/deterministic";
import { auditCounterpartyWithCroma, isGenericCompanyName } from "@/lib/croma";
import { recordAuditLog, requireAuth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const suppliers = await prisma.counterparty.findMany({
    where: {
      organizationId: auth.organization.id,
      rut: { notIn: ["00.000.000-0", "00.000.001-9"] },
    },
    include: {
      documents: {
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ suppliers });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const { rut, name } = body;
    const rutCheck = validateRutMod11(String(rut ?? ""));
    if (!rutCheck.valid) {
      return NextResponse.json(
        { error: rutCheck.reason ?? "RUT inválido" },
        { status: 400 }
      );
    }

    const report = await auditCounterpartyWithCroma(rutCheck.formatted, name);

    const existing = await prisma.counterparty.findUnique({
      where: { organizationId_rut: { organizationId: orgId, rut: rutCheck.formatted } },
    });
    const safeResolvedName = !isGenericCompanyName(report.resolvedName)
      ? report.resolvedName
      : null;

    const supplier = await prisma.counterparty.upsert({
      where: { organizationId_rut: { organizationId: orgId, rut: rutCheck.formatted } },
      update: {
        name:
          existing && !isGenericCompanyName(existing.name)
            ? existing.name
            : safeResolvedName || name || `Empresa ${rutCheck.formatted}`,
        cromaRiskLevel: report.riskLevel,
        cromaReportJson: JSON.stringify(report),
        cromaCheckedAt: new Date(),
      },
      create: {
        organizationId: orgId,
        rut: rutCheck.formatted,
        name: safeResolvedName || name || `Empresa ${rutCheck.formatted}`,
        isSupplier: true,
        cromaRiskLevel: report.riskLevel,
        cromaReportJson: JSON.stringify(report),
        cromaCheckedAt: new Date(),
      },
      include: { documents: true },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "SUPPLIER_AUDITED",
      entityType: "SUPPLIER",
      entityId: supplier.id,
      summary: `Antecedentes oficiales de ${supplier.name} (${supplier.rut}) verificados.`,
    });

    return NextResponse.json({ supplier, report }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
