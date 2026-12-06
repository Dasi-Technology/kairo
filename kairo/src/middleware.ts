import { NextRequest, NextResponse } from "next/server";

const PUBLIC_PATHS = ["/login", "/rendiciones"];
const PUBLIC_ASSET_RE = /\.(?:svg|webp|woff2?|png|jpe?g|gif|ico)$/i;

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Ignorar assets internos de Next, archivos estáticos en public/, APIs y rutas públicas
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/uploads/") ||
    pathname === "/favicon.ico" ||
    PUBLIC_ASSET_RE.test(pathname) ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  const sessionCookie = req.cookies.get("kairo_session")?.value;
  if (!sessionCookie) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
