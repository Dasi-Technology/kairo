import { formatDateCL } from "./format";

export interface ReceivableDocInput {
  id: string;
  folio: string | null;
  issueDate: Date;
  dueDate: Date | null;
  totalAmount: number;
  paidAmount: number;
  status: string;
  promisedPayDate?: Date | null;
  lastReminderAt?: Date | null;
  reminderCount?: number;
  collectionNotes?: string | null;
  counterparty: {
    id: string;
    name: string;
    rut: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
  };
  paykuPayments?: Array<{
    id: string;
    kind: string;
    orderId: string;
    paykuId: string | null;
    paymentUrl: string | null;
    amount: number;
    status: string;
    paidAt?: Date | string | null;
    createdAt: Date | string;
  }>;
}

export type AgingBucket = "CURRENT" | "DAYS_1_30" | "DAYS_31_60" | "DAYS_60_PLUS" | "PAID";

export interface EnrichedReceivable extends ReceivableDocInput {
  remainingAmount: number;
  daysOverdue: number;
  agingBucket: AgingBucket;
}

export interface ReceivablesSummary {
  totalReceivable: number;
  overdueTotal: number;
  promisedTotal: number;
  collectedTotal: number;
  dsoDays: number;
  aging: {
    current: number;
    days1to30: number;
    days31to60: number;
    days60plus: number;
  };
  items: EnrichedReceivable[];
}

export function computeReceivablesSummary(
  docs: ReceivableDocInput[],
  referenceDate = new Date()
): ReceivablesSummary {
  const refUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );

  const aging = { current: 0, days1to30: 0, days31to60: 0, days60plus: 0 };
  let totalReceivable = 0;
  let overdueTotal = 0;
  let promisedTotal = 0;
  let collectedTotal = 0;
  let totalBilled = 0;

  const items: EnrichedReceivable[] = docs.map((d) => {
    const remaining =
      d.status === "PAID" ? 0 : Math.max(0, d.totalAmount - (d.paidAmount ?? 0));
    collectedTotal += d.status === "PAID" ? d.totalAmount : d.paidAmount ?? 0;
    totalBilled += d.totalAmount;

    let daysOverdue = 0;
    let agingBucket: AgingBucket = "PAID";

    if (remaining > 0 && d.status !== "REJECTED") {
      totalReceivable += remaining;
      if (d.status === "PROMISED_TO_PAY") {
        promisedTotal += remaining;
      }

      const due = d.dueDate ?? new Date(d.issueDate.getTime() + 30 * 86400000);
      const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
      daysOverdue = Math.floor((refUtc - dueUtc) / 86400000);

      if (daysOverdue <= 0) {
        agingBucket = "CURRENT";
        aging.current += remaining;
      } else if (daysOverdue <= 30) {
        agingBucket = "DAYS_1_30";
        aging.days1to30 += remaining;
        overdueTotal += remaining;
      } else if (daysOverdue <= 60) {
        agingBucket = "DAYS_31_60";
        aging.days31to60 += remaining;
        overdueTotal += remaining;
      } else {
        agingBucket = "DAYS_60_PLUS";
        aging.days60plus += remaining;
        overdueTotal += remaining;
      }
    }

    return {
      ...d,
      remainingAmount: remaining,
      daysOverdue: Math.max(0, daysOverdue),
      agingBucket,
    };
  });

  // DSO = (Cuentas por cobrar abiertas / Ventas totales del período) * 30 días
  const dsoDays =
    totalBilled > 0 ? Math.round((totalReceivable / totalBilled) * 30) : 0;

  return {
    totalReceivable,
    overdueTotal,
    promisedTotal,
    collectedTotal,
    dsoDays,
    aging,
    items,
  };
}

export function buildCollectionReminderText(params: {
  companyName: string;
  customerName: string;
  folio: string | null;
  amount: number;
  dueDate: Date | null;
  daysOverdue: number;
  payerAccount?: string;
}): string {
  const monto = `$${Math.round(params.amount).toLocaleString("es-CL")}`;
  const dueStr = params.dueDate
    ? formatDateCL(params.dueDate)
    : "pendiente";
  const tone =
    params.daysOverdue > 0
      ? `registra ${params.daysOverdue} días de vencimiento (venció el ${dueStr})`
      : `vence el ${dueStr}`;

  return [
    `Hola equipo de ${params.customerName},`,
    `Les escribimos desde ${params.companyName} para recordarles amablemente la Factura #${params.folio ?? "S/N"} por ${monto}, la cual ${tone}.`,
    params.payerAccount
      ? `Datos de transferencia: Cuenta ${params.payerAccount}.`
      : null,
    `Si ya realizaron el pago, por favor respóndenos con el comprobante o indíquennos la fecha programada de pago. ¡Muchas gracias!`,
  ]
    .filter(Boolean)
    .join("\n");
}
