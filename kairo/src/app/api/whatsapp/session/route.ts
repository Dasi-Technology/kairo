import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { safeJsonParse } from "@/lib/format";
import { getSessionFromRequest, verifyWebhookSecret } from "@/lib/auth";

export interface WhatsAppLogEntry {
  time: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
}

function sanitizeLogMessage(msg: string): string {
  if (!msg) return "";
  if (
    msg.includes('{"error":') ||
    msg.includes("models/gemini-") ||
    msg.includes("is no longer available") ||
    msg.includes("NOT_FOUND")
  ) {
    return "Error temporal al analizar comprobante con IA. El documento quedó guardado para completar manualmente en Facturas → WhatsApp.";
  }
  if (msg.length > 220) {
    return `${msg.slice(0, 217)}...`;
  }
  return msg;
}

async function serializeSession(session: {
  id: string;
  status: string;
  phoneNumber: string | null;
  accountName: string | null;
  qrRaw: string | null;
  logsJson: string | null;
  updatedAt: Date;
}) {
  let qrDataUrl: string | null = null;
  if (session.status === "QR_READY" && session.qrRaw) {
    qrDataUrl = await QRCode.toDataURL(session.qrRaw, {
      width: 240,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    });
  }
  const rawLogs = safeJsonParse<WhatsAppLogEntry[]>(session.logsJson, []);
  const logs = rawLogs.map((l) => ({
    ...l,
    message: sanitizeLogMessage(l.message),
  }));
  return {
    status: session.status,
    phoneNumber: session.phoneNumber,
    accountName: session.accountName,
    qrDataUrl,
    logs,
    updatedAt: session.updatedAt,
  };
}

function appendLog(
  existingJson: string | null | undefined,
  entry?: { level?: WhatsAppLogEntry["level"]; message?: string }
): string {
  const list = safeJsonParse<WhatsAppLogEntry[]>(existingJson, []);
  if (entry?.message) {
    list.unshift({
      time: new Date().toLocaleTimeString("es-CL", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      level: entry.level ?? "info",
      message: entry.message,
    });
  }
  return JSON.stringify(list.slice(0, 40));
}

async function resolveOrgId(req: NextRequest): Promise<string | null> {
  if (verifyWebhookSecret(req)) {
    const first = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
    return first?.id ?? null;
  }
  const auth = await getSessionFromRequest(req);
  return auth?.organization.id ?? null;
}

export async function GET(req: NextRequest) {
  const organizationId = await resolveOrgId(req);
  if (!organizationId) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  let session = await prisma.whatsAppSession.findUnique({
    where: { organizationId },
  });

  if (!session) {
    session = await prisma.whatsAppSession.create({
      data: {
        organizationId,
        status: "DISCONNECTED",
        qrRaw: null,
        logsJson: "[]",
      },
    });
  }

  return NextResponse.json({ session: await serializeSession(session) });
}

export async function POST(req: NextRequest) {
  const organizationId = await resolveOrgId(req);
  if (!organizationId) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { action, qr, phoneNumber, accountName, status, log } = body as {
      action?: string;
      qr?: string | null;
      phoneNumber?: string | null;
      accountName?: string | null;
      status?: string;
      log?: { level?: WhatsAppLogEntry["level"]; message?: string };
    };

    const current = await prisma.whatsAppSession.findUnique({
      where: { organizationId },
    });

    if (action === "UPDATE_FROM_WORKER") {
      const nextLogs = appendLog(current?.logsJson, log);
      const updated = await prisma.whatsAppSession.upsert({
        where: { organizationId },
        update: {
          status: status || (qr ? "QR_READY" : current?.status || "DISCONNECTED"),
          qrRaw: qr !== undefined ? qr : current?.qrRaw ?? null,
          phoneNumber: phoneNumber !== undefined ? phoneNumber : current?.phoneNumber ?? null,
          accountName: accountName !== undefined ? accountName : current?.accountName ?? null,
          logsJson: nextLogs,
        },
        create: {
          organizationId,
          status: status || (qr ? "QR_READY" : "DISCONNECTED"),
          qrRaw: qr ?? null,
          phoneNumber: phoneNumber ?? null,
          accountName: accountName ?? null,
          logsJson: nextLogs,
        },
      });
      return NextResponse.json({ session: await serializeSession(updated) });
    }

    if (action === "APPEND_LOG") {
      const nextLogs = appendLog(current?.logsJson, log);
      const updated = await prisma.whatsAppSession.upsert({
        where: { organizationId },
        update: { logsJson: nextLogs },
        create: { organizationId, status: "DISCONNECTED", logsJson: nextLogs },
      });
      return NextResponse.json({ session: await serializeSession(updated) });
    }

    if (action === "CLEAR_LOGS") {
      const updated = await prisma.whatsAppSession.upsert({
        where: { organizationId },
        update: { logsJson: "[]" },
        create: { organizationId, status: "DISCONNECTED", logsJson: "[]" },
      });
      return NextResponse.json({ session: await serializeSession(updated) });
    }

    if (action === "DISCONNECT") {
      const nextLogs = appendLog(current?.logsJson, {
        level: "warn",
        message: "Desvinculación solicitada desde Configuración.",
      });
      const updated = await prisma.whatsAppSession.upsert({
        where: { organizationId },
        update: {
          status: "DISCONNECT_REQUESTED",
          qrRaw: null,
          phoneNumber: null,
          accountName: null,
          logsJson: nextLogs,
        },
        create: {
          organizationId,
          status: "DISCONNECT_REQUESTED",
          logsJson: nextLogs,
        },
      });
      return NextResponse.json({ session: await serializeSession(updated) });
    }

    return NextResponse.json({ error: "Acción no soportada" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
