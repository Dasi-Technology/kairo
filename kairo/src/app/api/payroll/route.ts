import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import { BankFormat, buildStrictPayrollData } from "@/lib/payroll";
import { formatPayrollBankLabel } from "@/lib/format";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const bankParam = (req.nextUrl.searchParams.get("bank") || "banco_estado") as BankFormat;
  const idsParam = req.nextUrl.searchParams.get("ids");
  const ids = idsParam ? idsParam.split(",").filter(Boolean) : null;
  const strict = req.nextUrl.searchParams.get("strict") !== "false";

  const [settings, docs] = await Promise.all([
    prisma.companySettings.findUnique({ where: { organizationId: orgId } }),
    prisma.document.findMany({
      where: {
        organizationId: orgId,
        direction: "AP",
        duplicateStatus: "NONE",
        ...(ids
          ? { id: { in: ids }, status: { in: ["APPROVED", "SCHEDULED"] } }
          : { status: "APPROVED" }),
      },
      include: { counterparty: true },
      orderBy: { dueDate: "asc" },
    }),
  ]);

  const built = buildStrictPayrollData(bankParam, docs, {
    payerAccount: settings?.payerAccountNumber,
    rutFormat: settings?.payrollRutFormat === "formatted" ? "formatted" : "clean",
  });

  if (strict && !built.validation.valid) {
    return NextResponse.json(
      {
        error: "La nómina contiene errores bancarios críticos que impiden su exportación.",
        validation: built.validation,
      },
      { status: 422 }
    );
  }

  return new NextResponse(built.content, {
    status: 200,
    headers: {
      "Content-Type": built.contentType,
      "Content-Disposition": `attachment; filename="${built.filename}"`,
      "X-Payroll-Filename": built.filename,
    },
  });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = (await req.json()) as {
      bank?: BankFormat;
      ids?: string[];
      delimiter?: ";" | ",";
      rutFormat?: "clean" | "formatted";
      payerAccount?: string;
      preview?: boolean;
      strict?: boolean;
      markScheduled?: boolean;
    };

    const settings = await prisma.companySettings.findUnique({
      where: { organizationId: orgId },
    });
    const bankParam: BankFormat = body.bank || "banco_estado";
    const ids = Array.isArray(body.ids) && body.ids.length > 0 ? body.ids : null;

    const docs = await prisma.document.findMany({
      where: {
        organizationId: orgId,
        direction: "AP",
        duplicateStatus: "NONE",
        ...(ids
          ? { id: { in: ids }, status: { in: ["APPROVED", "SCHEDULED"] } }
          : { status: "APPROVED" }),
      },
      include: { counterparty: true },
      orderBy: { dueDate: "asc" },
    });

    const built = buildStrictPayrollData(bankParam, docs, {
      delimiter: body.delimiter,
      rutFormat:
        body.rutFormat ?? (settings?.payrollRutFormat === "formatted" ? "formatted" : "clean"),
      payerAccount: body.payerAccount ?? settings?.payerAccountNumber,
    });

    if (body.preview) {
      return NextResponse.json({
        filename: built.filename,
        delimiter: built.delimiter,
        headers: built.headers,
        rows: built.rowsMatrix,
        validation: built.validation,
        missingBankSuppliers: built.missingBankSuppliers,
        totalAmount: built.totalAmount,
        count: built.count,
      });
    }

    if (body.strict !== false && !built.validation.valid) {
      return NextResponse.json(
        {
          error: "Corrige los errores bancarios antes de descargar la nómina.",
          validation: built.validation,
        },
        { status: 422 }
      );
    }

    const markScheduled = body.markScheduled !== false;
    if (markScheduled && docs.length > 0) {
      const toScheduleIds = docs
        .filter((d) => d.status === "APPROVED")
        .map((d) => d.id);
      if (toScheduleIds.length > 0) {
        await prisma.document.updateMany({
          where: { id: { in: toScheduleIds }, organizationId: orgId },
          data: { status: "SCHEDULED" },
        });
        await prisma.agentTrace.createMany({
          data: toScheduleIds.map((docId) => ({
            documentId: docId,
            agentName: "ADMINISTRATOR",
            decision: "PASS",
            summary: `Incluida en nómina ${formatPayrollBankLabel(bankParam)} por ${auth.user.name} y marcada En nómina.`,
          })),
        });
      }
    }

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "PAYROLL_EXPORTED",
      entityType: "PAYROLL",
      summary: `Nómina ${formatPayrollBankLabel(bankParam)} exportada (${built.count} facturas, $${built.totalAmount.toLocaleString("es-CL")}).`,
      metadata: { bank: bankParam, count: built.count, totalAmount: built.totalAmount },
    });

    return new NextResponse(built.content, {
      status: 200,
      headers: {
        "Content-Type": built.contentType,
        "Content-Disposition": `attachment; filename="${built.filename}"`,
        "X-Payroll-Filename": built.filename,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
