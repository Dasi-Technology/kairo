import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { processBackgroundJob } from "@/lib/jobs";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const jobId = req.nextUrl.searchParams.get("id");
  if (jobId) {
    const job = await prisma.backgroundJob.findFirst({
      where: { id: jobId, organizationId: auth.organization.id },
    });
    if (!job) {
      return NextResponse.json({ error: "Trabajo no encontrado." }, { status: 404 });
    }
    return NextResponse.json({ job });
  }

  const jobs = await prisma.backgroundJob.findMany({
    where: { organizationId: auth.organization.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return NextResponse.json({ jobs });
}

export async function POST(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const jobId = String(body.jobId ?? "");
    if (!jobId) {
      return NextResponse.json({ error: "jobId es obligatorio." }, { status: 400 });
    }

    const existing = await prisma.backgroundJob.findFirst({
      where: { id: jobId, organizationId: auth.organization.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Trabajo no encontrado." }, { status: 404 });
    }

    await prisma.backgroundJob.update({
      where: { id: jobId },
      data: { status: "QUEUED", attempts: 0, lastError: null },
    });

    const processed = await processBackgroundJob(jobId);
    return NextResponse.json({ job: processed });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
