import crypto from "crypto";
import { prisma } from "./prisma";
import { getSbifCode, sanitizeBankText } from "./payroll";
import { DEFAULT_CHILEAN_ACCOUNTS } from "./accounting";
import { recordAuditLog } from "./auth";

export interface PaykuConfig {
  baseUrl: string;
  publicToken: string;
  privateToken: string;
  appUrl: string;
  isSandbox: boolean;
}

export function getPaykuConfig(): PaykuConfig {
  const baseUrl = (process.env.PAYKU_BASE_URL || "https://des.payku.cl")
    .trim()
    .replace(/\/+$/, "");
  const publicToken = (process.env.PAYKU_PUBLIC_TOKEN || "").trim();
  const privateToken = (process.env.PAYKU_PRIVATE_TOKEN || "").trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000")
    .trim()
    .replace(/\/+$/, "");

  return {
    baseUrl,
    publicToken,
    privateToken,
    appUrl,
    isSandbox: baseUrl.includes("des.payku.cl"),
  };
}

export function isPaykuConfigured(): boolean {
  const cfg = getPaykuConfig();
  return Boolean(cfg.publicToken && cfg.privateToken);
}

/**
 * Payku valida la firma HMAC-SHA256 usando encoding estilo PHP urlencode (espacios como '+').
 */
export function phpUrlEncode(value: string | number | boolean): string {
  return encodeURIComponent(String(value))
    .replace(/%20/g, "+")
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function computePaykuSignature(
  requestPath: string,
  data: Record<string, unknown> = {},
  privateToken?: string
): string {
  const secret = privateToken ?? getPaykuConfig().privateToken;
  const encodedPath = phpUrlEncode(requestPath);

  const pairs = Object.keys(data)
    .sort()
    .filter((k) => {
      const v = data[k];
      return v !== null && v !== undefined && typeof v !== "object";
    })
    .map((k) => `${k}=${phpUrlEncode(data[k] as string | number | boolean)}`);

  const concat = pairs.length > 0 ? `${encodedPath}&${pairs.join("&")}` : encodedPath;
  return crypto.createHmac("sha256", secret).update(concat).digest("hex");
}

export function toPaykuSbifCode(bankName: string): string {
  const code3 = getSbifCode(bankName);
  if (code3 === "000") return "0012"; // Fallback BancoEstado
  return code3.padStart(4, "0");
}

export function toPaykuAccountType(accountType: string): "1" | "2" | "3" {
  const norm = accountType.toLowerCase();
  if (norm.includes("vista") || norm.includes("rut")) return "2";
  if (norm.includes("ahorro")) return "3";
  return "1"; // Cuenta Corriente
}

export function cleanRutForPayku(rut: string): string {
  return rut.replace(/[^0-9kK]/g, "").toUpperCase().slice(0, 15);
}

export function cleanAccountNumberForPayku(accountNumber: string, sbifCode: string): string {
  const digits = accountNumber.replace(/[^0-9]/g, "");
  // Payku valida máximo 12 dígitos para BancoEstado (0012)
  if (sbifCode === "0012") {
    return digits.slice(0, 12);
  }
  return digits.slice(0, 30);
}

export function normalizePaykuStatus(raw?: string | null): "SUCCESS" | "FAILED" | "PENDING" {
  const s = String(raw ?? "").toLowerCase().trim();
  if (["success", "approved", "paid", "completed", "settled"].includes(s)) {
    return "SUCCESS";
  }
  if (
    ["failed", "rejected", "banking_error", "error", "canceled", "cancelled", "expired"].includes(s)
  ) {
    return "FAILED";
  }
  return "PENDING";
}

async function paykuRequest<T = Record<string, unknown>>(params: {
  method: "GET" | "POST";
  path: string;
  body?: Record<string, unknown>;
  signed?: boolean;
}): Promise<{ ok: boolean; httpStatus: number; data: T; error?: string }> {
  const cfg = getPaykuConfig();
  if (!cfg.publicToken) {
    return {
      ok: false,
      httpStatus: 500,
      data: {} as T,
      error: "La pasarela de pagos Payku no está conectada en esta cuenta.",
    };
  }

  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    Authorization: `Bearer ${cfg.publicToken}`,
  };

  if (params.method === "POST") {
    headers["Content-Type"] = "application/json";
  }

  if (params.signed) {
    if (!cfg.privateToken) {
      return {
        ok: false,
        httpStatus: 500,
        data: {} as T,
        error: "La pasarela de pagos Payku no está completamente configurada.",
      };
    }
    headers["Sign"] = computePaykuSignature(
      params.path,
      params.body ?? {},
      cfg.privateToken
    );
  }

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}${params.path}`, {
      method: params.method,
      headers,
      ...(params.method === "POST" ? { body: JSON.stringify(params.body ?? {}) } : {}),
      cache: "no-store",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error de red";
    return {
      ok: false,
      httpStatus: 503,
      data: {} as T,
      error: `No se pudo conectar con Payku (${msg}).`,
    };
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      httpStatus: res.status,
      data: { raw: text } as T,
      error: `Respuesta no JSON de Payku (HTTP ${res.status}).`,
    };
  }

  // Payku devuelve HTTP 200 incluso en muchos errores lógicos (status === "failed")
  const apiStatus = String(json.status ?? "").toLowerCase();
  const isError =
    !res.ok ||
    apiStatus === "failed" ||
    Boolean(json.message_error && !json.id && !json.identifier_payout && !json.payout);

  if (isError) {
    const errMsg =
      String(json.message_error || json.message || json.type || `Error Payku HTTP ${res.status}`);
    return {
      ok: false,
      httpStatus: res.status,
      data: json as T,
      error: errMsg,
    };
  }

  return {
    ok: true,
    httpStatus: res.status,
    data: json as T,
  };
}

export async function getPaykuWalletBalance() {
  const res = await paykuRequest<{
    status: string;
    current_id?: string;
    amount_available?: string | number;
    currency?: string;
  }>({
    method: "GET",
    path: "/api/wallet/balance",
    signed: true,
  });

  if (!res.ok) {
    return {
      ok: false as const,
      error: res.error ?? "No se pudo consultar el saldo de Wallet Payku.",
      raw: res.data,
    };
  }

  return {
    ok: true as const,
    walletId: res.data.current_id ?? null,
    amountAvailable: Math.round(Number(res.data.amount_available ?? 0)),
    currency: res.data.currency ?? "CLP",
    isSandbox: getPaykuConfig().isSandbox,
    raw: res.data,
  };
}

export async function createPaykuTransaction(input: {
  email: string;
  order: string;
  subject: string;
  amount: number;
  payment?: number;
  urlReturn?: string;
  urlNotify?: string;
  orderExt?: string;
}) {
  const cfg = getPaykuConfig();
  const body: Record<string, unknown> = {
    email: input.email.trim().slice(0, 100),
    order: input.order.trim().slice(0, 40),
    subject: sanitizeBankText(input.subject, 180) || "Pago Factura Kairo",
    amount: Math.round(input.amount),
    currency: "CLP",
    payment: input.payment ?? 99,
    urlreturn:
      input.urlReturn || `${cfg.appUrl}/receivables?payku_order=${encodeURIComponent(input.order)}`,
    urlnotify: input.urlNotify || `${cfg.appUrl}/api/webhooks/payku`,
  };

  if (input.orderExt) {
    body.additional_parameters = { order_ext: input.orderExt };
  }

  const res = await paykuRequest<{
    status: string;
    id?: string;
    url?: string;
    message_error?: string;
  }>({
    method: "POST",
    path: "/api/transaction",
    body,
    signed: false,
  });

  if (!res.ok || !res.data.url || !res.data.id) {
    return {
      ok: false as const,
      error: res.error ?? "Payku no devolvió URL de pago.",
      raw: res.data,
    };
  }

  return {
    ok: true as const,
    transactionId: res.data.id,
    paymentUrl: res.data.url,
    raw: res.data,
  };
}

export async function getPaykuTransactionStatus(transactionId: string) {
  const res = await paykuRequest<{
    status?: string;
    id?: string | null;
    amount?: string | number;
    gateway_response?: { status?: string; message?: string };
  }>({
    method: "GET",
    path: `/api/transaction/${encodeURIComponent(transactionId)}`,
    signed: false,
  });

  if (!res.ok) {
    return {
      ok: false as const,
      status: "PENDING" as const,
      error: res.error ?? "No se pudo consultar la transacción en Payku.",
      raw: res.data,
    };
  }

  const rawStatus = res.data.status || res.data.gateway_response?.status || "pending";
  return {
    ok: true as const,
    status: normalizePaykuStatus(rawStatus),
    rawStatus,
    raw: res.data,
  };
}

export async function createPaykuWalletPayout(input: {
  email: string;
  phone?: string;
  subject: string;
  order: string;
  amount: number;
  accountBankName: string;
  accountBankRut: string;
  accountBankSbif: string;
  accountBankType: "1" | "2" | "3";
  accountBankNum: string;
  urlNotify?: string;
}) {
  const cfg = getPaykuConfig();
  const body: Record<string, unknown> = {
    email: input.email.trim().slice(0, 50),
    phone: (input.phone || "912345678").replace(/[^0-9]/g, "").slice(0, 15) || "912345678",
    subject: sanitizeBankText(input.subject, 180) || "Pago Proveedor Kairo",
    currency: "CLP",
    order: input.order.trim().slice(0, 80),
    amount: Math.round(input.amount),
    accountbank_name: sanitizeBankText(input.accountBankName, 160) || "Proveedor",
    accountbank_rut: cleanRutForPayku(input.accountBankRut),
    accountbank_sbif: input.accountBankSbif.padStart(4, "0").slice(0, 4),
    accountbank_type: input.accountBankType,
    accountbank_num: cleanAccountNumberForPayku(input.accountBankNum, input.accountBankSbif),
    url_notify: input.urlNotify || `${cfg.appUrl}/api/webhooks/payku`,
  };

  const res = await paykuRequest<{
    status: string;
    identifier_wallet?: string;
    identifier_payout?: string;
    message_error?: string;
  }>({
    method: "POST",
    path: "/api/wallet/payout",
    body,
    signed: true,
  });

  if (!res.ok || !res.data.identifier_payout) {
    return {
      ok: false as const,
      error: res.error ?? "No se pudo crear el payout en Payku Wallet.",
      raw: res.data,
    };
  }

  return {
    ok: true as const,
    payoutId: res.data.identifier_payout,
    walletIdentifier: res.data.identifier_wallet ?? null,
    raw: res.data,
  };
}

export async function getPaykuPayoutStatus(payoutId: string) {
  const res = await paykuRequest<{
    payout?: {
      id?: string;
      status?: string;
      message?: string;
      amount?: string | number;
      update_at?: string;
    };
    status?: string;
  }>({
    method: "GET",
    path: `/api/payout/${encodeURIComponent(payoutId)}`,
    signed: true,
  });

  if (!res.ok) {
    return {
      ok: false as const,
      status: "PENDING" as const,
      error: res.error ?? "No se pudo consultar el estado del payout en Payku.",
      raw: res.data,
    };
  }

  const rawStatus = res.data.payout?.status || res.data.status || "pending";
  return {
    ok: true as const,
    status: normalizePaykuStatus(rawStatus),
    rawStatus,
    message: res.data.payout?.message ?? null,
    raw: res.data,
  };
}

async function ensureDefaultAccountsForOrg(organizationId: string) {
  const count = await prisma.accountingAccount.count({ where: { organizationId } });
  if (count === 0) {
    await prisma.accountingAccount.createMany({
      data: DEFAULT_CHILEAN_ACCOUNTS.map((a) => ({
        organizationId,
        code: a.code,
        name: a.name,
        type: a.type,
        categoryMap: a.categoryMap ?? null,
        isSystem: Boolean(a.isSystem),
      })),
    });
  }
  return prisma.accountingAccount.findMany({ where: { organizationId } });
}

/**
 * Liquida de forma idempotente un PaykuPayment cuando pasa a SUCCESS o FAILED:
 * - Actualiza PaykuPayment y Document (paidAmount, status)
 * - Crea BankTransaction + ReconciliationMatch automático
 * - Genera asiento contable balanceado (JournalEntry)
 * - Registra AgentTrace + AuditLog
 */
export async function settlePaykuPayment(params: {
  paymentId: string;
  nextStatus: "SUCCESS" | "FAILED" | "PENDING";
  actorName: string;
  actorRole: string;
  actorUserId?: string | null;
  rawPayload?: Record<string, unknown>;
  errorMessage?: string | null;
}) {
  const payment = await prisma.paykuPayment.findUnique({
    where: { id: params.paymentId },
    include: {
      document: {
        include: { counterparty: true },
      },
    },
  });

  if (!payment) {
    return { ok: false as const, error: "Registro PaykuPayment no encontrado." };
  }

  const alreadySettled = payment.status === "SUCCESS";

  const updatedPayment = await prisma.paykuPayment.update({
    where: { id: payment.id },
    data: {
      status: alreadySettled ? "SUCCESS" : params.nextStatus,
      paidAt:
        !alreadySettled && params.nextStatus === "SUCCESS" ? new Date() : payment.paidAt,
      errorMessage:
        params.nextStatus === "FAILED"
          ? params.errorMessage || "Operación rechazada por Payku."
          : null,
      rawResponseJson: params.rawPayload
        ? JSON.stringify(params.rawPayload)
        : payment.rawResponseJson,
    },
  });

  if (alreadySettled || params.nextStatus === "PENDING") {
    return { ok: true as const, payment: updatedPayment, settledNow: false };
  }

  const doc = payment.document;
  const orgId = payment.organizationId;

  if (params.nextStatus === "FAILED") {
    await prisma.agentTrace.create({
      data: {
        documentId: doc.id,
        agentName: "ADMINISTRATOR",
        decision: "WARN",
        summary: `Operación Payku (${payment.kind}) #${payment.orderId} rechazada: ${params.errorMessage || "error bancario"}.`,
      },
    });
    await recordAuditLog({
      organizationId: orgId,
      userId: params.actorUserId ?? null,
      userName: params.actorName,
      userRole: params.actorRole,
      action: payment.kind === "CHECKOUT" ? "PAYKU_CHECKOUT_FAILED" : "PAYKU_PAYOUT_FAILED",
      entityType: "DOCUMENT",
      entityId: doc.id,
      summary: `Payku ${payment.kind} rechazado para ${doc.counterparty.name} #${doc.folio ?? "S/N"} ($${payment.amount.toLocaleString("es-CL")}).`,
      metadata: { orderId: payment.orderId, paykuId: payment.paykuId },
    });
    return { ok: true as const, payment: updatedPayment, settledNow: false };
  }

  // SUCCESS por primera vez: actualizar documento, conciliación y asiento contable
  const newPaidAmount = Math.min(doc.totalAmount, doc.paidAmount + payment.amount);
  const newDocStatus = newPaidAmount >= doc.totalAmount ? "PAID" : "PARTIAL";

  await prisma.document.update({
    where: { id: doc.id },
    data: {
      paidAmount: newPaidAmount,
      status: newDocStatus,
    },
  });

  // Crear movimiento bancario + match conciliado automático (Nivel 1)
  const primaryAccount = await prisma.bankAccount.findFirst({
    where: { organizationId: orgId },
    orderBy: { createdAt: "asc" },
  });

  const isCheckout = payment.kind === "CHECKOUT";
  const txAmount = isCheckout ? payment.amount : -payment.amount;
  const txDescription = isCheckout
    ? `Payku Cobro Factura #${doc.folio ?? "S/N"} — ${doc.counterparty.name} (${payment.paykuId ?? payment.orderId})`
    : `Payku Payout Factura #${doc.folio ?? "S/N"} — ${payment.beneficiaryName ?? doc.counterparty.name} (${payment.paykuId ?? payment.orderId})`;

  const bankTx = await prisma.bankTransaction.create({
    data: {
      organizationId: orgId,
      bankAccountId: primaryAccount?.id ?? null,
      date: new Date(),
      description: txDescription,
      amount: txAmount,
      status: "MATCHED",
      matchLevel: 1,
      reconciledAt: new Date(),
      reconciledBy: `${params.actorName} (Payku)`,
      notes: `Conciliado automáticamente vía Payku (${isCheckout ? "cobro online" : "pago a proveedor"} · ${payment.orderId}).`,
    },
  });

  await prisma.reconciliationMatch.create({
    data: {
      bankTransactionId: bankTx.id,
      documentId: doc.id,
      matchedAmount: payment.amount,
      confidence: 1.0,
      reason: `Liquidación automática confirmada por Payku (${payment.paykuId ?? payment.orderId}).`,
      confirmedByHuman: true,
      createdBy: `${params.actorName} (Payku)`,
    },
  });

  // Generar asiento contable balanceado automático (Banco vs Clientes / Proveedores)
  try {
    const accounts = await ensureDefaultAccountsForOrg(orgId);
    const bankAcc = accounts.find((a) => a.code === "110101");
    const arAcc = accounts.find((a) => a.code === "110301");
    const apAcc = accounts.find((a) => a.code === "210101");

    const counterpartAcc = isCheckout ? arAcc : apAcc;
    if (bankAcc && counterpartAcc) {
      const lastEntry = await prisma.journalEntry.findFirst({
        where: { organizationId: orgId },
        orderBy: { entryNumber: "desc" },
        select: { entryNumber: true },
      });
      const nextNum = (lastEntry?.entryNumber ?? 0) + 1;
      const folioLabel = doc.folio ? `#${doc.folio}` : "S/N";

      await prisma.journalEntry.create({
        data: {
          organizationId: orgId,
          entryNumber: nextNum,
          date: new Date(),
          gloss: isCheckout
            ? `Cobro Payku Factura ${folioLabel} — ${doc.counterparty.name}`
            : `Pago Proveedor Payku Factura ${folioLabel} — ${payment.beneficiaryName ?? doc.counterparty.name}`,
          sourceType: "RECONCILIATION",
          sourceId: payment.id,
          status: "POSTED",
          createdBy: `${params.actorName} (Payku)`,
          lines: {
            create: isCheckout
              ? [
                  {
                    accountId: bankAcc.id,
                    costCenterId: doc.costCenterId,
                    counterpartyRut: doc.counterparty.rut,
                    description: `Ingreso Payku ${folioLabel} (${payment.paykuId ?? payment.orderId})`,
                    debit: payment.amount,
                    credit: 0,
                  },
                  {
                    accountId: counterpartAcc.id,
                    costCenterId: doc.costCenterId,
                    counterpartyRut: doc.counterparty.rut,
                    description: `Cancelación CxC ${doc.counterparty.name} ${folioLabel}`,
                    debit: 0,
                    credit: payment.amount,
                  },
                ]
              : [
                  {
                    accountId: counterpartAcc.id,
                    costCenterId: doc.costCenterId,
                    counterpartyRut: payment.beneficiaryRut ?? doc.counterparty.rut,
                    description: `Cancelación CxP ${payment.beneficiaryName ?? doc.counterparty.name} ${folioLabel}`,
                    debit: payment.amount,
                    credit: 0,
                  },
                  {
                    accountId: bankAcc.id,
                    costCenterId: doc.costCenterId,
                    counterpartyRut: payment.beneficiaryRut ?? doc.counterparty.rut,
                    description: `Egreso Payku Wallet ${folioLabel} (${payment.paykuId ?? payment.orderId})`,
                    debit: 0,
                    credit: payment.amount,
                  },
                ],
          },
        },
      });
    }
  } catch (err) {
    console.error("Error generating Payku journal entry:", err);
  }

  await prisma.agentTrace.create({
    data: {
      documentId: doc.id,
      agentName: "ADMINISTRATOR",
      decision: "PASS",
      summary: isCheckout
        ? `Cobro confirmado vía Payku por $${payment.amount.toLocaleString("es-CL")} (${payment.paykuId ?? payment.orderId}). Conciliación y asiento contable generados automáticamente.`
        : `Pago a tercero liquidado vía Payku Wallet por $${payment.amount.toLocaleString("es-CL")} (${payment.paykuId ?? payment.orderId}). Conciliación y asiento contable generados automáticamente.`,
    },
  });

  await recordAuditLog({
    organizationId: orgId,
    userId: params.actorUserId ?? null,
    userName: params.actorName,
    userRole: params.actorRole,
    action: isCheckout ? "PAYKU_CHECKOUT_PAID" : "PAYKU_PAYOUT_SETTLED",
    entityType: "DOCUMENT",
    entityId: doc.id,
    summary: isCheckout
      ? `Cobro Payku confirmado para ${doc.counterparty.name} #${doc.folio ?? "S/N"} por $${payment.amount.toLocaleString("es-CL")}.`
      : `Payout Payku liquidado para ${payment.beneficiaryName ?? doc.counterparty.name} #${doc.folio ?? "S/N"} por $${payment.amount.toLocaleString("es-CL")}.`,
    metadata: {
      orderId: payment.orderId,
      paykuId: payment.paykuId,
      amount: payment.amount,
      newDocStatus,
    },
  });

  return { ok: true as const, payment: updatedPayment, settledNow: true, newDocStatus };
}
