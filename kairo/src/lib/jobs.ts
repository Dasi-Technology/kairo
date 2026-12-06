import { prisma } from "./prisma";
import {
  auditCounterpartyWithCroma,
  CromaAuditReport,
  exploreCorporateGraphWithCroma,
  isGenericCompanyName,
} from "./croma";
import { safeJsonParse, formatRiskLevelLabel } from "./format";
import { recordAuditLog } from "./auth";

export type JobType = "CROMA_AUDIT" | "CROMA_GRAPH";

export async function enqueueBackgroundJob(params: {
  organizationId: string;
  type: JobType;
  payload: Record<string, unknown>;
  createdBy?: string;
  maxAttempts?: number;
}) {
  const job = await prisma.backgroundJob.create({
    data: {
      organizationId: params.organizationId,
      type: params.type,
      status: "QUEUED",
      payloadJson: JSON.stringify(params.payload),
      maxAttempts: params.maxAttempts ?? 3,
      createdBy: params.createdBy ?? "Sistema",
    },
  });

  // Lanzar procesamiento asíncrono sin bloquear la respuesta HTTP
  setImmediate(() => {
    processBackgroundJob(job.id).catch((err) => {
      console.error(`[BackgroundJob ${job.id}] Unhandled error:`, err);
    });
  });

  return job;
}

export async function processBackgroundJob(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === "COMPLETED" || job.status === "RUNNING") return job;

  const attemptNum = job.attempts + 1;
  await prisma.backgroundJob.update({
    where: { id: jobId },
    data: {
      status: "RUNNING",
      attempts: attemptNum,
      startedAt: new Date(),
      lastError: null,
    },
  });

  try {
    const payload = safeJsonParse<Record<string, unknown>>(job.payloadJson, {});
    let result: unknown = null;

    if (job.type === "CROMA_AUDIT") {
      const supplierId = String(payload.supplierId ?? "");
      const supplier = await prisma.counterparty.findFirst({
        where: { id: supplierId, organizationId: job.organizationId },
      });
      if (!supplier) throw new Error("Proveedor no encontrado para auditoría.");

      const report = await auditCounterpartyWithCroma(supplier.rut, supplier.name);
      const shouldUpdateName =
        isGenericCompanyName(supplier.name) && !isGenericCompanyName(report.resolvedName);

      await prisma.counterparty.update({
        where: { id: supplier.id },
        data: {
          ...(shouldUpdateName ? { name: report.resolvedName } : {}),
          cromaRiskLevel: report.riskLevel,
          cromaReportJson: JSON.stringify(report),
          cromaCheckedAt: new Date(),
        },
      });

      await recordAuditLog({
        organizationId: job.organizationId,
        userName: job.createdBy ?? "Sistema",
        userRole: "SYSTEM",
        action: "JOB_CROMA_AUDIT_COMPLETED",
        entityType: "SUPPLIER",
        entityId: supplier.id,
        summary: `Antecedentes actualizados para ${supplier.name} · Riesgo ${formatRiskLevelLabel(report.riskLevel)}.`,
      });

      result = { supplierId: supplier.id, riskLevel: report.riskLevel, riskScore: report.riskScore };
    } else if (job.type === "CROMA_GRAPH") {
      const supplierId = String(payload.supplierId ?? "");
      const supplier = await prisma.counterparty.findFirst({
        where: { id: supplierId, organizationId: job.organizationId },
      });
      if (!supplier) throw new Error("Proveedor no encontrado para malla societaria.");

      const report = safeJsonParse<CromaAuditReport | null>(supplier.cromaReportJson, null);
      const graph = await exploreCorporateGraphWithCroma(
        supplier.rut,
        supplier.name,
        report?.siiProfile?.primaryProfileUrl ?? null
      );

      await prisma.counterparty.update({
        where: { id: supplier.id },
        data: { corporateGraphJson: JSON.stringify(graph) },
      });

      result = { supplierId: supplier.id, nodesCount: graph.nodes.length };
    } else {
      throw new Error(`Tipo de job no soportado: ${job.type}`);
    }

    return await prisma.backgroundJob.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        resultJson: JSON.stringify(result),
        completedAt: new Date(),
      },
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const willRetry = attemptNum < job.maxAttempts;
    const backoffMs = Math.min(30000, attemptNum * 5000);

    const updated = await prisma.backgroundJob.update({
      where: { id: jobId },
      data: {
        status: willRetry ? "QUEUED" : "FAILED",
        lastError: errMsg.slice(0, 500),
        runAfter: willRetry ? new Date(Date.now() + backoffMs) : new Date(),
      },
    });

    if (willRetry) {
      setTimeout(() => {
        processBackgroundJob(jobId).catch(() => {});
      }, backoffMs);
    }

    return updated;
  }
}
