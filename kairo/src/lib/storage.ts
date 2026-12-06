import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import crypto from "crypto";

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export function getPrivateStorageDir(organizationId: string): string {
  const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(process.cwd(), "storage", "uploads", safeOrg);
}

export function isValidFilename(filename: string): boolean {
  return (
    Boolean(filename) &&
    SAFE_FILENAME_RE.test(filename) &&
    !filename.includes("..") &&
    filename.length <= 120
  );
}

export async function savePrivateUpload(params: {
  organizationId: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<{ filename: string; attachmentRef: string; imageHash: string }> {
  const hash = crypto.createHash("sha256").update(params.buffer).digest("hex");
  const extMap: Record<string, string> = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/heic": ".heic",
    "image/heif": ".heif",
    "image/jpeg": ".jpg",
  };
  const ext = extMap[params.mimeType] ?? ".jpg";
  const filename = `${hash.slice(0, 16)}${ext}`;

  const dir = getPrivateStorageDir(params.organizationId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, filename), params.buffer);

  return {
    filename,
    attachmentRef: `/api/files/${filename}`,
    imageHash: hash,
  };
}

export async function readPrivateUpload(
  organizationId: string,
  filename: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!isValidFilename(filename)) return null;

  const ext = path.extname(filename).toLowerCase();
  const mimeMap: Record<string, string> = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
  };
  const mimeType = mimeMap[ext] ?? "application/octet-stream";

  const privatePath = path.join(getPrivateStorageDir(organizationId), filename);
  try {
    const buffer = await readFile(privatePath);
    return { buffer, mimeType };
  } catch {
    // Fallback solo para archivos legacy de demo en public/uploads
    const legacyPath = path.join(process.cwd(), "public", "uploads", filename);
    try {
      const buffer = await readFile(legacyPath);
      return { buffer, mimeType };
    } catch {
      return null;
    }
  }
}
