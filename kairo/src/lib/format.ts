export function formatCLP(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(Math.round(amount));
  return `${sign}$${abs.toLocaleString("es-CL")}`;
}

export function formatDateCL(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function cleanRut(raw: string): string {
  return raw.replace(/[^0-9kK]/g, "").toUpperCase();
}

export function formatRut(raw: string): string {
  const cleaned = cleanRut(raw);
  if (cleaned.length < 2) return raw.trim();
  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formattedBody}-${dv}`;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatDuplicateLabel(status: string | null | undefined): string {
  switch (status) {
    case "EXACT_DATA":
      return "Duplicado exacto";
    case "EXACT_IMAGE":
      return "Comprobante repetido";
    case "PARTIAL":
      return "Posible duplicado";
    default:
      return "Duplicado";
  }
}

export function formatSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case "WEB_UPLOAD":
      return "Carga web";
    case "WHATSAPP":
      return "WhatsApp";
    case "PORTAL":
      return "Portal de rendiciones";
    case "SII_SYNC":
      return "Sincronización SII";
    default:
      return source || "Registro directo";
  }
}

export function formatAccountTypeLabel(type: string | null | undefined): string {
  switch (type) {
    case "ASSET":
      return "Activo";
    case "LIABILITY":
      return "Pasivo";
    case "EQUITY":
      return "Patrimonio";
    case "INCOME":
      return "Ingreso";
    case "EXPENSE":
      return "Gasto";
    default:
      return type || "—";
  }
}

export function formatRoleLabel(role: string | null | undefined): string {
  switch (role) {
    case "ADMIN":
      return "Admin";
    case "APPROVER":
      return "Gerencia";
    case "TREASURER":
      return "Tesorería";
    case "SUBMITTER":
      return "Terreno";
    case "SYSTEM":
      return "Sistema";
    default:
      return role || "Usuario";
  }
}

export function formatDocumentStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "APPROVED":
      return "Aprobada";
    case "PAID":
      return "Pagada";
    case "PARTIAL":
      return "Pago parcial";
    case "REVIEW":
      return "En revisión";
    case "PENDING":
      return "Pendiente";
    case "BLOCKED":
      return "Bloqueada";
    case "REJECTED":
      return "Rechazada";
    case "SCHEDULED":
      return "En nómina";
    case "PROMISED_TO_PAY":
      return "Promesa de pago";
    case "UNMATCHED":
      return "Por conciliar";
    case "SUGGESTED":
      return "Sugerido";
    case "MATCHED":
      return "Conciliado";
    default:
      return status || "—";
  }
}

export function formatRiskLevelLabel(level: string | null | undefined): string {
  switch ((level ?? "").toUpperCase()) {
    case "LOW":
      return "Bajo";
    case "MEDIUM":
      return "Medio";
    case "HIGH":
      return "Alto";
    default:
      return "Sin evaluar";
  }
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  ORGANIZATION_CREATED: "Empresa configurada",
  DOCUMENT_CREATED: "Documento ingresado",
  DOCUMENT_APPROVED: "Documento aprobado",
  DOCUMENT_REJECTED: "Documento descartado",
  DOCUMENT_UPDATED: "Documento actualizado",
  DOCUMENT_BLOCKED: "Pago bloqueado",
  EXPENSE_SUBMITTED_PORTAL: "Rendición recibida",
  FUND_CREATED: "Fondo asignado",
  FUND_CLOSED: "Fondo liquidado",
  PAYROLL_EXPORTED: "Nómina exportada",
  PERIOD_CLOSED: "Período cerrado",
  RECONCILIATION_MATCHED: "Movimiento conciliado",
  RECONCILIATION_RULE_LEARNED: "Regla aprendida",
  NETTING_EXECUTED: "Cruce de saldos",
  AR_REMINDER_SENT: "Recordatorio enviado",
  AR_PROMISE_RECORDED: "Promesa registrada",
  AR_PAYMENT_RECORDED: "Cobro registrado",
  PAYKU_CHECKOUT_CREATED: "Link de cobro creado",
  PAYKU_CHECKOUT_PAID: "Cobro online confirmado",
  PAYKU_CHECKOUT_FAILED: "Cobro online rechazado",
  PAYKU_PAYOUT_EXECUTED: "Pago a proveedor enviado",
  PAYKU_PAYOUT_SETTLED: "Pago a proveedor liquidado",
  PAYKU_PAYOUT_FAILED: "Pago a proveedor rechazado",
  SUPPLIER_AUDITED: "Proveedor verificado",
  SUPPLIER_REAUDITED: "Antecedentes actualizados",
  ACCOUNTING_ENTRIES_GENERATED: "Centralización contable",
  ACCOUNTING_EXPORTED: "Exportación contable",
  AUTOMATION_RULE_CREATED: "Automatización creada",
  AUTOMATION_SHORTCUT_RUN: "Automatización ejecutada",
  AUTOMATION_SHORTCUT_ALERT: "Alerta automática",
  AUTOMATION_SMART_DUNNING_RUN: "Cobranza automática",
  AUTOMATION_FUND_REMINDERS_RUN: "Aviso de fondos",
  AUTOMATION_CROMA_WATCH_RUN: "Control pre-nómina",
  CAPTURE_COMPLETED: "Captura completada",
  WHATSAPP_INGESTED: "Recibido por WhatsApp",
  JOB_CROMA_AUDIT_COMPLETED: "Antecedentes actualizados",
  USER_LOGIN: "Inicio de sesión",
  USER_CREATED: "Usuario agregado",
  USER_UPDATED: "Permisos actualizados",
  SETTINGS_UPDATED: "Políticas actualizadas",
};

export function formatAuditActionLabel(action: string | null | undefined): string {
  if (!action) return "Actividad";
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  return action
    .toLowerCase()
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

export function formatPayrollBankLabel(bank: string | null | undefined): string {
  switch (bank) {
    case "banco_estado":
      return "BancoEstado";
    case "santander":
      return "Banco Santander";
    case "bci":
      return "Banco BCI";
    case "bice":
      return "Banco BICE";
    case "generic_csv":
      return "Planilla bancaria estándar";
    default:
      return bank || "Banco";
  }
}
