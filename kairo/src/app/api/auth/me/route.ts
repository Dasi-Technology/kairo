import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest, ROLE_PERMISSIONS } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = await getSessionFromRequest(req);
  if (!auth) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    user: auth.user,
    organization: auth.organization,
    permissions: ROLE_PERMISSIONS[auth.user.role],
  });
}
