import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  let settings = await prisma.companySettings.findUnique({
    where: { organizationId: auth.organization.id },
  });

  if (!settings) {
    settings = await prisma.companySettings.create({
      data: {
        organizationId: auth.organization.id,
        legalName: auth.organization.name,
        rut: auth.organization.rut,
        activeUserName: auth.user.name,
      },
    });
  }

  return NextResponse.json({ settings });
}

export async function PATCH(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, { roles: ["ADMIN"] });
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const current = await prisma.companySettings.findUnique({
      where: { organizationId: auth.organization.id },
    });

    const data = {
      legalName:
        typeof body.legalName === "string" && body.legalName.trim()
          ? body.legalName.trim()
          : current?.legalName ?? auth.organization.name,
      rut:
        typeof body.rut === "string" && body.rut.trim()
          ? body.rut.trim()
          : current?.rut ?? auth.organization.rut,
      activeUserName:
        typeof body.activeUserName === "string" && body.activeUserName.trim()
          ? body.activeUserName.trim()
          : current?.activeUserName ?? auth.user.name,
      defaultPayrollBank:
        typeof body.defaultPayrollBank === "string" && body.defaultPayrollBank.trim()
          ? body.defaultPayrollBank.trim()
          : current?.defaultPayrollBank ?? "banco_estado",
      payerAccountNumber:
        typeof body.payerAccountNumber === "string"
          ? body.payerAccountNumber.trim()
          : current?.payerAccountNumber ?? "",
      payrollDelimiter:
        body.payrollDelimiter === "," || body.payrollDelimiter === ";"
          ? body.payrollDelimiter
          : current?.payrollDelimiter ?? ";",
      payrollRutFormat:
        body.payrollRutFormat === "formatted" || body.payrollRutFormat === "clean"
          ? body.payrollRutFormat
          : current?.payrollRutFormat ?? "clean",
      initialCashBalance:
        body.initialCashBalance !== undefined && !Number.isNaN(Number(body.initialCashBalance))
          ? Math.round(Number(body.initialCashBalance))
          : current?.initialCashBalance ?? 0,
      ocThresholdClp:
        body.ocThresholdClp !== undefined && Number(body.ocThresholdClp) >= 0
          ? Math.round(Number(body.ocThresholdClp))
          : current?.ocThresholdClp ?? 2500000,
      foodPolicyLimitClp:
        body.foodPolicyLimitClp !== undefined && Number(body.foodPolicyLimitClp) >= 0
          ? Math.round(Number(body.foodPolicyLimitClp))
          : current?.foodPolicyLimitClp ?? 35000,
      enforceSegregation:
        body.enforceSegregation !== undefined
          ? Boolean(body.enforceSegregation)
          : current?.enforceSegregation ?? true,
    };

    const settings = await prisma.companySettings.upsert({
      where: { organizationId: auth.organization.id },
      update: data,
      create: { organizationId: auth.organization.id, ...data },
    });

    await recordAuditLog({
      organizationId: auth.organization.id,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "SETTINGS_UPDATED",
      entityType: "SETTINGS",
      entityId: settings.id,
      summary: `Configuración de empresa actualizada (segregación: ${settings.enforceSegregation ? "activa" : "inactiva"}).`,
    });

    return NextResponse.json({ settings });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
