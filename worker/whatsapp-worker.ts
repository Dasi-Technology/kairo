import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Client, LocalAuth } from "whatsapp-web.js";
import { generateObject } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";

const APP_BASE_URL = process.env.KAIRO_BASE_URL || "http://localhost:3000";
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "kairo-local-webhook-secret";
const CHROME_PATH =
  process.env.PUPPETEER_EXECUTABLE_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const AUTH_PATH = path.resolve(process.cwd(), ".wwebjs_auth");

const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_BYTES = 10 * 1024 * 1024; // 10 MiB

type LogLevel = "info" | "success" | "warn" | "error";

async function reportState(payload: {
  status?: "DISCONNECTED" | "QR_READY" | "CONNECTED";
  qr?: string | null;
  phoneNumber?: string | null;
  accountName?: string | null;
  log?: { level: LogLevel; message: string };
}) {
  if (payload.log) {
    console.log(`[Kairo WhatsApp] [${payload.log.level.toUpperCase()}] ${payload.log.message}`);
  }
  try {
    await fetch(`${APP_BASE_URL}/api/whatsapp/session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-kairo-webhook-secret": WEBHOOK_SECRET,
      },
      body: JSON.stringify({
        action: payload.status ? "UPDATE_FROM_WORKER" : "APPEND_LOG",
        ...payload,
      }),
    });
  } catch (err) {
    console.error("[Kairo WhatsApp] No se pudo reportar a la app:", err);
  }
}

const invoiceExtractionSchema = z.object({
  tipo_documento: z.enum(["FACTURA", "BOLETA", "NC"]).nullable(),
  rut_emisor: z.string().nullable(),
  razon_social: z.string().nullable(),
  folio: z.string().nullable(),
  fecha: z.string().nullable(),
  monto_neto: z.number().int().nullable(),
  iva: z.number().int().nullable(),
  monto_total: z.number().int().nullable(),
  moneda: z.string().default("CLP"),
  tiene_timbre_sii: z.boolean().default(false),
  resolucion_sii: z.string().nullable(),
  referencia_oc: z.string().nullable(),
});

async function extractInvoiceWithGemini(
  base64Data: string,
  mimeType: string
): Promise<Record<string, unknown>> {
  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Falta GEMINI_API_KEY en .env");
  }
  const google = createGoogleGenerativeAI({ apiKey });
  const modelName = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  const prompt = `Eres un extractor de facturas y boletas chilenas.
Extrae los datos visibles del documento adjunto con precisión:
- tipo_documento: "FACTURA", "BOLETA" o "NC"
- rut_emisor: formato "XX.XXX.XXX-X" o null si no es legible
- razon_social: nombre del comercio o proveedor o null
- folio: número de folio/boleta como string o null
- fecha: "YYYY-MM-DD" o null
- monto_neto, iva, monto_total: números enteros en CLP o null
- moneda: "CLP"
- tiene_timbre_sii: true si se ve el código de barras 2D Timbre Electrónico SII
- resolucion_sii: ej. "Res. 80 del 22-08-2014" o null
- referencia_oc: ej. "Orden de Compra 25099" o null si no aparece
Omite datos personales del comprador. Si un campo no es legible o no existe, usa null.`;

  const { object } = await generateObject({
    model: google(modelName),
    schema: invoiceExtractionSchema,
    temperature: 0.1,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "file",
            data: Buffer.from(base64Data, "base64"),
            mediaType: mimeType,
          },
        ],
      },
    ],
  });

  return object as Record<string, unknown>;
}

async function main() {
  await reportState({
    status: "DISCONNECTED",
    qr: null,
    phoneNumber: null,
    accountName: null,
    log: {
      level: "info",
      message: "Iniciando canal de recepción por WhatsApp...",
    },
  });

  const client = new Client({
    authStrategy: new LocalAuth({
      clientId: "kairo-main",
      dataPath: AUTH_PATH,
    }),
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    bypassCSP: true,
    takeoverOnConflict: true,
    takeoverTimeoutMs: 10000,
    authTimeoutMs: 60000,
    puppeteer: {
      headless: true,
      executablePath: CHROME_PATH,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
        "--window-size=1280,800",
      ],
    },
  });

  let qrCount = 0;

  client.on("loading_screen", async (percent, message) => {
    if (percent === "0" || percent === "100") {
      await reportState({
        log: { level: "info", message: `Conectando canal WhatsApp (${percent}%)...` },
      });
    }
  });

  client.on("qr", async (qr) => {
    qrCount++;
    await reportState({
      status: "QR_READY",
      qr,
      log: {
        level: "info",
        message:
          qrCount === 1
            ? "Código QR generado y listo para escanear."
            : `Código QR renovado (#${qrCount}).`,
      },
    });
  });

  client.on("authenticated", async () => {
    qrCount = 0;
    await reportState({
      log: {
        level: "success",
        message: "Teléfono autenticado correctamente. Sincronizando sesión...",
      },
    });
  });

  client.on("auth_failure", async (msg) => {
    await reportState({
      status: "DISCONNECTED",
      qr: null,
      log: {
        level: "error",
        message: `Error de autenticación: ${msg}`,
      },
    });
  });

  client.on("change_state", async (state) => {
    const label =
      state === "CONNECTED"
        ? "Conectado"
        : state === "OPENING"
        ? "Conectando"
        : state === "PAIRING"
        ? "Vinculando teléfono"
        : "Actualizado";
    await reportState({
      log: { level: "info", message: `Estado del canal: ${label}.` },
    });
  });

  client.on("ready", async () => {
    const phone = client.info?.wid?.user ? `+${client.info.wid.user}` : null;
    const name = client.info?.pushname || "WhatsApp Kairo";
    await reportState({
      status: "CONNECTED",
      qr: null,
      phoneNumber: phone,
      accountName: name,
      log: {
        level: "success",
        message: `Sesión activa como ${name} (${phone ?? "sin número"}). Escuchando boletas y facturas.`,
      },
    });
  });

  client.on("disconnected", async (reason) => {
    await reportState({
      status: "DISCONNECTED",
      qr: null,
      phoneNumber: null,
      accountName: null,
      log: {
        level: "warn",
        message: "Sesión desconectada. Si cerraste el dispositivo desde tu teléfono, escanea el nuevo código QR.",
      },
    });

    if (String(reason).toUpperCase().includes("LOGOUT")) {
      try {
        fs.rmSync(AUTH_PATH, { recursive: true, force: true });
        await reportState({
          log: {
            level: "info",
            message: "Sesión anterior cerrada desde el teléfono. Generando un nuevo código QR...",
          },
        });
      } catch {
        // ignore cleanup errors
      }
      setTimeout(() => {
        client.initialize().catch((e) =>
          reportState({
            log: { level: "error", message: `Error al reiniciar: ${String(e)}` },
          })
        );
      }, 3000);
    }
  });

  client.on("message", async (msg) => {
    if (msg.fromMe) return;
    if (msg.from.endsWith("@g.us") || msg.from === "status@broadcast") return;
    if (!msg.hasMedia) return;

    try {
      const media = await msg.downloadMedia();
      if (!media || !media.data) {
        await reportState({
          log: { level: "warn", message: `No se pudo descargar adjunto de ${msg.from}.` },
        });
        await msg.reply("No pude descargar el archivo. ¿Puedes reenviarlo?");
        return;
      }

      const mimeType = media.mimetype.split(";")[0].trim().toLowerCase();
      if (!ALLOWED_MIMES.has(mimeType)) {
        await msg.reply(
          "Solo puedo leer fotos (JPG, PNG, WebP) o archivos PDF de hasta 10 MB."
        );
        return;
      }

      const byteLen = Buffer.byteLength(media.data, "base64");
      if (byteLen > MAX_BYTES) {
        await msg.reply("El archivo supera el límite de 10 MB.");
        return;
      }

      const contentHash = crypto
        .createHash("sha256")
        .update(Buffer.from(media.data, "base64"))
        .digest("hex");

      // Guardar archivo real en public/uploads para mostrarlo en el drawer
      const extMap: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "application/pdf": "pdf",
      };
      const ext = extMap[mimeType] || "bin";
      const uploadsDir = path.resolve(process.cwd(), "public", "uploads");
      fs.mkdirSync(uploadsDir, { recursive: true });
      const fileName = `${contentHash.slice(0, 16)}.${ext}`;
      fs.writeFileSync(
        path.join(uploadsDir, fileName),
        Buffer.from(media.data, "base64")
      );
      const attachmentRef = `/uploads/${fileName}`;

      const fundMatch = (msg.body || "").match(/#[A-Za-z0-9_-]+/);
      const fundCode = fundMatch ? fundMatch[0] : null;

      await reportState({
        log: {
          level: "info",
          message: `Adjunto recibido (${mimeType}, ${Math.round(byteLen / 1024)} KB). Extrayendo datos...`,
        },
      });

      const extracted = await extractInvoiceWithGemini(media.data, mimeType);

      const webhookRes = await fetch(`${APP_BASE_URL}/api/webhooks/whatsapp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-kairo-webhook-secret": WEBHOOK_SECRET,
        },
        body: JSON.stringify({
          provider: "whatsapp-web.js",
          channelAccount: client.info?.wid?.user || "kairo-local",
          sourceMessageId: msg.id._serialized,
          mimeType,
          contentHash,
          attachmentRef,
          fundCode,
          extractedFields: extracted,
        }),
      });

      const result = (await webhookRes.json()) as {
        idempotentReplay?: boolean;
        document?: {
          status?: string;
          folio?: string | null;
          totalAmount?: number;
          duplicateStatus?: string;
          counterparty?: { name?: string; rut?: string };
        };
      };

      const doc = result.document;
      if (result.idempotentReplay) {
        await msg.reply("Este mensaje ya había sido registrado anteriormente en Kairo.");
        return;
      }

      if (!doc) {
        await reportState({
          log: {
            level: "warn",
            message: "Documento recibido con datos incompletos; enviado a revisión manual.",
          },
        });
        await msg.reply(
          "Recibí el documento, pero faltaron datos obligatorios (RUT o total). Quedó en tu bandeja de revisión en Kairo."
        );
        return;
      }

      const totalFmt = `$${Number(doc.totalAmount || 0).toLocaleString("es-CL")}`;
      const statusLabel =
        doc.duplicateStatus && doc.duplicateStatus !== "NONE"
          ? "Frenada por duplicado (en revisión)"
          : doc.status === "APPROVED"
          ? "Aprobada"
          : doc.status === "BLOCKED"
          ? "Bloqueada (revisar en Kairo)"
          : "Pendiente de revisión";

      const extraLine = extracted.referencia_oc
        ? `\n• Referencia: ${String(extracted.referencia_oc)}`
        : "";
      const timbreLine = extracted.tiene_timbre_sii
        ? "\n• Timbre SII: Detectado"
        : "";

      await reportState({
        log: {
          level: "success",
          message: `Registrado y verificado: ${doc.counterparty?.name ?? "Proveedor"} #${doc.folio ?? "S/N"} (${totalFmt}) → ${statusLabel}.`,
        },
      });

      await msg.reply(
        `Documento registrado en Kairo:\n• Proveedor: ${doc.counterparty?.name ?? "—"} (${doc.counterparty?.rut ?? "—"})\n• Folio: #${doc.folio ?? "S/N"}\n• Total: ${totalFmt}${extraLine}${timbreLine}\n• Estado: ${statusLabel}`
      );
    } catch (err) {
      await reportState({
        log: { level: "error", message: `Error leyendo documento: ${String(err)}` },
      });
      await msg.reply(
        "Hubo un problema al leer el documento. Por favor reenvíalo o súbelo directo en Kairo."
      );
    }
  });

  // Escuchar si el usuario presionó "Desvincular" desde /settings
  setInterval(async () => {
    try {
      const res = await fetch(`${APP_BASE_URL}/api/whatsapp/session`, {
        headers: { "x-kairo-webhook-secret": WEBHOOK_SECRET },
      });
      const data = (await res.json()) as { session?: { status?: string } };
      if (data.session?.status === "DISCONNECT_REQUESTED") {
        await client.logout().catch(() => {});
        fs.rmSync(AUTH_PATH, { recursive: true, force: true });
        await reportState({
          status: "DISCONNECTED",
          qr: null,
          phoneNumber: null,
          accountName: null,
          log: { level: "info", message: "Sesión cerrada. Generando nuevo QR..." },
        });
        await client.initialize();
      }
    } catch {
      // ignore transient polling errors
    }
  }, 4000);

  await client.initialize();
}

main().catch((err) => {
  console.error("[Kairo WhatsApp] Error fatal:", err);
  process.exit(1);
});
