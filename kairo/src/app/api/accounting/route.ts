import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import {
  buildJournalEntryForDocument,
  DEFAULT_CHILEAN_ACCOUNTS,
  ErpExportFormat,
  exportJournalEntriesToErp,
} from "@/lib/accounting";

async function ensureAccounts(organizationId: string) {
  let accounts = await prisma.accountingAccount.findMany({
    where: { organizationId },
    orderBy: { code: "asc" },
  });
  if (accounts.length === 0) {
    await prisma.accountingAccount.createMany({
      data: DEFAULT_CHILEAN_ACCOUNTS.map((a) => ({
        organizationId,
        code: a.code,
        name: a.name,
        type: a.type,
        categoryMap: a.categoryMap ?? null,
        isSystem: Boolean(a.isSystem),
      })),
    });
    accounts = await prisma.accountingAccount.findMany({
      where: { organizationId },
      orderBy: { code: "asc" },
    });
  }
  return accounts;
}

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  const [accounts, costCenters, entries, eligibleDocs] = await Promise.all([
    ensureAccounts(orgId),
    prisma.costCenter.findMany({
      where: { organizationId: orgId },
      orderBy: { code: "asc" },
    }),
    prisma.journalEntry.findMany({
      where: { organizationId: orgId },
      include: {
        lines: {
          include: { account: true, costCenter: true },
        },
      },
      orderBy: [{ entryNumber: "desc" }],
    }),
    prisma.document.findMany({
      where: {
        organizationId: orgId,
        status: { in: ["APPROVED", "SCHEDULED", "PARTIAL", "PAID"] },
        duplicateStatus: "NONE",
      },
      select: { id: true },
    }),
  ]);

  const postedSourceIds = new Set(entries.map((e) => e.sourceId).filter(Boolean));
  const pendingDocsCount = eligibleDocs.filter((d) => !postedSourceIds.has(d.id)).length;

  let totalDebit = 0;
  let totalCredit = 0;
  const enrichedEntries = entries.map((e) => {
    const entryDebit = e.lines.reduce((s, l) => s + l.debit, 0);
    const entryCredit = e.lines.reduce((s, l) => s + l.credit, 0);
    totalDebit += entryDebit;
    totalCredit += entryCredit;
    return {
      ...e,
      totalDebit: entryDebit,
      totalCredit: entryCredit,
      balanced: entryDebit === entryCredit,
    };
  });

  return NextResponse.json({
    accounts,
    costCenters,
    entries: enrichedEntries,
    summary: {
      entriesCount: enrichedEntries.length,
      pendingDocsCount,
      totalDebit,
      totalCredit,
      allBalanced: totalDebit === totalCredit,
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
    const body = await req.json();
    const { action } = body;

    if (action === "GENERATE_ENTRIES") {
      const accounts = await ensureAccounts(orgId);
      const [existingEntries, docs] = await Promise.all([
        prisma.journalEntry.findMany({
          where: { organizationId: orgId },
          select: { sourceId: true, entryNumber: true },
          orderBy: { entryNumber: "desc" },
        }),
        prisma.document.findMany({
          where: {
            organizationId: orgId,
            status: { in: ["APPROVED", "SCHEDULED", "PARTIAL", "PAID"] },
            duplicateStatus: "NONE",
          },
          include: { counterparty: true },
          orderBy: { issueDate: "asc" },
        }),
      ]);

      const postedSet = new Set(existingEntries.map((e) => e.sourceId).filter(Boolean));
      let nextNum = (existingEntries[0]?.entryNumber ?? 0) + 1;
      let created = 0;

      for (const doc of docs) {
        if (postedSet.has(doc.id)) continue;
        const built = buildJournalEntryForDocument(doc, accounts);
        if (!built.balanced || built.lines.length < 2) continue;

        await prisma.journalEntry.create({
          data: {
            organizationId: orgId,
            entryNumber: nextNum++,
            date: built.date,
            gloss: built.gloss,
            sourceType: built.sourceType,
            sourceId: built.sourceId,
            status: "POSTED",
            createdBy: auth.user.name,
            lines: {
              create: built.lines.map((l) => ({
                accountId: l.accountId,
                costCenterId: l.costCenterId,
                counterpartyRut: l.counterpartyRut,
                description: l.description,
                debit: l.debit,
                credit: l.credit,
              })),
            },
          },
        });
        created++;
      }

      if (created > 0) {
        await recordAuditLog({
          organizationId: orgId,
          userId: auth.user.id,
          userName: auth.user.name,
          userRole: auth.user.role,
          action: "ACCOUNTING_CENTRALIZED",
          entityType: "ACCOUNTING",
          summary: `${created} asientos contables cuadrados generados automáticamente.`,
        });
      }

      return NextResponse.json({ ok: true, created });
    }

    if (action === "CREATE_ACCOUNT") {
      const code = String(body.code ?? "").trim();
      const name = String(body.name ?? "").trim();
      const type = String(body.type ?? "EXPENSE").toUpperCase();
      const categoryMap = body.categoryMap ? String(body.categoryMap).trim() : null;

      if (!code || !name) {
        return NextResponse.json({ error: "Código y nombre son obligatorios." }, { status: 400 });
      }

      const acc = await prisma.accountingAccount.create({
        data: {
          organizationId: orgId,
          code,
          name,
          type,
          categoryMap,
          isSystem: false,
        },
      });

      return NextResponse.json({ account: acc }, { status: 201 });
    }

    if (action === "CREATE_COST_CENTER") {
      const code = String(body.code ?? "").trim().toUpperCase();
      const name = String(body.name ?? "").trim();
      if (!code || !name) {
        return NextResponse.json({ error: "Código y nombre son obligatorios." }, { status: 400 });
      }
      const cc = await prisma.costCenter.create({
        data: { organizationId: orgId, code, name },
      });
      return NextResponse.json({ costCenter: cc }, { status: 201 });
    }

    if (action === "EXPORT_ERP") {
      const format = (String(body.format || "NUBOX").toUpperCase() as ErpExportFormat);
      const entryIds = Array.isArray(body.entryIds) && body.entryIds.length > 0 ? body.entryIds : null;

      const entries = await prisma.journalEntry.findMany({
        where: {
          organizationId: orgId,
          ...(entryIds ? { id: { in: entryIds } } : {}),
        },
        include: {
          lines: {
            include: { account: true, costCenter: true },
          },
        },
        orderBy: { entryNumber: "asc" },
      });

      if (entries.length === 0) {
        return NextResponse.json(
          { error: "No hay asientos contables para exportar. Centraliza tus documentos primero." },
          { status: 400 }
        );
      }

      const exported = exportJournalEntriesToErp(entries, format);

      await prisma.journalEntry.updateMany({
        where: { id: { in: entries.map((e) => e.id) }, organizationId: orgId },
        data: { status: "EXPORTED", exportedFormat: format, exportedAt: new Date() },
      });

      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "ERP_EXPORTED",
        entityType: "ACCOUNTING",
        summary: `Exportación contable ${format} (${entries.length} asientos, ${exported.rowCount} líneas).`,
      });

      return new NextResponse(exported.content, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${exported.filename}"`,
          "X-Export-Filename": exported.filename,
        },
      });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
