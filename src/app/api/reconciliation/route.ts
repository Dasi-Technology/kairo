import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { runReconciliationEngine } from "@/lib/agents";
import { calculateNettingOpportunities } from "@/lib/deterministic";
import { parseChileanBankCsv } from "@/lib/bank-parser";
import { transformBankStatementWithAI } from "@/lib/gemini";
import { recordAuditLog, requireAuth, ROLE_LABELS, ROLE_PERMISSIONS } from "@/lib/auth";

function extractTextFromExcelBase64(base64Data: string): string {
  const buf = Buffer.from(base64Data, "base64");
  const workbook = XLSX.read(buf, { type: "buffer", cellDates: true });
  const parts: string[] = [];
  for (const sheetName of workbook.SheetNames.slice(0, 2)) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const csv = XLSX.utils.sheet_to_csv(sheet, {
      FS: ";",
      blankrows: false,
      dateNF: "yyyy-mm-dd",
    });
    if (csv.trim()) {
      parts.push(csv.trim());
    }
  }
  return parts.join("\n");
}

function toPeriodKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function normalizeDesc(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

async function getActiveUserName(): Promise<string> {
  const settings = await prisma.companySettings.findUnique({ where: { id: "default" } });
  return settings?.activeUserName || "Encargado de Tesorería";
}

async function assertPeriodOpen(bankAccountId: string | null | undefined, date: Date): Promise<string | null> {
  if (!bankAccountId) return null;
  const periodKey = toPeriodKey(date);
  const period = await prisma.reconciliationPeriod.findUnique({
    where: { bankAccountId_periodKey: { bankAccountId, periodKey } },
  });
  if (period?.status === "CLOSED") {
    return `El período ${periodKey} está cerrado. Reábrelo para modificar movimientos.`;
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const [bankAccounts, periods, transactions, documents, memoryRules] =
      await Promise.all([
        prisma.bankAccount.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
        prisma.reconciliationPeriod.findMany({
          where: { bankAccount: { organizationId: orgId } },
          orderBy: { periodKey: "desc" },
        }),
        prisma.bankTransaction.findMany({
          where: { organizationId: orgId },
          include: {
            bankAccount: true,
            matches: {
              include: {
                document: { include: { counterparty: true } },
              },
            },
          },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        }),
        prisma.document.findMany({
          where: { organizationId: orgId },
          include: { counterparty: true },
          orderBy: { issueDate: "desc" },
        }),
        prisma.agentMemoryRule.findMany({
          where: { organizationId: orgId },
          orderBy: { createdAt: "desc" },
        }),
      ]);

    const enrichedDocs = documents.map((d) => ({
      ...d,
      remainingAmount: Math.max(0, d.totalAmount - (d.paidAmount ?? 0)),
    }));

    const proposals = runReconciliationEngine(transactions, enrichedDocs, memoryRules);
    const netting = calculateNettingOpportunities(
      enrichedDocs.map((d) => ({
        ...d,
        totalAmount: d.remainingAmount,
      }))
    );

    return NextResponse.json({
      bankAccounts,
      periods,
      transactions,
      documents: enrichedDocs,
      memoryRules,
      proposals,
      netting,
      activeUserName: auth.user.name,
    });
  } catch (error) {
    console.error("GET /api/reconciliation error:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const { action } = body;
    const activeUser = auth.user.name;

    const isPeriodAction = action === "CLOSE_PERIOD" || action === "REOPEN_PERIOD";
    const perms = ROLE_PERMISSIONS[auth.user.role];
    if (isPeriodAction && !perms.canClosePeriods) {
      return NextResponse.json(
        {
          error: `Permiso denegado. Tu rol (${ROLE_LABELS[auth.user.role]}) no puede cerrar o reabrir períodos.`,
        },
        { status: 403 }
      );
    }
    if (!isPeriodAction && !perms.canReconcile) {
      return NextResponse.json(
        {
          error: `Permiso denegado. Tu rol (${ROLE_LABELS[auth.user.role]}) no tiene permisos de conciliación bancaria.`,
        },
        { status: 403 }
      );
    }

    // 1. Motor automático (confirma Nivel 1 y reglas en memoria; marca sugeridos)
    if (action === "RUN_AUTO") {
      const { bankAccountId, periodKey } = body as {
        bankAccountId?: string;
        periodKey?: string;
      };

      const [allTransactions, documents, memoryRules, closedPeriods] = await Promise.all([
        prisma.bankTransaction.findMany({ where: { organizationId: orgId } }),
        prisma.document.findMany({ where: { organizationId: orgId }, include: { counterparty: true } }),
        prisma.agentMemoryRule.findMany({ where: { organizationId: orgId } }),
        prisma.reconciliationPeriod.findMany({
          where: { status: "CLOSED", bankAccount: { organizationId: orgId } },
        }),
      ]);

      const closedSet = new Set(
        closedPeriods.map((p) => `${p.bankAccountId}:${p.periodKey}`)
      );

      const scopedTransactions = allTransactions.filter((tx) => {
        if (bankAccountId && bankAccountId !== "ALL" && tx.bankAccountId !== bankAccountId) {
          return false;
        }
        const pk = toPeriodKey(tx.date);
        if (periodKey && periodKey !== "ALL" && pk !== periodKey) {
          return false;
        }
        if (tx.bankAccountId && closedSet.has(`${tx.bankAccountId}:${pk}`)) {
          return false;
        }
        return true;
      });

      const proposals = runReconciliationEngine(scopedTransactions, documents, memoryRules);
      let autoMatched = 0;
      let suggestedCount = 0;
      const now = new Date();

      for (const p of proposals) {
        if (p.autoConfirm) {
          for (const docId of p.documentIds) {
            const doc = documents.find((d) => d.id === docId);
            if (!doc) continue;
            const remaining = Math.max(0, doc.totalAmount - (doc.paidAmount ?? 0));
            const alloc = remaining > 0 ? remaining : doc.totalAmount;
            await prisma.reconciliationMatch.create({
              data: {
                bankTransactionId: p.bankTransactionId,
                documentId: docId,
                matchedAmount: alloc,
                confidence: p.confidence,
                reason: p.reason,
                confirmedByHuman: false,
                createdBy: "Motor Automático",
              },
            });
            await prisma.document.update({
              where: { id: docId },
              data: {
                paidAmount: doc.totalAmount,
                status: "PAID",
              },
            });
          }
          await prisma.bankTransaction.update({
            where: { id: p.bankTransactionId },
            data: {
              status: "MATCHED",
              matchLevel: p.level,
              reconciledAt: now,
              reconciledBy: "Motor Automático",
            },
          });
          if (p.ruleIdUsed) {
            await prisma.agentMemoryRule.update({
              where: { id: p.ruleIdUsed },
              data: { timesUsed: { increment: 1 } },
            });
          }
          autoMatched++;
        } else {
          await prisma.bankTransaction.update({
            where: { id: p.bankTransactionId },
            data: { status: "SUGGESTED", matchLevel: p.level },
          });
          suggestedCount++;
        }
      }

      return NextResponse.json({ ok: true, autoMatched, suggestedCount });
    }

    // 1b. Aprobar sugerencias en lote (revisión masiva con vista previa)
    if (action === "APPROVE_SUGGESTIONS") {
      const { items } = body as {
        items: Array<{
          bankTransactionId: string;
          documentIds: string[];
          level: number;
          confidence: number;
          reason: string;
        }>;
      };
      if (!Array.isArray(items) || items.length === 0) {
        return NextResponse.json({ error: "No hay sugerencias seleccionadas." }, { status: 400 });
      }

      const now = new Date();
      let approved = 0;

      for (const item of items) {
        const tx = await prisma.bankTransaction.findUnique({
          where: { id: item.bankTransactionId },
        });
        if (!tx || tx.status === "MATCHED") continue;
        const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
        if (lockErr) continue;

        const docs = await prisma.document.findMany({
          where: {
            organizationId: orgId,
            id: { in: item.documentIds },
            status: { notIn: ["BLOCKED", "PAID", "REJECTED", "REVIEW", "PENDING"] },
            duplicateStatus: "NONE",
          },
        });
        if (docs.length === 0) continue;

        for (const d of docs) {
          const remaining = Math.max(0, d.totalAmount - (d.paidAmount ?? 0));
          const alloc = remaining > 0 ? remaining : d.totalAmount;
          await prisma.reconciliationMatch.create({
            data: {
              bankTransactionId: tx.id,
              documentId: d.id,
              matchedAmount: alloc,
              confidence: item.confidence ?? 0.9,
              reason: item.reason || "Sugerencia confirmada en lote",
              confirmedByHuman: true,
              createdBy: activeUser,
            },
          });
          await prisma.document.update({
            where: { id: d.id },
            data: { paidAmount: d.totalAmount, status: "PAID" },
          });
        }

        await prisma.bankTransaction.update({
          where: { id: tx.id },
          data: {
            status: "MATCHED",
            matchLevel: item.level ?? 2,
            reconciledAt: now,
            reconciledBy: activeUser,
          },
        });
        approved++;
      }

      return NextResponse.json({ ok: true, approved });
    }

    // 2. Confirmar match (soporta 1:1, 1:N, N:1, pagos parciales y clasificación de diferencias)
    if (action === "CONFIRM_MATCH") {
      const {
        bankTransactionId,
        bankTransactionIds,
        documentIds,
        allocations,
        level = 4,
        confidence = 1.0,
        reason = "Conciliación confirmada por usuario",
        adjustmentAmount = 0,
        adjustmentReason,
        note,
        learnRule,
      } = body as {
        bankTransactionId?: string;
        bankTransactionIds?: string[];
        documentIds: string[];
        allocations?: Array<{ documentId: string; amount: number }>;
        level?: number;
        confidence?: number;
        reason?: string;
        adjustmentAmount?: number;
        adjustmentReason?: string;
        note?: string;
        learnRule?: { pattern: string; counterpartyRut: string; description: string };
      };

      const txIds =
        Array.isArray(bankTransactionIds) && bankTransactionIds.length > 0
          ? bankTransactionIds
          : bankTransactionId
          ? [bankTransactionId]
          : [];

      if (txIds.length === 0) {
        return NextResponse.json({ error: "Selecciona al menos un movimiento bancario." }, { status: 400 });
      }

      const txs = await prisma.bankTransaction.findMany({
        where: { id: { in: txIds } },
      });
      if (txs.length === 0) {
        return NextResponse.json({ error: "Movimientos bancarios no encontrados." }, { status: 404 });
      }

      // Verificar que todos tengan la misma dirección (abono vs cargo) y período abierto
      const firstSign = txs[0].amount > 0;
      for (const tx of txs) {
        if ((tx.amount > 0) !== firstSign) {
          return NextResponse.json(
            { error: "No se pueden combinar abonos y cargos en una misma conciliación." },
            { status: 400 }
          );
        }
        const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
        if (lockErr) {
          return NextResponse.json({ error: lockErr }, { status: 400 });
        }
      }

      const docs = await prisma.document.findMany({
        where: {
          organizationId: orgId,
          id: { in: documentIds },
          status: { notIn: ["BLOCKED", "PAID", "REJECTED", "REVIEW", "PENDING"] },
          duplicateStatus: "NONE",
        },
      });

      if (docs.length === 0) {
        return NextResponse.json(
          { error: "No hay documentos elegibles (los documentos bloqueados, en revisión o duplicados no se pueden conciliar)." },
          { status: 400 }
        );
      }

      const allocMap = new Map<string, number>();
      if (Array.isArray(allocations)) {
        for (const a of allocations) {
          allocMap.set(a.documentId, Math.max(0, Math.round(Number(a.amount || 0))));
        }
      }

      const now = new Date();
      const totalBankAbs = txs.reduce((acc, t) => acc + Math.abs(t.amount), 0);
      const isManyToOne = txs.length > 1;

      // Actualizar cada documento con el monto asignado (soporta pagos parciales)
      const docAllocatedTotals = new Map<string, number>();
      for (const d of docs) {
        const remaining = Math.max(0, d.totalAmount - (d.paidAmount ?? 0));
        const requested = allocMap.has(d.id) ? allocMap.get(d.id)! : remaining;
        const applied = Math.min(remaining, Math.max(0, requested));
        if (applied <= 0) continue;

        docAllocatedTotals.set(d.id, applied);
        const newPaid = (d.paidAmount ?? 0) + applied;
        const newStatus = newPaid >= d.totalAmount ? "PAID" : "PARTIAL";

        await prisma.document.update({
          where: { id: d.id },
          data: {
            paidAmount: Math.min(d.totalAmount, newPaid),
            status: newStatus,
          },
        });
      }

      // Crear registros ReconciliationMatch distribuyendo proporcionalmente si es N:1
      const finalReason = adjustmentReason
        ? `${reason} · Ajuste: ${adjustmentReason}`
        : reason;

      for (const tx of txs) {
        const txRatio = totalBankAbs > 0 ? Math.abs(tx.amount) / totalBankAbs : 1 / txs.length;
        for (const d of docs) {
          const totalDocApplied = docAllocatedTotals.get(d.id) ?? 0;
          if (totalDocApplied <= 0) continue;
          const matchedAmount = isManyToOne
            ? Math.round(totalDocApplied * txRatio)
            : totalDocApplied;

          await prisma.reconciliationMatch.create({
            data: {
              bankTransactionId: tx.id,
              documentId: d.id,
              matchedAmount: Math.max(1, matchedAmount),
              confidence,
              reason: finalReason,
              confirmedByHuman: true,
              createdBy: activeUser,
              adjustmentReason: adjustmentReason || null,
            },
          });
        }

        await prisma.bankTransaction.update({
          where: { id: tx.id },
          data: {
            status: "MATCHED",
            matchLevel: level,
            adjustmentAmount: adjustmentAmount ? Math.round(adjustmentAmount) : null,
            adjustmentReason: adjustmentReason || null,
            notes: note?.trim() || null,
            reconciledAt: now,
            reconciledBy: activeUser,
          },
        });
      }

      let createdRule = null;
      if (learnRule?.pattern && learnRule?.counterpartyRut) {
        createdRule = await prisma.agentMemoryRule.create({
          data: {
            organizationId: orgId,
            pattern: learnRule.pattern.trim(),
            action: `MAP_COUNTERPARTY:${learnRule.counterpartyRut}`,
            description:
              learnRule.description ||
              `Glosa "${learnRule.pattern}" → ${learnRule.counterpartyRut}`,
          },
        });
        if (docs[0]) {
          await prisma.agentTrace.create({
            data: {
              documentId: docs[0].id,
              agentName: "ADMINISTRATOR",
              decision: "LEARNED",
              summary: `Regla guardada en memoria: "${learnRule.pattern}" → ${learnRule.counterpartyRut}.`,
            },
          });
        }
      }

      return NextResponse.json({ ok: true, createdRule, matchedTxs: txs.length });
    }

    // 2b. Desconciliar un movimiento previamente conciliado (revierte pagos parciales y sintéticos)
    if (action === "UNMATCH") {
      const { bankTransactionId } = body as {
        bankTransactionId?: string;
        reason?: string;
      };
      if (!bankTransactionId) {
        return NextResponse.json({ error: "bankTransactionId es obligatorio" }, { status: 400 });
      }

      const tx = await prisma.bankTransaction.findUnique({
        where: { id: bankTransactionId },
      });
      if (!tx) {
        return NextResponse.json({ error: "Movimiento no encontrado" }, { status: 404 });
      }
      const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
      if (lockErr) {
        return NextResponse.json({ error: lockErr }, { status: 400 });
      }

      const matches = await prisma.reconciliationMatch.findMany({
        where: { bankTransactionId },
        include: { document: true },
      });

      await prisma.reconciliationMatch.deleteMany({
        where: { bankTransactionId },
      });

      for (const m of matches) {
        if (
          m.document.docType === "GASTO_BANCARIO" ||
          m.document.docType === "INGRESO_BANCARIO"
        ) {
          await prisma.document.delete({ where: { id: m.documentId } });
        } else {
          // Recalcular paidAmount desde los matches restantes del documento
          const remainingMatches = await prisma.reconciliationMatch.findMany({
            where: { documentId: m.documentId },
          });
          const newPaid = remainingMatches.reduce((acc, rm) => acc + rm.matchedAmount, 0);
          await prisma.document.update({
            where: { id: m.documentId },
            data: {
              paidAmount: newPaid,
              status: newPaid > 0 ? "PARTIAL" : "APPROVED",
            },
          });
        }
      }

      await prisma.bankTransaction.update({
        where: { id: bankTransactionId },
        data: {
          status: "UNMATCHED",
          matchLevel: null,
          txType: "NORMAL",
          adjustmentAmount: null,
          adjustmentReason: null,
          notes: null,
          reconciledAt: null,
          reconciledBy: null,
        },
      });

      return NextResponse.json({ ok: true });
    }

    // 3. Ejecutar Netting (Compensación Cruzada AP - AR)
    if (action === "EXECUTE_NETTING") {
      const { apDocIds, arDocIds, counterpartyName, cashSaved } = body as {
        apDocIds: string[];
        arDocIds: string[];
        counterpartyName: string;
        cashSaved: number;
      };

      const targetDocs = await prisma.document.findMany({
        where: { id: { in: [...apDocIds, ...arDocIds] } },
      });

      for (const d of targetDocs) {
        await prisma.document.update({
          where: { id: d.id },
          data: { status: "PAID", paidAmount: d.totalAmount },
        });
      }

      if (apDocIds[0]) {
        await prisma.agentTrace.create({
          data: {
            documentId: apDocIds[0],
            agentName: "ADMINISTRATOR",
            decision: "PASS",
            summary: `Cruce de saldos ejecutado por ${activeUser} con ${counterpartyName}: compensados $${Number(cashSaved).toLocaleString("es-CL")} sin transferencia bancaria.`,
          },
        });
      }

      return NextResponse.json({ ok: true });
    }

    // 3b. Clasificar CARGO sin factura como Gasto Bancario
    if (action === "CLASSIFY_EXPENSE") {
      const { bankTransactionId, category = "Gastos Generales", note = "" } = body as {
        bankTransactionId: string;
        category?: string;
        note?: string;
      };

      const tx = await prisma.bankTransaction.findUnique({
        where: { id: bankTransactionId },
      });
      if (!tx) {
        return NextResponse.json({ error: "Movimiento no encontrado" }, { status: 404 });
      }
      if (tx.amount > 0) {
        return NextResponse.json(
          { error: "Un abono positivo no puede registrarse como gasto. Usa Ingreso sin factura o Traspaso propio." },
          { status: 400 }
        );
      }
      const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
      if (lockErr) {
        return NextResponse.json({ error: lockErr }, { status: 400 });
      }

      const absAmount = Math.abs(tx.amount);
      const rutGeneric = "00.000.000-0";
      const counterparty = await prisma.counterparty.upsert({
        where: { organizationId_rut: { organizationId: orgId, rut: rutGeneric } },
        update: {},
        create: {
          organizationId: orgId,
          rut: rutGeneric,
          name: "Gastos Bancarios y Directos",
          isSupplier: true,
          cromaRiskLevel: "LOW",
        },
      });

      const doc = await prisma.document.create({
        data: {
          organizationId: orgId,
          direction: "EXPENSE",
          source: "WEB_UPLOAD",
          docType: "GASTO_BANCARIO",
          folio: null,
          issueDate: tx.date,
          netAmount: absAmount,
          taxAmount: 0,
          totalAmount: absAmount,
          paidAmount: absAmount,
          status: "PAID",
          category,
          notes: note || `Gasto directo clasificado desde cartola: ${tx.description}`,
          createdByUserId: auth.user.id,
          counterpartyId: counterparty.id,
        },
      });

      await prisma.reconciliationMatch.create({
        data: {
          bankTransactionId: tx.id,
          documentId: doc.id,
          matchedAmount: absAmount,
          confidence: 1.0,
          reason: `Clasificado como gasto directo (${category})`,
          confirmedByHuman: true,
          createdBy: activeUser,
        },
      });

      await prisma.bankTransaction.update({
        where: { id: tx.id },
        data: {
          status: "MATCHED",
          matchLevel: 4,
          notes: note || null,
          reconciledAt: new Date(),
          reconciledBy: activeUser,
        },
      });

      return NextResponse.json({ ok: true, document: doc });
    }

    // 3c. Clasificar ABONO sin factura como Ingreso Bancario directo
    if (action === "CLASSIFY_INCOME") {
      const { bankTransactionId, category = "Otros Ingresos", note = "" } = body as {
        bankTransactionId: string;
        category?: string;
        note?: string;
      };

      const tx = await prisma.bankTransaction.findUnique({
        where: { id: bankTransactionId },
      });
      if (!tx) {
        return NextResponse.json({ error: "Movimiento no encontrado" }, { status: 404 });
      }
      if (tx.amount < 0) {
        return NextResponse.json(
          { error: "Un cargo negativo no puede registrarse como ingreso. Usa Gasto sin factura." },
          { status: 400 }
        );
      }
      const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
      if (lockErr) {
        return NextResponse.json({ error: lockErr }, { status: 400 });
      }

      const absAmount = Math.abs(tx.amount);
      const rutIncome = "00.000.001-9";
      const counterparty = await prisma.counterparty.upsert({
        where: { organizationId_rut: { organizationId: orgId, rut: rutIncome } },
        update: {},
        create: {
          organizationId: orgId,
          rut: rutIncome,
          name: "Ingresos Bancarios y Otros Abonos",
          isSupplier: false,
          isCustomer: true,
          cromaRiskLevel: "LOW",
        },
      });

      const doc = await prisma.document.create({
        data: {
          organizationId: orgId,
          direction: "AR",
          source: "WEB_UPLOAD",
          docType: "INGRESO_BANCARIO",
          folio: null,
          issueDate: tx.date,
          netAmount: absAmount,
          taxAmount: 0,
          totalAmount: absAmount,
          paidAmount: absAmount,
          status: "PAID",
          category,
          notes: note || `Ingreso directo clasificado desde cartola: ${tx.description}`,
          createdByUserId: auth.user.id,
          counterpartyId: counterparty.id,
        },
      });

      await prisma.reconciliationMatch.create({
        data: {
          bankTransactionId: tx.id,
          documentId: doc.id,
          matchedAmount: absAmount,
          confidence: 1.0,
          reason: `Clasificado como ingreso directo (${category})`,
          confirmedByHuman: true,
          createdBy: activeUser,
        },
      });

      await prisma.bankTransaction.update({
        where: { id: tx.id },
        data: {
          status: "MATCHED",
          matchLevel: 4,
          notes: note || null,
          reconciledAt: new Date(),
          reconciledBy: activeUser,
        },
      });

      return NextResponse.json({ ok: true, document: doc });
    }

    // 3d. Marcar como Traspaso entre Cuentas Propias
    if (action === "MARK_SELF_TRANSFER") {
      const { bankTransactionId, note = "" } = body as {
        bankTransactionId: string;
        note?: string;
      };
      const tx = await prisma.bankTransaction.findUnique({
        where: { id: bankTransactionId },
      });
      if (!tx) {
        return NextResponse.json({ error: "Movimiento no encontrado" }, { status: 404 });
      }
      const lockErr = await assertPeriodOpen(tx.bankAccountId, tx.date);
      if (lockErr) {
        return NextResponse.json({ error: lockErr }, { status: 400 });
      }

      await prisma.bankTransaction.update({
        where: { id: tx.id },
        data: {
          status: "MATCHED",
          matchLevel: 1,
          txType: "SELF_TRANSFER",
          notes: note.trim() || "Traspaso interno entre cuentas propias de la empresa",
          reconciledAt: new Date(),
          reconciledBy: activeUser,
        },
      });

      return NextResponse.json({ ok: true });
    }

    // 4. Gestión de Reglas Recordadas (Editar / Eliminar)
    if (action === "DELETE_RULE") {
      const { ruleId } = body as { ruleId: string };
      if (!ruleId) return NextResponse.json({ error: "ruleId requerido" }, { status: 400 });
      await prisma.agentMemoryRule.delete({ where: { id: ruleId } });
      return NextResponse.json({ ok: true });
    }

    if (action === "UPDATE_RULE") {
      const { ruleId, pattern, description } = body as {
        ruleId: string;
        pattern: string;
        description: string;
      };
      if (!ruleId || !pattern?.trim()) {
        return NextResponse.json({ error: "ruleId y pattern requeridos" }, { status: 400 });
      }
      const updated = await prisma.agentMemoryRule.update({
        where: { id: ruleId },
        data: {
          pattern: pattern.trim(),
          description: description?.trim() || pattern.trim(),
        },
      });
      return NextResponse.json({ ok: true, rule: updated });
    }

    // 5. Cuadratura de saldos y Cierre / Reapertura de Período
    if (action === "UPDATE_PERIOD_BALANCE") {
      const { bankAccountId, periodKey, statementBalance } = body as {
        bankAccountId: string;
        periodKey: string;
        statementBalance: number;
      };
      if (!bankAccountId || !periodKey) {
        return NextResponse.json({ error: "Cuenta y período son obligatorios" }, { status: 400 });
      }
      const rounded = Math.round(Number(statementBalance));
      const period = await prisma.reconciliationPeriod.upsert({
        where: { bankAccountId_periodKey: { bankAccountId, periodKey } },
        update: { statementBalance: rounded },
        create: {
          bankAccountId,
          periodKey,
          status: "OPEN",
          statementBalance: rounded,
        },
      });
      await prisma.bankAccount.update({
        where: { id: bankAccountId },
        data: { statementEndingBalance: rounded },
      });
      return NextResponse.json({ ok: true, period });
    }

    if (action === "CLOSE_PERIOD") {
      const { bankAccountId, periodKey, notes } = body as {
        bankAccountId: string;
        periodKey: string;
        notes?: string;
      };
      if (!bankAccountId || !periodKey) {
        return NextResponse.json({ error: "Cuenta y período son obligatorios" }, { status: 400 });
      }
      const period = await prisma.reconciliationPeriod.upsert({
        where: { bankAccountId_periodKey: { bankAccountId, periodKey } },
        update: {
          status: "CLOSED",
          closedAt: new Date(),
          closedBy: activeUser,
          notes: notes?.trim() || null,
        },
        create: {
          bankAccountId,
          periodKey,
          status: "CLOSED",
          closedAt: new Date(),
          closedBy: activeUser,
          notes: notes?.trim() || null,
        },
      });
      await recordAuditLog({
        organizationId: orgId,
        userId: auth.user.id,
        userName: auth.user.name,
        userRole: auth.user.role,
        action: "PERIOD_CLOSED",
        entityType: "PERIOD",
        entityId: period.id,
        summary: `Período contable ${periodKey} cerrado por ${activeUser}.`,
      });
      return NextResponse.json({ ok: true, period });
    }

    if (action === "REOPEN_PERIOD") {
      const { bankAccountId, periodKey } = body as {
        bankAccountId: string;
        periodKey: string;
      };
      if (!bankAccountId || !periodKey) {
        return NextResponse.json({ error: "Cuenta y período son obligatorios" }, { status: 400 });
      }
      const period = await prisma.reconciliationPeriod.upsert({
        where: { bankAccountId_periodKey: { bankAccountId, periodKey } },
        update: { status: "OPEN", closedAt: null, closedBy: null },
        create: { bankAccountId, periodKey, status: "OPEN" },
      });
      return NextResponse.json({ ok: true, period });
    }

    // 6. Previsualización de Cartola (Excel .xlsx/.xls o CSV) con transformación automática IA + duplicados
    if (action === "PREVIEW_RAW_CSV") {
      const { csvText, fileBase64, fileName, bankAccountId, bankStrategyId } = body as {
        csvText?: string;
        fileBase64?: string;
        fileName?: string;
        bankAccountId?: string;
        bankStrategyId?: string;
      };

      const isExcel =
        Boolean(fileBase64) && /\.(xlsx|xls)$/i.test(fileName ?? "");

      const rawText = isExcel
        ? extractTextFromExcelBase64(fileBase64!)
        : (csvText ?? "");

      if (!rawText || !rawText.trim()) {
        return NextResponse.json(
          { error: "Archivo vacío o sin filas legibles." },
          { status: 400 }
        );
      }

      let parsed = parseChileanBankCsv(rawText, bankStrategyId);
      let transformedByAI = false;

      // Si el parser determinístico no reconoce el formato (ej. Excel con columnas distintas o CSV no estándar),
      // usamos AI SDK `generateObject` con Gemini para transformarlo al formato esperado.
      if (parsed.rows.length === 0) {
        parsed = await transformBankStatementWithAI(rawText, fileName || "cartola");
        transformedByAI = true;
      }

      if (parsed.rows.length === 0) {
        return NextResponse.json(
          { error: "No se encontraron movimientos bancarios válidos en el archivo." },
          { status: 400 }
        );
      }

      const existing = await prisma.bankTransaction.findMany({
        where: { organizationId: orgId, ...(bankAccountId ? { bankAccountId } : {}) },
      });

      const existingKeys = new Set(
        existing.map(
          (e) =>
            `${e.date.toISOString().slice(0, 10)}|${e.amount}|${normalizeDesc(
              e.description.replace(/^\[Traspaso propio\]\s*/i, "")
            )}`
        )
      );

      const previewRows = parsed.rows.map((r, idx) => {
        const isoDay = String(r.date || "").slice(0, 10);
        const key = `${isoDay}|${r.amount}|${normalizeDesc(r.description)}`;
        const isDuplicate = existingKeys.has(key);
        return {
          index: idx,
          date: isoDay,
          description: r.description,
          amount: r.amount,
          isSelfTransfer: r.isSelfTransfer,
          isDuplicate,
        };
      });

      return NextResponse.json({
        ok: true,
        transformedByAI,
        rows: previewRows,
        duplicateCount: previewRows.filter((r) => r.isDuplicate).length,
        selfTransferCount: previewRows.filter((r) => r.isSelfTransfer).length,
        statement: {
          bankName: parsed.bankName,
          accountNumber: parsed.accountNumber,
          holderName: parsed.holderName,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          finalBalance: parsed.finalBalance,
        },
      });
    }

    // 7. Cargar movimientos de cartola (Excel transformado con IA o CSV) con cuenta destino + skipDuplicates
    if (action === "UPLOAD_RAW_CSV") {
      const {
        csvText,
        fileBase64,
        fileName,
        parsedRows,
        statementMeta,
        bankAccountId,
        skipDuplicates = true,
        replaceExisting = false,
        bankStrategyId,
      } = body as {
        csvText?: string;
        fileBase64?: string;
        fileName?: string;
        parsedRows?: Array<{
          date: string;
          description: string;
          amount: number;
          isSelfTransfer?: boolean;
        }>;
        statementMeta?: {
          bankName?: string;
          accountNumber?: string;
          holderName?: string;
          periodStart?: string;
          periodEnd?: string;
          finalBalance?: number;
        };
        bankAccountId?: string;
        skipDuplicates?: boolean;
        replaceExisting?: boolean;
        bankStrategyId?: string;
      };

      let rowsSource: Array<{
        date: string;
        description: string;
        amount: number;
        isSelfTransfer: boolean;
      }> = [];
      let statementInfo = statementMeta ?? {};

      if (Array.isArray(parsedRows) && parsedRows.length > 0) {
        rowsSource = parsedRows.map((r) => ({
          date: String(r.date || "").slice(0, 10),
          description: String(r.description || "Movimiento bancario").trim(),
          amount: Math.round(Number(r.amount || 0)),
          isSelfTransfer: Boolean(r.isSelfTransfer),
        }));
      } else {
        const isExcel =
          Boolean(fileBase64) && /\.(xlsx|xls)$/i.test(fileName ?? "");
        const rawText = isExcel
          ? extractTextFromExcelBase64(fileBase64!)
          : (csvText ?? "");
        if (!rawText.trim()) {
          return NextResponse.json({ error: "Archivo vacío" }, { status: 400 });
        }
        let parsed = parseChileanBankCsv(rawText, bankStrategyId);
        if (parsed.rows.length === 0) {
          parsed = await transformBankStatementWithAI(rawText, fileName || "cartola");
        }
        rowsSource = parsed.rows;
        statementInfo = {
          bankName: parsed.bankName,
          accountNumber: parsed.accountNumber,
          holderName: parsed.holderName,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          finalBalance: parsed.finalBalance,
        };
      }

      if (rowsSource.length === 0) {
        return NextResponse.json(
          { error: "No se encontraron movimientos válidos en la cartola." },
          { status: 400 }
        );
      }

      let targetAccountId = bankAccountId;
      if (!targetAccountId || targetAccountId === "ALL") {
        const firstAcc = await prisma.bankAccount.findFirst({
          where: { organizationId: orgId },
          orderBy: { createdAt: "asc" },
        });
        targetAccountId = firstAcc?.id;
      }

      if (replaceExisting && targetAccountId) {
        const oldTxs = await prisma.bankTransaction.findMany({
          where: { organizationId: orgId, bankAccountId: targetAccountId },
          select: { id: true },
        });
        await prisma.reconciliationMatch.deleteMany({
          where: { bankTransactionId: { in: oldTxs.map((t) => t.id) } },
        });
        await prisma.bankTransaction.deleteMany({
          where: { organizationId: orgId, bankAccountId: targetAccountId },
        });
      }

      const existing = await prisma.bankTransaction.findMany({
        where: { organizationId: orgId, ...(targetAccountId ? { bankAccountId: targetAccountId } : {}) },
      });
      const existingKeys = new Set(
        existing.map(
          (e) =>
            `${e.date.toISOString().slice(0, 10)}|${e.amount}|${normalizeDesc(
              e.description.replace(/^\[Traspaso propio\]\s*/i, "")
            )}`
        )
      );

      const toSafeUtcDate = (raw: string) => {
        const isoDay = String(raw || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
          return new Date(`${isoDay}T12:00:00Z`);
        }
        return new Date(raw);
      };

      const rowsToInsert = rowsSource.filter((r) => {
        if (!skipDuplicates) return true;
        const isoDay = String(r.date || "").slice(0, 10);
        const key = `${isoDay}|${r.amount}|${normalizeDesc(r.description)}`;
        return !existingKeys.has(key);
      });

      const skippedDuplicates = rowsSource.length - rowsToInsert.length;

      if (rowsToInsert.length > 0) {
        await prisma.bankTransaction.createMany({
          data: rowsToInsert.map((r) => ({
            organizationId: orgId,
            bankAccountId: targetAccountId ?? null,
            date: toSafeUtcDate(r.date),
            description: r.isSelfTransfer
              ? `[Traspaso propio] ${r.description}`
              : r.description,
            amount: r.amount,
            status: r.isSelfTransfer ? "MATCHED" : "UNMATCHED",
            matchLevel: r.isSelfTransfer ? 1 : null,
            txType: r.isSelfTransfer ? "SELF_TRANSFER" : "NORMAL",
            reconciledAt: r.isSelfTransfer ? new Date() : null,
            reconciledBy: r.isSelfTransfer ? "Importación Cartola" : null,
          })),
        });
      }

      if (targetAccountId && typeof statementInfo.finalBalance === "number") {
        const roundedFinal = Math.round(statementInfo.finalBalance);
        await prisma.bankAccount.update({
          where: { id: targetAccountId },
          data: { statementEndingBalance: roundedFinal },
        });
        const periodSource =
          statementInfo.periodEnd ||
          rowsSource[rowsSource.length - 1]?.date ||
          new Date().toISOString().slice(0, 10);
        const pk = String(periodSource).slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(pk)) {
          await prisma.reconciliationPeriod.upsert({
            where: { bankAccountId_periodKey: { bankAccountId: targetAccountId, periodKey: pk } },
            update: { statementBalance: roundedFinal },
            create: {
              bankAccountId: targetAccountId,
              periodKey: pk,
              status: "OPEN",
              statementBalance: roundedFinal,
            },
          });
        }
      }

      const selfTransfers = rowsToInsert.filter((r) => r.isSelfTransfer).length;
      return NextResponse.json({
        ok: true,
        inserted: rowsToInsert.length,
        skippedDuplicates,
        selfTransfers,
        statement: statementInfo,
      });
    }

    return NextResponse.json({ error: "Acción no soportada" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
