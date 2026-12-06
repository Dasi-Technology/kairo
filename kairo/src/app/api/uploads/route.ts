import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { extractInvoiceWithGemini, type ExtractedInvoiceFields } from "@/lib/gemini";
import { getSessionFromRequest, verifyFundPortalToken } from "@/lib/auth";
import { savePrivateUpload } from "@/lib/storage";
import { prisma } from "@/lib/prisma";

const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

function resolveMimeType(file: File): string {
  const raw = (file.type || "").split(";")[0].trim().toLowerCase();
  if (raw && ALLOWED_MIMES.has(raw)) return raw;
  const ext = path.extname(file.name || "").toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".heic") return "image/heic";
  if (ext === ".heif") return "image/heif";
  if (ext === ".pdf") return "application/pdf";
  return raw || "application/octet-stream";
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();

    // Resolver organización desde sesión, token firmado o código+PIN del portal
    let organizationId: string | null = null;
    const session = await getSessionFromRequest(req);
    if (session) {
      organizationId = session.organization.id;
    } else {
      const portalToken = String(formData.get("token") ?? req.nextUrl.searchParams.get("token") ?? "");
      if (portalToken) {
        const verified = verifyFundPortalToken(portalToken);
        if (verified) organizationId = verified.organizationId;
      }
      if (!organizationId) {
        const fundCode = String(formData.get("fundCode") ?? "").trim();
        const pin = String(formData.get("pin") ?? "").trim();
        if (fundCode && pin) {
          const normalized = fundCode.startsWith("#") ? fundCode : `#${fundCode}`;
          const fund = await prisma.fund.findFirst({
            where: { code: normalized, accessPin: pin, status: "OPEN" },
          });
          if (fund) organizationId = fund.organizationId;
        }
      }
    }

    if (!organizationId) {
      return NextResponse.json(
        { error: "No autorizado para subir archivos." },
        { status: 401 }
      );
    }

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
    }

    const mimeType = resolveMimeType(file);
    if (!ALLOWED_MIMES.has(mimeType)) {
      return NextResponse.json(
        { error: "Solo se permiten imágenes (JPG, PNG, WebP, HEIC) o PDF de hasta 10 MB." },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    if (buffer.length > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: "El archivo supera el límite de 10 MB." },
        { status: 400 }
      );
    }

    const saved = await savePrivateUpload({
      organizationId,
      buffer,
      mimeType,
    });

    const shouldExtract =
      formData.get("extract") === "true" ||
      req.nextUrl.searchParams.get("extract") === "true";

    let extracted: ExtractedInvoiceFields | null = null;
    let extractionError: string | null = null;

    if (shouldExtract) {
      try {
        extracted = await extractInvoiceWithGemini(buffer, mimeType);
      } catch (err) {
        console.error("Error extrayendo boleta con Gemini:", err);
        extractionError =
          "No se pudieron leer los datos automáticamente. Puedes completarlos manualmente.";
      }
    }

    return NextResponse.json({
      attachmentRef: saved.attachmentRef,
      mimeType,
      imageHash: saved.imageHash,
      ...(shouldExtract ? { extracted, extractionError } : {}),
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
