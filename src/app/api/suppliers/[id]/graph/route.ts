import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exploreCorporateGraphWithCroma, CromaAuditReport } from "@/lib/croma";
import { safeJsonParse } from "@/lib/format";
import { requireAuth } from "@/lib/auth";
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
    const forceRefresh = Boolean(body?.forceRefresh);
    const runAsync =
      req.nextUrl.searchParams.get("async") === "true" || Boolean(body?.async);

    const supplier = await prisma.counterparty.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!supplier) {
      return NextResponse.json({ error: "Proveedor no encontrado" }, { status: 404 });
    }

    if (supplier.corporateGraphJson && !forceRefresh) {
      const cachedGraph = safeJsonParse<{
        rootRut: string;
        rootName: string;
        generatedAt: string;
        nodes: Array<{
          id: string;
          name: string;
          rut: string | null;
          depth: number;
          [k: string]: unknown;
        }>;
        edges: Array<{ from: string; to: string; relation: string }>;
      } | null>(supplier.corporateGraphJson, null);

      if (cachedGraph) {
        const rootRutClean = supplier.rut.replace(/[^0-9kK]/g, "").toUpperCase();
        const rootNameNorm = supplier.name.trim().toLowerCase();
        cachedGraph.nodes = cachedGraph.nodes.filter((n) => {
          if (n.depth === 0) return true;
          const nRut = (n.rut ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
          if (nRut && nRut === rootRutClean) return false;
          if (n.name.trim().toLowerCase() === rootNameNorm) return false;
          return true;
        });
        const validIds = new Set(cachedGraph.nodes.map((n) => n.id));
        cachedGraph.edges = cachedGraph.edges.filter(
          (e) => validIds.has(e.from) && validIds.has(e.to) && e.from !== e.to
        );
      }

      return NextResponse.json({
        graph: cachedGraph,
        cached: true,
      });
    }

    if (runAsync) {
      const job = await enqueueBackgroundJob({
        organizationId: orgId,
        type: "CROMA_GRAPH",
        payload: { supplierId: supplier.id },
        createdBy: auth.user.name,
      });
      return NextResponse.json({ queued: true, job }, { status: 202 });
    }

    const report = safeJsonParse<CromaAuditReport | null>(supplier.cromaReportJson, null);
    const profileUrl = report?.siiProfile?.primaryProfileUrl ?? null;

    const graph = await exploreCorporateGraphWithCroma(
      supplier.rut,
      supplier.name,
      profileUrl
    );

    await prisma.counterparty.update({
      where: { id },
      data: { corporateGraphJson: JSON.stringify(graph) },
    });

    return NextResponse.json({ graph, cached: false });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
