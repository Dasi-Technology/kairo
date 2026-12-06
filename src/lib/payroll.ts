import {
  PayrollDocInput,
  resolvePayrollTarget,
  validateRutMod11,
} from "./deterministic";

export type BankFormat =
  | "banco_estado"
  | "banco_chile"
  | "banco_chile_txt"
  | "santander"
  | "bci"
  | "custom";

export const SBIF_BANK_CODES: Record<string, string> = {
  "banco de chile": "001",
  "banco internacional": "009",
  scotiabank: "014",
  bci: "016",
  "banco bice": "028",
  "banco santander": "037",
  "banco itaú": "039",
  "banco itau": "039",
  "banco security": "049",
  "banco falabella": "051",
  "banco ripley": "053",
  "banco consorcio": "055",
  bancoestado: "012",
  "banco estado": "012",
};

export function getSbifCode(bankName: string): string {
  const key = bankName.trim().toLowerCase();
  return SBIF_BANK_CODES[key] ?? "000";
}

export function sanitizeBankText(text: string, maxLen: number): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 .,#\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export interface PayrollValidationIssue {
  severity: "ERROR" | "WARNING";
  folio: string;
  supplier: string;
  code:
    | "MISSING_PAYER_ACCOUNT"
    | "INVALID_BENEFICIARY_RUT"
    | "MISSING_BANK_ACCOUNT"
    | "UNKNOWN_SBIF_CODE"
    | "INVALID_AMOUNT"
    | "FACTORING_INCOMPLETE";
  message: string;
}

export interface PayrollValidationResult {
  valid: boolean;
  errors: PayrollValidationIssue[];
  warnings: PayrollValidationIssue[];
}

export function validatePayrollBatch(
  docs: PayrollDocInput[],
  payerAccount?: string
): PayrollValidationResult {
  const errors: PayrollValidationIssue[] = [];
  const warnings: PayrollValidationIssue[] = [];

  if (!payerAccount || payerAccount.trim().length < 5) {
    errors.push({
      severity: "ERROR",
      folio: "NÓMINA",
      supplier: "Empresa Pagadora",
      code: "MISSING_PAYER_ACCOUNT",
      message: "Falta configurar el número de cuenta de cargo de la empresa en Configuración.",
    });
  }

  for (const d of docs) {
    const folio = d.folio ?? "S/N";
    const supplier = d.counterparty.name;
    const t = resolvePayrollTarget(d);

    const rutCheck = validateRutMod11(t.beneficiaryRut);
    if (!rutCheck.valid) {
      errors.push({
        severity: "ERROR",
        folio,
        supplier,
        code: "INVALID_BENEFICIARY_RUT",
        message: `RUT beneficiario inválido (${t.beneficiaryRut}) en factura #${folio}.`,
      });
    }

    if (d.isFactoringCeded && (!d.factoringRut || !d.factoringBankInfo)) {
      errors.push({
        severity: "ERROR",
        folio,
        supplier,
        code: "FACTORING_INCOMPLETE",
        message: `Factura #${folio} cedida a factoring (${d.factoringEntity ?? "sin entidad"}) requiere RUT y cuenta bancaria del factoring (Ley 19.983).`,
      });
    }

    if (!t.accountNumber || t.accountNumber === "SIN-CUENTA" || t.accountNumber.trim().length < 5) {
      errors.push({
        severity: "ERROR",
        folio,
        supplier,
        code: "MISSING_BANK_ACCOUNT",
        message: `${supplier} no tiene cuenta bancaria destino registrada (Fact. #${folio}).`,
      });
    }

    const sbif = getSbifCode(t.bank);
    if (sbif === "000") {
      errors.push({
        severity: "ERROR",
        folio,
        supplier,
        code: "UNKNOWN_SBIF_CODE",
        message: `Banco "${t.bank}" sin código SBIF/CMF válido para ${supplier} (Fact. #${folio}).`,
      });
    }

    if (!Number.isInteger(d.totalAmount) || d.totalAmount <= 0) {
      errors.push({
        severity: "ERROR",
        folio,
        supplier,
        code: "INVALID_AMOUNT",
        message: `Monto inválido ($${d.totalAmount}) en factura #${folio}.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function padLeft(s: string, len: number, ch = "0"): string {
  return s.slice(0, len).padStart(len, ch);
}

function padRight(s: string, len: number, ch = " "): string {
  return s.slice(0, len).padEnd(len, ch);
}

export function buildStrictPayrollData(
  bank: BankFormat,
  docs: PayrollDocInput[],
  options: {
    delimiter?: ";" | ",";
    rutFormat?: "clean" | "formatted";
    payerAccount?: string;
  }
) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const defaultDelim = bank === "banco_estado" || bank === "bci" ? ";" : ",";
  const delimiter = options.delimiter ?? defaultDelim;
  const rutFormat = options.rutFormat ?? "clean";
  const payerAccount = options.payerAccount || "";

  const validation = validatePayrollBatch(docs, payerAccount);

  const fmtRut = (rut: string) =>
    rutFormat === "formatted" ? rut : rut.replace(/\./g, "").trim();

  // Formato ancho fijo Office Banking Banco de Chile (.txt)
  if (bank === "banco_chile_txt") {
    const lines = docs.map((d) => {
      const t = resolvePayrollTarget(d);
      const rutClean = t.beneficiaryRut.replace(/[^0-9kK]/g, "").toUpperCase();
      const sbif = getSbifCode(t.bank);
      const accNum = t.accountNumber.replace(/[^0-9]/g, "");
      const nameClean = sanitizeBankText(t.beneficiaryName, 30);
      const glosaClean = sanitizeBankText(`PAGO FACT ${d.folio ?? "SN"}`, 30);
      const tipoCta = /vista/i.test(t.accountType) ? "02" : "01";
      // Layout de ancho fijo: [RUT 10][NOMBRE 30][SBIF 3][TIPO 2][CTA 18][MONTO 13][GLOSA 30]
      return (
        padLeft(rutClean, 10, "0") +
        padRight(nameClean, 30, " ") +
        padLeft(sbif, 3, "0") +
        tipoCta +
        padLeft(accNum, 18, "0") +
        padLeft(String(Math.round(d.totalAmount)), 13, "0") +
        padRight(glosaClean, 30, " ")
      );
    });

    const headers = ["REGISTRO_ANCHO_FIJO_BANCO_DE_CHILE (106 chars)"];
    const rowsMatrix = lines.map((l) => [l]);
    return {
      filename: `nomina-banco-chile-office-${dateStr}.txt`,
      contentType: "text/plain; charset=utf-8",
      delimiter: "",
      headers,
      rowsMatrix,
      content: lines.join("\r\n"),
      validation,
      missingBankSuppliers: validation.errors
        .filter((e) => e.code === "MISSING_BANK_ACCOUNT")
        .map((e) => e.supplier),
      totalAmount: docs.reduce((acc, d) => acc + d.totalAmount, 0),
      count: docs.length,
    };
  }

  const escapeCell = (val: string | number) => {
    const s = String(val);
    if (delimiter === ";") return s.replace(/;/g, " ");
    return `"${s.replace(/"/g, '""')}"`;
  };

  let headers: string[];
  let rowsMatrix: Array<Array<string | number>>;

  if (bank === "banco_estado") {
    headers = [
      "CUENTA_CARGO",
      "RUT_BENEFICIARIO",
      "NOMBRE_BENEFICIARIO",
      "COD_BANCO_SBIF",
      "BANCO_DESTINO",
      "TIPO_CUENTA",
      "CUENTA_DESTINO",
      "MONTO_CLP",
      "GLOSA",
      "OBSERVACION",
    ];
    rowsMatrix = docs.map((d) => {
      const t = resolvePayrollTarget(d);
      return [
        payerAccount,
        fmtRut(t.beneficiaryRut),
        sanitizeBankText(t.beneficiaryName, 40),
        getSbifCode(t.bank),
        t.bank,
        t.accountType,
        t.accountNumber,
        d.totalAmount,
        sanitizeBankText(`Pago Factura ${d.folio ?? "SN"}`, 30),
        sanitizeBankText(t.obs, 60),
      ];
    });
  } else if (bank === "santander") {
    headers = [
      "CUENTA_ORIGEN",
      "RUT_BENEFICIARIO",
      "RAZON_SOCIAL",
      "COD_BANCO",
      "BANCO_DESTINO",
      "TIPO_CUENTA",
      "CUENTA_DESTINO",
      "MONTO",
      "REFERENCIA",
      "OBSERVACION",
    ];
    rowsMatrix = docs.map((d) => {
      const t = resolvePayrollTarget(d);
      return [
        payerAccount,
        fmtRut(t.beneficiaryRut),
        sanitizeBankText(t.beneficiaryName, 40),
        getSbifCode(t.bank),
        t.bank,
        t.accountType,
        t.accountNumber,
        d.totalAmount,
        sanitizeBankText(`FACT-${d.folio ?? "SN"}`, 25),
        sanitizeBankText(t.obs, 60),
      ];
    });
  } else {
    headers = [
      "CUENTA_CARGO",
      "RUT_BENEFICIARIO",
      "NOMBRE_BENEFICIARIO",
      "COD_BANCO_SBIF",
      "BANCO",
      "TIPO_CUENTA",
      "NUMERO_CUENTA",
      "MONTO_CLP",
      "GLOSA",
      "OBSERVACION_LEY_19983",
    ];
    rowsMatrix = docs.map((d) => {
      const t = resolvePayrollTarget(d);
      return [
        payerAccount,
        fmtRut(t.beneficiaryRut),
        sanitizeBankText(t.beneficiaryName, 40),
        getSbifCode(t.bank),
        t.bank,
        t.accountType,
        t.accountNumber,
        d.totalAmount,
        sanitizeBankText(`Pago Factura ${d.folio ?? "SN"}`, 30),
        sanitizeBankText(t.obs, 60),
      ];
    });
  }

  const csvLines = [
    headers.join(delimiter),
    ...rowsMatrix.map((row) => row.map((cell) => escapeCell(cell)).join(delimiter)),
  ];

  return {
    filename: `nomina-${bank}-${dateStr}.csv`,
    contentType: "text/csv; charset=utf-8",
    delimiter,
    headers,
    rowsMatrix,
    content: csvLines.join("\n"),
    validation,
    missingBankSuppliers: validation.errors
      .filter((e) => e.code === "MISSING_BANK_ACCOUNT")
      .map((e) => e.supplier),
    totalAmount: docs.reduce((acc, d) => acc + d.totalAmount, 0),
    count: docs.length,
  };
}
