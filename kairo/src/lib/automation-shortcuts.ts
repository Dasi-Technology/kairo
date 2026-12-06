export type ShortcutColor = "blue" | "emerald" | "amber" | "rose" | "slate" | "cyan";

export type ShortcutIcon =
  | "zap"
  | "send"
  | "shield"
  | "receipt"
  | "file-check"
  | "landmark"
  | "bell"
  | "credit-card"
  | "scale"
  | "sparkles";

export type TriggerType =
  | "AR_INVOICE_DUE"
  | "AP_INVOICE_RECEIVED"
  | "FUND_CLOSING_SOON"
  | "PRE_PAYROLL_CHECK"
  | "BANK_UNMATCHED";

export type ConditionType =
  | "EXCLUDE_NETTING"
  | "EXCLUDE_PROMISED"
  | "MIN_AMOUNT"
  | "MAX_AMOUNT"
  | "CROMA_RISK_IS"
  | "HAS_NO_PO"
  | "COOLDOWN_HOURS";

export type ActionType =
  | "GENERATE_PAYKU_LINK"
  | "SEND_COLLECTION_REMINDER"
  | "SEND_FUND_PORTAL_REMINDER"
  | "FLAG_OR_BLOCK_DOCUMENT"
  | "RUN_CROMA_VERIFICATION"
  | "CREATE_AUDIT_ALERT";

export interface ConditionBlock {
  id: string;
  type: ConditionType;
  config: Record<string, string | number | boolean>;
}

export interface ActionBlock {
  id: string;
  type: ActionType;
  config: Record<string, string | number | boolean>;
}

export interface AutomationShortcutDTO {
  id: string;
  name: string;
  description: string | null;
  icon: ShortcutIcon;
  color: ShortcutColor;
  enabled: boolean;
  triggerType: TriggerType;
  triggerConfig: Record<string, string | number | boolean>;
  conditions: ConditionBlock[];
  actions: ActionBlock[];
  runCount: number;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunSummary: string | null;
  createdBy: string | null;
  updatedAt: string;
}

export interface StepTraceItem {
  id: string;
  label: string;
  detail: string;
  amount?: number;
  status?: "ok" | "paused" | "alert";
  url?: string | null;
}

export interface StepExecutionTrace {
  stepId: string;
  kind: "TRIGGER" | "CONDITION" | "ACTION";
  type: string;
  title: string;
  status: "MATCHED" | "FILTERED" | "EXECUTED" | "SKIPPED" | "EMPTY";
  countBefore: number;
  countAfter: number;
  summary: string;
  items?: StepTraceItem[];
}

export interface RunExecutionResult {
  ruleId: string;
  ruleName: string;
  jobId: string;
  executedAt: string;
  status: "SUCCESS" | "NO_MATCH";
  summary: string;
  matchedCount: number;
  totalAmount: number;
  steps: StepExecutionTrace[];
}

export interface CatalogItem<T extends string> {
  type: T;
  label: string;
  shortLabel: string;
  category: "Cobranzas" | "Facturas y pagos" | "Fondos y rendiciones" | "Riesgo proveedores" | "Tesorería y alertas";
  description: string;
  color: ShortcutColor;
  icon: ShortcutIcon;
  defaultConfig: Record<string, string | number | boolean>;
  compatibleTriggers?: TriggerType[];
}

export const TRIGGER_CATALOG: CatalogItem<TriggerType>[] = [
  {
    type: "AR_INVOICE_DUE",
    label: "Factura por cobrar por vencer o vencida",
    shortLabel: "Factura por cobrar",
    category: "Cobranzas",
    description: "Se dispara cuando existen facturas de venta impagas según su ventana de vencimiento.",
    color: "blue",
    icon: "send",
    defaultConfig: { timing: "PRE_DUE_3D" },
  },
  {
    type: "AP_INVOICE_RECEIVED",
    label: "Factura de proveedor en bandeja",
    shortLabel: "Factura recibida",
    category: "Facturas y pagos",
    description: "Evalúa facturas de proveedores según su estado actual (Pendiente, En revisión o Aprobada).",
    color: "amber",
    icon: "file-check",
    defaultConfig: { status: "PENDING" },
  },
  {
    type: "FUND_CLOSING_SOON",
    label: "Fondo por rendir próximo a cerrar",
    shortLabel: "Cierre de fondo",
    category: "Fondos y rendiciones",
    description: "Detecta fondos abiertos con saldo sin rendir dentro de la ventana de cierre.",
    color: "emerald",
    icon: "receipt",
    defaultConfig: { windowDays: 15 },
  },
  {
    type: "PRE_PAYROLL_CHECK",
    label: "Revisión previa a nómina bancaria",
    shortLabel: "Control pre-nómina",
    category: "Riesgo proveedores",
    description: "Verifica proveedores con facturas aprobadas o programadas antes de transferir fondos.",
    color: "rose",
    icon: "shield",
    defaultConfig: { staleDays: 7 },
  },
  {
    type: "BANK_UNMATCHED",
    label: "Movimientos bancarios sin conciliar",
    shortLabel: "Cartola sin conciliar",
    category: "Tesorería y alertas",
    description: "Detecta abonos o cargos bancarios que llevan días sin cruzar con documentos.",
    color: "cyan",
    icon: "landmark",
    defaultConfig: { olderThanDays: 3 },
  },
];

export const CONDITION_CATALOG: CatalogItem<ConditionType>[] = [
  {
    type: "EXCLUDE_NETTING",
    label: "No tiene cruce de saldos (Netting)",
    shortLabel: "Evitar cobro con cruce",
    category: "Cobranzas",
    description: "Excluye clientes a los que también les debemos facturas para compensar en vez de cobrar.",
    color: "cyan",
    icon: "scale",
    defaultConfig: {},
    compatibleTriggers: ["AR_INVOICE_DUE"],
  },
  {
    type: "EXCLUDE_PROMISED",
    label: "Sin promesa de pago vigente",
    shortLabel: "Respetar promesa",
    category: "Cobranzas",
    description: "Pausa el flujo si el cliente ya comprometió una fecha de pago futura.",
    color: "blue",
    icon: "shield",
    defaultConfig: {},
    compatibleTriggers: ["AR_INVOICE_DUE"],
  },
  {
    type: "COOLDOWN_HOURS",
    label: "Sin recordatorio reciente",
    shortLabel: "Evitar recordatorio repetido",
    category: "Cobranzas",
    description: "Evita volver a escribir si ya se envió un recordatorio en las últimas horas.",
    color: "slate",
    icon: "bell",
    defaultConfig: { hours: 24 },
    compatibleTriggers: ["AR_INVOICE_DUE"],
  },
  {
    type: "MIN_AMOUNT",
    label: "Monto mayor o igual a...",
    shortLabel: "Monto mínimo",
    category: "Tesorería y alertas",
    description: "Filtra solo documentos, fondos o movimientos que superen un monto en CLP.",
    color: "amber",
    icon: "zap",
    defaultConfig: { amount: 500000 },
  },
  {
    type: "MAX_AMOUNT",
    label: "Monto menor o igual a...",
    shortLabel: "Monto máximo",
    category: "Tesorería y alertas",
    description: "Ideal para aprobar automáticamente gastos menores bajo un tope definido.",
    color: "emerald",
    icon: "zap",
    defaultConfig: { amount: 150000 },
  },
  {
    type: "HAS_NO_PO",
    label: "No tiene Orden de Compra (OC)",
    shortLabel: "Sin Orden de Compra",
    category: "Facturas y pagos",
    description: "Detecta facturas de proveedores que llegaron sin número de OC respaldada.",
    color: "rose",
    icon: "file-check",
    defaultConfig: {},
    compatibleTriggers: ["AP_INVOICE_RECEIVED"],
  },
  {
    type: "CROMA_RISK_IS",
    label: "Nivel de riesgo del proveedor coincide con...",
    shortLabel: "Nivel de riesgo",
    category: "Riesgo proveedores",
    description: "Filtra proveedores según su clasificación SII/CMF/PJUD (Alto, Medio o Sin evaluar).",
    color: "rose",
    icon: "shield",
    defaultConfig: { level: "HIGH" },
    compatibleTriggers: ["AP_INVOICE_RECEIVED", "PRE_PAYROLL_CHECK"],
  },
];

export const ACTION_CATALOG: CatalogItem<ActionType>[] = [
  {
    type: "GENERATE_PAYKU_LINK",
    label: "Generar link de pago online (1 clic)",
    shortLabel: "Crear link de pago",
    category: "Cobranzas",
    description: "Crea automáticamente un enlace de cobro Payku para cada factura elegible sin link activo.",
    color: "emerald",
    icon: "credit-card",
    defaultConfig: { paymentMethod: 99 },
    compatibleTriggers: ["AR_INVOICE_DUE"],
  },
  {
    type: "SEND_COLLECTION_REMINDER",
    label: "Enviar recordatorio de cobranza",
    shortLabel: "Enviar cobranza",
    category: "Cobranzas",
    description: "Redacta y despacha el mensaje de cobranza (con link de pago si existe) y actualiza el historial.",
    color: "blue",
    icon: "send",
    defaultConfig: { channel: "WHATSAPP", tone: "FORMAL" },
    compatibleTriggers: ["AR_INVOICE_DUE"],
  },
  {
    type: "SEND_FUND_PORTAL_REMINDER",
    label: "Enviar recordatorio de rendición con link seguro",
    shortLabel: "Recordar rendición",
    category: "Fondos y rendiciones",
    description: "Prepara el enlace de acceso rápido al Portal de Rendiciones y notifica al responsable.",
    color: "emerald",
    icon: "receipt",
    defaultConfig: { channel: "WHATSAPP" },
    compatibleTriggers: ["FUND_CLOSING_SOON"],
  },
  {
    type: "FLAG_OR_BLOCK_DOCUMENT",
    label: "Cambiar estado del documento",
    shortLabel: "Cambiar estado",
    category: "Facturas y pagos",
    description: "Mueve automáticamente el documento a En revisión, Bloqueado o Aprobado y registra auditoría.",
    color: "amber",
    icon: "file-check",
    defaultConfig: { targetStatus: "REVIEW" },
    compatibleTriggers: ["AP_INVOICE_RECEIVED", "PRE_PAYROLL_CHECK"],
  },
  {
    type: "RUN_CROMA_VERIFICATION",
    label: "Verificar riesgo de proveedores antes de nómina",
    shortLabel: "Control de riesgo",
    category: "Riesgo proveedores",
    description: "Evalúa riesgo legal y tributario de proveedores en nómina y opcionalmente bloquea los de riesgo alto.",
    color: "rose",
    icon: "shield",
    defaultConfig: { blockHighRisk: false },
    compatibleTriggers: ["PRE_PAYROLL_CHECK", "AP_INVOICE_RECEIVED"],
  },
  {
    type: "CREATE_AUDIT_ALERT",
    label: "Notificar a equipo y registrar en auditoría",
    shortLabel: "Notificar equipo",
    category: "Tesorería y alertas",
    description: "Deja una alerta auditable dirigida a Gerencia, Tesorería o Administración.",
    color: "slate",
    icon: "bell",
    defaultConfig: { targetRole: "TREASURER", note: "Revisar elementos detectados por automatización" },
  },
];

export interface ShortcutTemplate {
  key: string;
  name: string;
  description: string;
  icon: ShortcutIcon;
  color: ShortcutColor;
  enabled: boolean;
  starter?: boolean;
  triggerType: TriggerType;
  triggerConfig: Record<string, string | number | boolean>;
  conditions: ConditionBlock[];
  actions: ActionBlock[];
}

export const SHORTCUT_TEMPLATES: ShortcutTemplate[] = [
  {
    key: "smart-dunning",
    name: "Cobranza inteligente anti-papelón",
    description: "Cobra facturas por vencer o vencidas generando link Payku, pero pausa automáticamente si hay Netting o promesa vigente.",
    icon: "send",
    color: "blue",
    enabled: true,
    starter: true,
    triggerType: "AR_INVOICE_DUE",
    triggerConfig: { timing: "PRE_DUE_3D" },
    conditions: [
      { id: "cond-netting", type: "EXCLUDE_NETTING", config: {} },
      { id: "cond-promise", type: "EXCLUDE_PROMISED", config: {} },
      { id: "cond-cooldown", type: "COOLDOWN_HOURS", config: { hours: 24 } },
    ],
    actions: [
      { id: "act-payku", type: "GENERATE_PAYKU_LINK", config: { paymentMethod: 99 } },
      { id: "act-remind", type: "SEND_COLLECTION_REMINDER", config: { channel: "WHATSAPP", tone: "FORMAL" } },
    ],
  },
  {
    key: "fund-closing",
    name: "Recordar cierre de fondos por rendir",
    description: "Avisa a jefes de obra cuando un fondo abierto tiene saldo sin rendir antes de su fecha de cierre.",
    icon: "receipt",
    color: "emerald",
    enabled: true,
    starter: true,
    triggerType: "FUND_CLOSING_SOON",
    triggerConfig: { windowDays: 30 },
    conditions: [
      { id: "cond-min-fund", type: "MIN_AMOUNT", config: { amount: 10000 } },
    ],
    actions: [
      { id: "act-fund-link", type: "SEND_FUND_PORTAL_REMINDER", config: { channel: "WHATSAPP" } },
      { id: "act-fund-log", type: "CREATE_AUDIT_ALERT", config: { targetRole: "TREASURER", note: "Recordatorios de rendición despachados" } },
    ],
  },
  {
    key: "pre-payroll-croma",
    name: "Escudo de riesgo antes de nómina",
    description: "Revisa proveedores con pagos aprobados para detectar alertas en SII/CMF/PJUD o evaluaciones desactualizadas.",
    icon: "shield",
    color: "rose",
    enabled: true,
    starter: true,
    triggerType: "PRE_PAYROLL_CHECK",
    triggerConfig: { staleDays: 7 },
    conditions: [],
    actions: [
      { id: "act-croma-watch", type: "RUN_CROMA_VERIFICATION", config: { blockHighRisk: false } },
      { id: "act-croma-alert", type: "CREATE_AUDIT_ALERT", config: { targetRole: "APPROVER", note: "Alerta de riesgo pre-nómina detectada" } },
    ],
  },
  {
    key: "ap-no-po-guard",
    name: "Retener facturas altas sin Orden de Compra",
    description: "Si llega una factura de compra sobre $2.500.000 sin OC asociada, la envía a revisión y avisa a Gerencia.",
    icon: "file-check",
    color: "amber",
    enabled: true,
    starter: true,
    triggerType: "AP_INVOICE_RECEIVED",
    triggerConfig: { status: "PENDING" },
    conditions: [
      { id: "cond-ap-min", type: "MIN_AMOUNT", config: { amount: 2500000 } },
      { id: "cond-ap-nopo", type: "HAS_NO_PO", config: {} },
    ],
    actions: [
      { id: "act-ap-review", type: "FLAG_OR_BLOCK_DOCUMENT", config: { targetStatus: "REVIEW" } },
      { id: "act-ap-alert", type: "CREATE_AUDIT_ALERT", config: { targetRole: "APPROVER", note: "Factura mayor a $2.5M retenida sin OC" } },
    ],
  },
  {
    key: "auto-approve-small-ap",
    name: "Aprobación express de gastos menores",
    description: "Aprueba automáticamente facturas de compra pendientes bajo $150.000 cuyo proveedor no tenga riesgo alto.",
    icon: "zap",
    color: "cyan",
    enabled: false,
    starter: false,
    triggerType: "AP_INVOICE_RECEIVED",
    triggerConfig: { status: "PENDING" },
    conditions: [
      { id: "cond-small-max", type: "MAX_AMOUNT", config: { amount: 150000 } },
    ],
    actions: [
      { id: "act-small-approve", type: "FLAG_OR_BLOCK_DOCUMENT", config: { targetStatus: "APPROVED" } },
      { id: "act-small-log", type: "CREATE_AUDIT_ALERT", config: { targetRole: "TREASURER", note: "Gastos menores aprobados automáticamente" } },
    ],
  },
  {
    key: "bank-unmatched-alert",
    name: "Vigilar cartola bancaria sin conciliar",
    description: "Detecta movimientos bancarios pendientes hace más de 3 días sobre $100.000 y alerta a Tesorería.",
    icon: "landmark",
    color: "slate",
    enabled: false,
    starter: false,
    triggerType: "BANK_UNMATCHED",
    triggerConfig: { olderThanDays: 3 },
    conditions: [
      { id: "cond-bank-min", type: "MIN_AMOUNT", config: { amount: 100000 } },
    ],
    actions: [
      { id: "act-bank-alert", type: "CREATE_AUDIT_ALERT", config: { targetRole: "TREASURER", note: "Movimientos bancarios pendientes de conciliación" } },
    ],
  },
];

export const TRIGGER_TIMING_OPTIONS = [
  { value: "PRE_DUE_3D", label: "a 3 días de vencer o vencida" },
  { value: "OVERDUE_ANY", label: "ya vencida (1+ día)" },
  { value: "OVERDUE_7D", label: "con más de 7 días vencida" },
  { value: "OVERDUE_15D", label: "con más de 15 días vencida" },
];

export const AP_STATUS_OPTIONS = [
  { value: "PENDING", label: "Pendiente" },
  { value: "REVIEW", label: "En revisión" },
  { value: "APPROVED", label: "Aprobada" },
];

export const CROMA_LEVEL_OPTIONS = [
  { value: "HIGH", label: "Riesgo Alto" },
  { value: "MEDIUM", label: "Riesgo Medio" },
  { value: "UNKNOWN", label: "Sin auditoría vigente" },
];

export const CHANNEL_OPTIONS = [
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "EMAIL", label: "Correo electrónico" },
  { value: "BOTH", label: "WhatsApp + Correo" },
];

export const TONE_OPTIONS = [
  { value: "PREVENTIVE", label: "Amigable preventivo" },
  { value: "FORMAL", label: "Cobranza formal" },
  { value: "ESCALATED", label: "Escalamiento gerencial" },
];

export const TARGET_STATUS_OPTIONS = [
  { value: "REVIEW", label: "En revisión" },
  { value: "BLOCKED", label: "Bloqueado" },
  { value: "APPROVED", label: "Aprobado" },
];

export const ROLE_OPTIONS = [
  { value: "ADMIN", label: "Administración" },
  { value: "APPROVER", label: "Gerencia" },
  { value: "TREASURER", label: "Tesorería" },
];

export const PAYKU_METHOD_OPTIONS = [
  { value: 99, label: "Todos los medios (Webpay, Fintoc, Khipu)" },
  { value: 1, label: "Solo Webpay Plus" },
  { value: 19, label: "Solo Transferencia Fintoc" },
];

export function summarizeTrigger(
  triggerType: TriggerType,
  config: Record<string, string | number | boolean>
): string {
  switch (triggerType) {
    case "AR_INVOICE_DUE": {
      const opt = TRIGGER_TIMING_OPTIONS.find((o) => o.value === String(config.timing ?? "PRE_DUE_3D"));
      return `Cuando una factura por cobrar esté ${opt?.label ?? "vencida"}`;
    }
    case "AP_INVOICE_RECEIVED": {
      const opt = AP_STATUS_OPTIONS.find((o) => o.value === String(config.status ?? "PENDING"));
      return `Cuando haya una factura de proveedor en estado ${opt?.label ?? "Pendiente"}`;
    }
    case "FUND_CLOSING_SOON": {
      const days = Number(config.windowDays ?? 15);
      return `Cuando un fondo abierto cierre en ≤ ${days} días`;
    }
    case "PRE_PAYROLL_CHECK": {
      const days = Number(config.staleDays ?? 7);
      return `Antes de nómina si la evaluación de riesgo supera ${days} días`;
    }
    case "BANK_UNMATCHED": {
      const days = Number(config.olderThanDays ?? 3);
      return `Cuando un movimiento bancario lleve > ${days} días sin conciliar`;
    }
  }
}
