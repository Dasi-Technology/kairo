import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const limit = Math.min(200, Math.max(10, Number(req.nextUrl.searchParams.get("limit") ?? 50)));
  const logs = await prisma.auditLog.findMany({
    where: { organizationId: auth.organization.id },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return NextResponse.json({ logs });
}
