import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import {
  ensureStarterAutomations,
  serializeAutomationRule,
} from "@/lib/automation-runner";
import { safeJsonParse } from "@/lib/format";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  await ensureStarterAutomations(orgId, auth.user.name);

  const [rules, recentJobs] = await Promise.all([
    prisma.automationRule.findMany({
      where: { organizationId: orgId },
      orderBy: [{ enabled: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.backgroundJob.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { type: { startsWith: "SHORTCUT:" } },
          { type: { in: ["SMART_DUNNING", "FUND_CLOSING_REMINDER", "PRE_PAYROLL_CROMA_WATCH"] } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  return NextResponse.json({
    rules: rules.map(serializeAutomationRule),
    recentRuns: recentJobs.map((j) => ({
      id: j.id,
      type: j.type,
      status: j.status,
      createdBy: j.createdBy,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
      result: safeJsonParse(j.resultJson, null),
    })),
  });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;

  try {
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const triggerType = String(body.triggerType ?? "AR_INVOICE_DUE");
    if (!name) {
      return NextResponse.json({ error: "El nombre del atajo es obligatorio." }, { status: 400 });
    }

    const created = await prisma.automationRule.create({
      data: {
        organizationId: orgId,
        name,
        description: body.description ? String(body.description).trim() : null,
        icon: String(body.icon ?? "zap"),
        color: String(body.color ?? "blue"),
        enabled: body.enabled !== false,
        triggerType,
        triggerConfig: JSON.stringify(body.triggerConfig ?? {}),
        conditionsJson: JSON.stringify(Array.isArray(body.conditions) ? body.conditions : []),
        actionsJson: JSON.stringify(Array.isArray(body.actions) ? body.actions : []),
        createdBy: auth.user.name,
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "AUTOMATION_RULE_CREATED",
      entityType: "AUTOMATION",
      entityId: created.id,
      summary: `Automatización creada: "${created.name}".`,
    });

    return NextResponse.json({ rule: serializeAutomationRule(created) }, { status: 201 });
  } catch (error) {
    console.error("POST /api/automations/rules error:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
