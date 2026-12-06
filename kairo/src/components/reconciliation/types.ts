export interface BankAccountItem {
  id: string;
  name: string;
  bankName: string;
  accountNumber: string;
  currency: string;
  openingBalance: number;
  statementEndingBalance: number | null;
}

export interface ReconciliationPeriodItem {
  id: string;
  bankAccountId: string;
  periodKey: string; // YYYY-MM
  status: "OPEN" | "CLOSED" | string;
  statementBalance: number | null;
  closedAt: string | null;
  closedBy: string | null;
  notes: string | null;
}

export interface BankTxMatch {
  id: string;
  matchedAmount: number;
  confidence: number;
  reason: string;
  confirmedByHuman: boolean;
  createdBy: string | null;
  adjustmentReason: string | null;
  createdAt: string;
  document: {
    id: string;
    folio: string | null;
    docType: string;
    category: string | null;
    totalAmount: number;
    paidAmount?: number;
    counterparty: { name: string; rut: string };
  };
}

export interface BankTx {
  id: string;
  bankAccountId: string | null;
  bankAccount?: BankAccountItem | null;
  date: string;
  description: string;
  amount: number;
  status: string;
  matchLevel: number | null;
  txType?: string;
  adjustmentAmount?: number | null;
  adjustmentReason?: string | null;
  notes?: string | null;
  reconciledAt?: string | null;
  reconciledBy?: string | null;
  matches: BankTxMatch[];
}

export interface DocItem {
  id: string;
  direction: string;
  docType: string;
  folio: string | null;
  issueDate: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  duplicateStatus?: string;
  counterparty: { name: string; rut: string };
}

export interface Proposal {
  bankTransactionId: string;
  documentIds: string[];
  level: 1 | 2 | 3;
  confidence: number;
  reason: string;
  autoConfirm?: boolean;
}

export interface MemoryRule {
  id: string;
  pattern: string;
  action: string;
  description: string;
  timesUsed: number;
  createdAt?: string;
}

export interface NettingItem {
  counterpartyId: string;
  counterpartyRut: string;
  counterpartyName: string;
  apDocIds: string[];
  arDocIds: string[];
  apTotal: number;
  arTotal: number;
  netBalance: number;
  cashSaved: number;
}

export const EXPENSE_CATEGORIES = [
  "Combustible y Peajes",
  "Comisiones Bancarias",
  "Servicios Básicos (Luz / Agua / Internet)",
  "Arriendos / Dividendos",
  "Viáticos y Alimentación",
  "Gastos Generales",
];

export const INCOME_CATEGORIES = [
  "Anticipo de Cliente",
  "Devolución / Reembolso",
  "Intereses Ganados",
  "Aporte / Préstamo",
  "Otros Ingresos",
];

export const ADJUSTMENT_REASONS = [
  "Pago parcial (saldo pendiente en factura)",
  "Comisión bancaria",
  "Diferencia de cambio",
  "Ajuste por redondeo / centavos",
  "Descuento pronto pago",
  "Retención / Impuesto",
  "Nota de crédito pendiente",
  "Otro ajuste contable",
];

export function formatPeriodLabel(periodKey: string): string {
  if (periodKey === "ALL") return "Todos los períodos";
  const [y, m] = periodKey.split("-");
  const months = [
    "Enero",
    "Febrero",
    "Marzo",
    "Abril",
    "Mayo",
    "Junio",
    "Julio",
    "Agosto",
    "Septiembre",
    "Octubre",
    "Noviembre",
    "Diciembre",
  ];
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${months[idx]} ${y}` : periodKey;
}
