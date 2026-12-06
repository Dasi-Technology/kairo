import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auditCounterpartyWithCroma, isGenericCompanyName } from "@/lib/croma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import { enqueueBackgroundJob } from "@/lib/jobs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const runAsync =
      req.nextUrl.searchParams.get("async") === "true" || Boolean(body?.async);

    const supplier = await prisma.counterparty.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!supplier) {
      return NextResponse.json({ error: "Proveedor no encontrado" }, { status: 404 });
    }

    if (runAsync) {
      const job = await enqueueBackgroundJob({
        organizationId: orgId,
        type: "CROMA_AUDIT",
        payload: { supplierId: supplier.id },
        createdBy: auth.user.name,
      });
      return NextResponse.json({ queued: true, job }, { status: 202 });
    }

    const report = await auditCounterpartyWithCroma(supplier.rut, supplier.name);

    // Proteger perfil ya auditado si la búsqueda en vivo no encontró datos oficiales verificables (ej. RUT sintético)
    const hasParsedSiiData = Boolean(
      report.siiProfile?.constitutionDate ||
        report.siiProfile?.startActivitiesDate ||
        report.siiProfile?.capital ||
        report.siiProfile?.sizeClassification ||
        (report.siiProfile?.activities?.length ?? 0) > 0
    );
    const hasJudicialOrCmf =
      (report.cmfSanctions?.total ?? 0) > 0 ||
      (report.pjud?.civilTotal ?? 0) +
        (report.pjud?.laborTotal ?? 0) +
        (report.pjud?.laborCollectionTotal ?? 0) +
        (report.pjud?.ttaTotal ?? 0) >
        0;
    const hasOfficialEvidence = hasParsedSiiData || hasJudicialOrCmf;
    const preserveExistingAudit =
      Boolean(supplier.cromaReportJson && supplier.cromaCheckedAt) &&
      !hasOfficialEvidence &&
      supplier.cromaRiskLevel !== "UNKNOWN";

    if (preserveExistingAudit) {
      return NextResponse.json({
        supplier,
        report,
        preserved: true,
        warning:
          "No se encontraron antecedentes públicos nuevos verificables para este RUT; se conservó la auditoría vigente.",
      });
    }

    const shouldUpdateName =
      isGenericCompanyName(supplier.name) && !isGenericCompanyName(report.resolvedName);

    const updated = await prisma.counterparty.update({
      where: { id },
      data: {
        ...(shouldUpdateName ? { name: report.resolvedName } : {}),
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
      action: "SUPPLIER_REAUDITED",
      entityType: "SUPPLIER",
      entityId: supplier.id,
      summary: `Antecedentes oficiales de ${updated.name} (${updated.rut}) actualizados.`,
    });

    return NextResponse.json({ supplier: updated, report });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
