export interface DefaultAccountDef {
  code: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  categoryMap?: string;
  isSystem?: boolean;
}

export const DEFAULT_CHILEAN_ACCOUNTS: readonly DefaultAccountDef[] = [
  { code: "110101", name: "Banco Cuenta Corriente", type: "ASSET", isSystem: true },
  { code: "110301", name: "Clientes Nacionales por Cobrar", type: "ASSET", isSystem: true },
  { code: "110501", name: "IVA Crédito Fiscal", type: "ASSET", isSystem: true },
  { code: "110601", name: "Fondos por Rendir", type: "ASSET", isSystem: true },
  { code: "210101", name: "Proveedores Nacionales por Pagar", type: "LIABILITY", isSystem: true },
  { code: "210501", name: "IVA Débito Fiscal", type: "LIABILITY", isSystem: true },
  { code: "410101", name: "Ingresos por Ventas y Servicios", type: "INCOME", isSystem: true },
  { code: "420101", name: "Otros Ingresos Bancarios", type: "INCOME", isSystem: true },
  {
    code: "510101",
    name: "Materiales de Obra",
    type: "EXPENSE",
    categoryMap: "Materiales de Obra",
  },
  {
    code: "510102",
    name: "Servicios TI y Consultoría",
    type: "EXPENSE",
    categoryMap: "Servicios TI",
  },
  {
    code: "510103",
    name: "Arriendo Maquinaria y Equipos",
    type: "EXPENSE",
    categoryMap: "Arriendo Maquinaria",
  },
  {
    code: "510201",
    name: "Alimentación y Viáticos",
    type: "EXPENSE",
    categoryMap: "Alimentación",
  },
  {
    code: "510202",
    name: "Combustible y Peajes",
    type: "EXPENSE",
    categoryMap: "Combustible y Peajes",
  },
  {
    code: "510203",
    name: "Comisiones y Gastos Bancarios",
    type: "EXPENSE",
    categoryMap: "Comisiones Bancarias",
  },
  {
    code: "510204",
    name: "Servicios Básicos y Telecomunicaciones",
    type: "EXPENSE",
    categoryMap: "Servicios Básicos (Luz / Agua / Internet)",
  },
  {
    code: "510901",
    name: "Gastos Generales",
    type: "EXPENSE",
    categoryMap: "Gastos Generales",
    isSystem: true,
  },
];

export interface AccountRef {
  id: string;
  code: string;
  name: string;
  type: string;
  categoryMap: string | null;
}

export interface DocumentForJournal {
  id: string;
  direction: string; // AP | AR | EXPENSE
  docType: string;
  folio: string | null;
  issueDate: Date;
  netAmount: number;
  taxAmount: number;
  totalAmount: number;
  category: string | null;
  fundId: string | null;
  costCenterId: string | null;
  counterparty: {
    rut: string;
    name: string;
  };
}

export interface BuiltJournalLine {
  accountId: string;
  accountCode: string;
  costCenterId: string | null;
  counterpartyRut: string | null;
  description: string;
  debit: number;
  credit: number;
}

export interface BuiltJournalEntry {
  gloss: string;
  sourceType: "AP_INVOICE" | "AR_INVOICE" | "EXPENSE";
  sourceId: string;
  date: Date;
  lines: BuiltJournalLine[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function findAccountByCode(accounts: AccountRef[], code: string): AccountRef | undefined {
  return accounts.find((a) => a.code === code);
}

function resolveExpenseAccount(accounts: AccountRef[], category: string | null): AccountRef {
  if (category) {
    const normCat = normalize(category);
    const exact = accounts.find(
      (a) => a.type === "EXPENSE" && a.categoryMap && normalize(a.categoryMap) === normCat
    );
    if (exact) return exact;

    const partial = accounts.find(
      (a) =>
        a.type === "EXPENSE" &&
        ((a.categoryMap && normCat.includes(normalize(a.categoryMap))) ||
          normalize(a.name).includes(normCat) ||
          normCat.includes(normalize(a.name)))
    );
    if (partial) return partial;
  }

  return (
    findAccountByCode(accounts, "510901") ??
    accounts.find((a) => a.type === "EXPENSE") ??
    accounts[0]
  );
}

/**
 * Construye un asiento contable cuadrado (Debe === Haber en enteros CLP)
 * para cualquier documento AP, AR o EXPENSE.
 */
export function buildJournalEntryForDocument(
  doc: DocumentForJournal,
  accounts: AccountRef[]
): BuiltJournalEntry {
  const net = Math.round(doc.netAmount);
  const tax = Math.round(doc.taxAmount);
  const total = Math.round(doc.totalAmount);
  // Garantizar cuadratura exacta si net+tax difiere levemente de total
  const adjustedNet = net + tax === total ? net : total - tax;
  const folioLabel = doc.folio ? `#${doc.folio}` : "S/N";
  const lines: BuiltJournalLine[] = [];

  if (doc.direction === "AR") {
    const arAcc = findAccountByCode(accounts, "110301") ?? accounts[0];
    const incomeAcc =
      doc.docType === "INGRESO_BANCARIO"
        ? findAccountByCode(accounts, "420101") ?? findAccountByCode(accounts, "410101") ?? accounts[0]
        : findAccountByCode(accounts, "410101") ?? accounts[0];
    const ivaDebAcc = findAccountByCode(accounts, "210501") ?? accounts[0];

    lines.push({
      accountId: arAcc.id,
      accountCode: arAcc.code,
      costCenterId: doc.costCenterId,
      counterpartyRut: doc.counterparty.rut,
      description: `Factura Venta ${folioLabel} ${doc.counterparty.name}`,
      debit: total,
      credit: 0,
    });
    if (adjustedNet > 0) {
      lines.push({
        accountId: incomeAcc.id,
        accountCode: incomeAcc.code,
        costCenterId: doc.costCenterId,
        counterpartyRut: doc.counterparty.rut,
        description: `Ingreso neto ${folioLabel}`,
        debit: 0,
        credit: adjustedNet,
      });
    }
    if (tax > 0) {
      lines.push({
        accountId: ivaDebAcc.id,
        accountCode: ivaDebAcc.code,
        costCenterId: null,
        counterpartyRut: doc.counterparty.rut,
        description: `IVA Débito Fiscal 19% ${folioLabel}`,
        debit: 0,
        credit: tax,
      });
    }

    const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
    const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
    return {
      gloss: `Centralización Venta ${folioLabel} — ${doc.counterparty.name}`,
      sourceType: "AR_INVOICE",
      sourceId: doc.id,
      date: doc.issueDate,
      lines,
      totalDebit,
      totalCredit,
      balanced: totalDebit === totalCredit && totalDebit > 0,
    };
  }

  // AP o EXPENSE
  const expAcc = resolveExpenseAccount(accounts, doc.category);
  const ivaCredAcc = findAccountByCode(accounts, "110501") ?? accounts[0];
  const creditAcc =
    doc.direction === "EXPENSE" && doc.fundId
      ? findAccountByCode(accounts, "110601") ?? findAccountByCode(accounts, "210101") ?? accounts[0]
      : doc.docType === "GASTO_BANCARIO"
      ? findAccountByCode(accounts, "110101") ?? accounts[0]
      : findAccountByCode(accounts, "210101") ?? accounts[0];

  const isBoleta = doc.docType === "BOLETA" || doc.docType === "GASTO_BANCARIO";
  const docTypeLabel =
    doc.docType === "GASTO_BANCARIO"
      ? "Gasto bancario"
      : doc.docType === "INGRESO_BANCARIO"
      ? "Ingreso bancario"
      : doc.docType === "BOLETA"
      ? "Boleta"
      : doc.docType === "FACTURA"
      ? "Factura"
      : doc.docType;
  if (isBoleta || tax <= 0) {
    // Boletas y gastos bancarios no recuperan IVA crédito fiscal
    lines.push({
      accountId: expAcc.id,
      accountCode: expAcc.code,
      costCenterId: doc.costCenterId,
      counterpartyRut: doc.counterparty.rut,
      description: `${docTypeLabel} ${folioLabel} ${doc.counterparty.name}`,
      debit: total,
      credit: 0,
    });
  } else {
    if (adjustedNet > 0) {
      lines.push({
        accountId: expAcc.id,
        accountCode: expAcc.code,
        costCenterId: doc.costCenterId,
        counterpartyRut: doc.counterparty.rut,
        description: `Neto ${docTypeLabel} ${folioLabel} ${doc.counterparty.name}`,
        debit: adjustedNet,
        credit: 0,
      });
    }
    lines.push({
      accountId: ivaCredAcc.id,
      accountCode: ivaCredAcc.code,
      costCenterId: null,
      counterpartyRut: doc.counterparty.rut,
      description: `IVA Crédito Fiscal 19% ${folioLabel}`,
      debit: tax,
      credit: 0,
    });
  }

  lines.push({
    accountId: creditAcc.id,
    accountCode: creditAcc.code,
    costCenterId: doc.costCenterId,
    counterpartyRut: doc.counterparty.rut,
    description:
      doc.direction === "EXPENSE" && doc.fundId
        ? `Rendición contra Fondo por Rendir (${folioLabel})`
        : `Cuenta por pagar ${doc.counterparty.name} (${folioLabel})`,
    debit: 0,
    credit: total,
  });

  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);

  return {
    gloss:
      doc.direction === "EXPENSE"
        ? `Centralización Gasto/Rendición ${folioLabel} — ${doc.counterparty.name}`
        : `Centralización Compra ${folioLabel} — ${doc.counterparty.name}`,
    sourceType: doc.direction === "EXPENSE" ? "EXPENSE" : "AP_INVOICE",
    sourceId: doc.id,
    date: doc.issueDate,
    lines,
    totalDebit,
    totalCredit,
    balanced: totalDebit === totalCredit && totalDebit > 0,
  };
}

export type ErpExportFormat = "NUBOX" | "SOFTLAND" | "DEFONTANA" | "STANDARD_CSV";

export interface ExportableJournalEntry {
  entryNumber: number;
  date: Date | string;
  gloss: string;
  sourceType: string;
  lines: Array<{
    account: { code: string; name: string };
    costCenter?: { code: string; name: string } | null;
    counterpartyRut?: string | null;
    description: string;
    debit: number;
    credit: number;
  }>;
}

function fmtDateCL(d: Date | string): string {
  const iso = typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const [y, m, day] = iso.split("-");
  return `${day}/${m}/${y}`;
}

function cleanCell(v: string | number): string {
  return String(v).replace(/[;\r\n]+/g, " ").trim();
}

export function exportJournalEntriesToErp(
  entries: ExportableJournalEntry[],
  format: ErpExportFormat
): { filename: string; content: string; rowCount: number } {
  const dateTag = new Date().toISOString().slice(0, 10);
  const rows: string[] = [];

  if (format === "NUBOX") {
    rows.push("TipoComprobante;Numero;Fecha;Glosa;CuentaContable;Debe;Haber;RutAuxiliar;CentroCosto");
    for (const e of entries) {
      const tipo = e.sourceType === "AR_INVOICE" ? "Ingreso" : "Traspaso";
      const fecha = fmtDateCL(e.date);
      for (const l of e.lines) {
        rows.push(
          [
            tipo,
            e.entryNumber,
            fecha,
            cleanCell(l.description || e.gloss),
            l.account.code,
            l.debit,
            l.credit,
            cleanCell((l.counterpartyRut ?? "").replace(/\./g, "")),
            cleanCell(l.costCenter?.code ?? ""),
          ].join(";")
        );
      }
    }
    return {
      filename: `kairo-nubox-${dateTag}.csv`,
      content: rows.join("\n"),
      rowCount: rows.length - 1,
    };
  }

  if (format === "SOFTLAND") {
    rows.push("TIPO_COMP;NUM_COMP;FECHA;CUENTA;DEBE;HABER;GLOSA;AUXILIAR_RUT;CENTRO_COSTO");
    for (const e of entries) {
      const tipo = e.sourceType === "AR_INVOICE" ? "I" : e.sourceType === "AP_INVOICE" ? "T" : "E";
      const fecha = fmtDateCL(e.date);
      for (const l of e.lines) {
        rows.push(
          [
            tipo,
            e.entryNumber,
            fecha,
            l.account.code,
            l.debit,
            l.credit,
            cleanCell(l.description || e.gloss).slice(0, 60),
            cleanCell((l.counterpartyRut ?? "").replace(/\./g, "")),
            cleanCell(l.costCenter?.code ?? ""),
          ].join(";")
        );
      }
    }
    return {
      filename: `kairo-softland-${dateTag}.csv`,
      content: rows.join("\n"),
      rowCount: rows.length - 1,
    };
  }

  if (format === "DEFONTANA") {
    rows.push("Fecha;TipoComprobante;Folio;GlosaGeneral;CodigoCuenta;CentroNegocio;RutAuxiliar;Debe;Haber");
    for (const e of entries) {
      const tipo = e.sourceType === "AR_INVOICE" ? "VENTA" : "TRASPASO";
      const fecha = fmtDateCL(e.date);
      for (const l of e.lines) {
        rows.push(
          [
            fecha,
            tipo,
            e.entryNumber,
            cleanCell(e.gloss),
            l.account.code,
            cleanCell(l.costCenter?.code ?? "GENERAL"),
            cleanCell((l.counterpartyRut ?? "").replace(/\./g, "")),
            l.debit,
            l.credit,
          ].join(";")
        );
      }
    }
    return {
      filename: `kairo-defontana-${dateTag}.csv`,
      content: rows.join("\n"),
      rowCount: rows.length - 1,
    };
  }

  // STANDARD_CSV
  rows.push(
    "ASIENTO;FECHA;ORIGEN;GLOSA;CODIGO_CUENTA;NOMBRE_CUENTA;CENTRO_COSTO;RUT;DESCRIPCION;DEBE_CLP;HABER_CLP"
  );
  for (const e of entries) {
    const fecha = typeof e.date === "string" ? e.date.slice(0, 10) : e.date.toISOString().slice(0, 10);
    for (const l of e.lines) {
      rows.push(
        [
          e.entryNumber,
          fecha,
          e.sourceType,
          cleanCell(e.gloss),
          l.account.code,
          cleanCell(l.account.name),
          cleanCell(l.costCenter?.code ?? ""),
          cleanCell(l.counterpartyRut ?? ""),
          cleanCell(l.description),
          l.debit,
          l.credit,
        ].join(";")
      );
    }
  }
  return {
    filename: `kairo-contabilidad-${dateTag}.csv`,
    content: rows.join("\n"),
    rowCount: rows.length - 1,
  };
}
