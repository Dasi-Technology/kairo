import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { executeAutomationRule } from "@/lib/automation-runner";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { auth, errorResponse } = await requireAuth(req, {
    roles: ["ADMIN", "TREASURER", "APPROVER"],
  });
  if (errorResponse) return errorResponse;
  const { id } = await context.params;

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = Boolean(body?.dryRun);

    const result = await executeAutomationRule({
      ruleId: id,
      organizationId: auth.organization.id,
      organizationName: auth.organization.name,
      userId: auth.user.id,
      userName: auth.user.name,
      userEmail: auth.user.email,
      userRole: auth.user.role,
      origin: req.nextUrl.origin,
      dryRun,
    });

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error("POST /api/automations/rules/[id]/run error:", error);
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
