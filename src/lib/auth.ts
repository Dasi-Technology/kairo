import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./prisma";

export type UserRole = "ADMIN" | "APPROVER" | "TREASURER" | "SUBMITTER";

export const VALID_ROLES: readonly UserRole[] = [
  "ADMIN",
  "APPROVER",
  "TREASURER",
  "SUBMITTER",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrador",
  APPROVER: "Aprobador / Gerencia",
  TREASURER: "Tesorero / Contador",
  SUBMITTER: "Rendidor / Colaborador",
};

export const ROLE_PERMISSIONS: Record<
  UserRole,
  {
    canApproveDocuments: boolean;
    canExportPayroll: boolean;
    canReconcile: boolean;
    canClosePeriods: boolean;
    canManageUsers: boolean;
    canManageSettings: boolean;
    canManageAccounting: boolean;
    canManageReceivables: boolean;
    canCreateDocuments: boolean;
  }
> = {
  ADMIN: {
    canApproveDocuments: true,
    canExportPayroll: true,
    canReconcile: true,
    canClosePeriods: true,
    canManageUsers: true,
    canManageSettings: true,
    canManageAccounting: true,
    canManageReceivables: true,
    canCreateDocuments: true,
  },
  APPROVER: {
    canApproveDocuments: true,
    canExportPayroll: false,
    canReconcile: false,
    canClosePeriods: true,
    canManageUsers: false,
    canManageSettings: false,
    canManageAccounting: false,
    canManageReceivables: true,
    canCreateDocuments: true,
  },
  TREASURER: {
    canApproveDocuments: false,
    canExportPayroll: true,
    canReconcile: true,
    canClosePeriods: true,
    canManageUsers: false,
    canManageSettings: false,
    canManageAccounting: true,
    canManageReceivables: true,
    canCreateDocuments: true,
  },
  SUBMITTER: {
    canApproveDocuments: false,
    canExportPayroll: false,
    canReconcile: false,
    canClosePeriods: false,
    canManageUsers: false,
    canManageSettings: false,
    canManageAccounting: false,
    canManageReceivables: false,
    canCreateDocuments: true,
  },
};

export const SESSION_COOKIE_NAME = "kairo_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días

function getAuthSecret(): string {
  return process.env.AUTH_SECRET?.trim() || "kairo-dev-secret-change-in-production-2026";
}

export function getWebhookSecret(): string {
  return process.env.WEBHOOK_SECRET?.trim() || "kairo-local-webhook-secret";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(keyHex, "hex");
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export interface SessionPayload {
  userId: string;
  organizationId: string;
  role: UserRole;
  exp: number;
}

function signPayload(payloadObj: object): string {
  const encoded = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T extends { exp?: number }>(token: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");

  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (parsed.exp && Date.now() > parsed.exp * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return signPayload({ ...payload, exp });
}

export function verifySessionToken(token: string): SessionPayload | null {
  return verifySignedPayload<SessionPayload>(token);
}

export interface FundPortalTokenPayload {
  kind: "FUND_PORTAL";
  fundId: string;
  organizationId: string;
  exp: number;
}

export function createFundPortalToken(
  fundId: string,
  organizationId: string,
  ttlDays = 30
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlDays * 86400;
  return signPayload({ kind: "FUND_PORTAL", fundId, organizationId, exp });
}

export function verifyFundPortalToken(token: string): FundPortalTokenPayload | null {
  const payload = verifySignedPayload<FundPortalTokenPayload>(token);
  if (!payload || payload.kind !== "FUND_PORTAL" || !payload.fundId || !payload.organizationId) {
    return null;
  }
  return payload;
}

export function verifyWebhookSecret(req: NextRequest): boolean {
  const provided = req.headers.get("x-kairo-webhook-secret")?.trim() ?? "";
  const expected = getWebhookSecret();
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AuthContext {
  user: {
    id: string;
    email: string;
    name: string;
    rut: string | null;
    role: UserRole;
    organizationId: string;
  };
  organization: {
    id: string;
    name: string;
    rut: string;
    slug: string;
  };
}

export async function getSessionFromRequest(req?: NextRequest): Promise<AuthContext | null> {
  let token: string | undefined;
  if (req) {
    token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  } else {
    const store = await cookies();
    token = store.get(SESSION_COOKIE_NAME)?.value;
  }
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (!payload) return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    include: { organization: true },
  });

  if (!user || !user.active || user.organizationId !== payload.organizationId) {
    return null;
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      rut: user.rut,
      role: user.role as UserRole,
      organizationId: user.organizationId,
    },
    organization: {
      id: user.organization.id,
      name: user.organization.name,
      rut: user.organization.rut,
      slug: user.organization.slug,
    },
  };
}

export async function requireAuth(
  req: NextRequest,
  options?: { roles?: UserRole[] }
): Promise<{ auth: AuthContext; errorResponse: null } | { auth: null; errorResponse: NextResponse }> {
  const auth = await getSessionFromRequest(req);
  if (!auth) {
    return {
      auth: null,
      errorResponse: NextResponse.json(
        { error: "No autenticado. Inicia sesión para continuar." },
        { status: 401 }
      ),
    };
  }

  if (options?.roles && !options.roles.includes(auth.user.role)) {
    return {
      auth: null,
      errorResponse: NextResponse.json(
        {
          error: `Permiso denegado. Tu rol (${ROLE_LABELS[auth.user.role]}) no tiene acceso a esta acción.`,
        },
        { status: 403 }
      ),
    };
  }

  return { auth, errorResponse: null };
}

export function canUserApproveDocument(params: {
  role: UserRole;
  userId: string;
  createdByUserId: string | null;
  enforceSegregation: boolean;
}): { allowed: boolean; reason?: string } {
  if (!ROLE_PERMISSIONS[params.role].canApproveDocuments) {
    return {
      allowed: false,
      reason: `El rol ${ROLE_LABELS[params.role]} no tiene permisos de aprobación.`,
    };
  }
  if (
    params.enforceSegregation &&
    params.role !== "ADMIN" &&
    params.createdByUserId &&
    params.createdByUserId === params.userId
  ) {
    return {
      allowed: false,
      reason:
        "Segregación de funciones: no puedes aprobar un documento que tú mismo ingresaste.",
    };
  }
  return { allowed: true };
}

export async function recordAuditLog(params: {
  organizationId: string;
  userId?: string | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId ?? null,
        userName: params.userName,
        userRole: params.userRole,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        summary: params.summary,
        metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
      },
    });
  } catch (err) {
    console.error("Failed to record AuditLog:", err);
  }
}

export function attachSessionCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
