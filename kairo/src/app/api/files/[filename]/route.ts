import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest, verifyFundPortalToken } from "@/lib/auth";
import { readPrivateUpload } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;

  let organizationId: string | null = null;
  const auth = await getSessionFromRequest(req);
  if (auth) {
    organizationId = auth.organization.id;
  } else {
    const portalToken = req.nextUrl.searchParams.get("token");
    if (portalToken) {
      const verified = verifyFundPortalToken(portalToken);
      if (verified) organizationId = verified.organizationId;
    }
  }

  if (!organizationId) {
    return NextResponse.json({ error: "No autorizado para acceder a este archivo." }, { status: 401 });
  }

  const file = await readPrivateUpload(organizationId, filename);
  if (!file) {
    return NextResponse.json({ error: "Archivo no encontrado." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
