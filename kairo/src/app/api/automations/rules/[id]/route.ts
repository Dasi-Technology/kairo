import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAuditLog, requireAuth } from "@/lib/auth";
import { serializeAutomationRule } from "@/lib/automation-runner";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;
  const { id } = await context.params;

  const existing = await prisma.automationRule.findFirst({
    where: { id, organizationId: orgId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Atajo no encontrado." }, { status: 404 });
  }

  try {
    const body = await req.json();
    const updated = await prisma.automationRule.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: String(body.name).trim() || existing.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description ? String(body.description).trim() : null }
          : {}),
        ...(body.icon !== undefined ? { icon: String(body.icon) } : {}),
        ...(body.color !== undefined ? { color: String(body.color) } : {}),
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(body.triggerType !== undefined ? { triggerType: String(body.triggerType) } : {}),
        ...(body.triggerConfig !== undefined
          ? { triggerConfig: JSON.stringify(body.triggerConfig) }
          : {}),
        ...(body.conditions !== undefined
          ? { conditionsJson: JSON.stringify(Array.isArray(body.conditions) ? body.conditions : []) }
          : {}),
        ...(body.actions !== undefined
          ? { actionsJson: JSON.stringify(Array.isArray(body.actions) ? body.actions : []) }
          : {}),
      },
    });

    await recordAuditLog({
      organizationId: orgId,
      userId: auth.user.id,
      userName: auth.user.name,
      userRole: auth.user.role,
      action: "AUTOMATION_RULE_UPDATED",
      entityType: "AUTOMATION",
      entityId: updated.id,
      summary: `Atajo "${updated.name}" actualizado (${updated.enabled ? "Activo" : "Pausado"}).`,
    });

    return NextResponse.json({ rule: serializeAutomationRule(updated) });
  } catch (error) {
    console.error("PATCH /api/automations/rules/[id] error:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const orgId = auth.organization.id;
  const { id } = await context.params;

  const existing = await prisma.automationRule.findFirst({
    where: { id, organizationId: orgId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Atajo no encontrado." }, { status: 404 });
  }

  await prisma.automationRule.delete({ where: { id } });

  await recordAuditLog({
    organizationId: orgId,
    userId: auth.user.id,
    userName: auth.user.name,
    userRole: auth.user.role,
    action: "AUTOMATION_RULE_DELETED",
    entityType: "AUTOMATION",
    entityId: id,
    summary: `Atajo "${existing.name}" eliminado.`,
  });

  return NextResponse.json({ ok: true });
}
