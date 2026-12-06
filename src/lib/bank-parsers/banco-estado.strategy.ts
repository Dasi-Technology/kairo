import {
  BankStatementParserStrategy,
  ParsedBankRow,
  ParsedBankStatement,
  detectDelimiter,
  getNonEmptyLines,
  isSelfTransferByHolder,
  normalizeText,
  parseChileanDate,
  parseClpNumber,
  splitCsvLine,
} from "./types";

/**
 * Estrategia específica para Cartola Cuenta Corriente / Vista de BancoEstado (Chile).
 */
export class BancoEstadoStrategy implements BankStatementParserStrategy {
  readonly id = "banco_estado";
  readonly bankName = "BancoEstado";

  canParse(rawCsv: string): boolean {
    const norm = normalizeText(rawCsv);
    return (
      norm.includes("bancoestado") ||
      (norm.includes("cartola cuenta corriente") &&
        norm.includes("detalle de movimientos"))
    );
  }

  parse(rawCsv: string): ParsedBankStatement {
    const lines = getNonEmptyLines(rawCsv);
    const delimiter = detectDelimiter(lines);

    let accountNumber: string | undefined;
    let holderName: string | undefined;
    let holderRut: string | undefined;
    let periodStart: string | undefined;
    let periodEnd: string | undefined;
    let previousBalance: number | undefined;
    let finalBalance: number | undefined;
    let inferredYear = new Date().getFullYear();

    for (let i = 0; i < Math.min(lines.length, 25); i++) {
      const cols = splitCsvLine(lines[i], delimiter);
      const joined = lines[i];

      const acctMatch = joined.match(/N°\s*(\d{6,})/);
      if (acctMatch && !accountNumber) accountNumber = acctMatch[1];

      if (/^Nombre$/i.test(cols[0]) && i + 1 < lines.length) {
        const nextCols = splitCsvLine(lines[i + 1], delimiter);
        holderName = nextCols[0] || undefined;
        const rutCol = nextCols.find((c) => /\d{1,2}\.?\d{3}\.?\d{3}-[0-9kK]/.test(c));
        if (rutCol) holderRut = rutCol;
      }

      if (/Fecha Inicio/i.test(cols[0])) {
        periodStart = cols[1] || undefined;
        periodEnd = cols[3] || undefined;
        const yr = (cols[1] || cols[3] || "").match(/(20\d{2})/);
        if (yr) inferredYear = Number(yr[1]);
      }
      if (/Fecha Emisi[oó]n/i.test(joined)) {
        const yr = joined.match(/(20\d{2})/);
        if (yr) inferredYear = Number(yr[1]);
      }
      if (/Saldo Anterior/i.test(joined)) {
        const idx = cols.findIndex((c) => /Saldo Anterior/i.test(c));
        if (idx >= 0 && cols[idx + 1]) previousBalance = parseClpNumber(cols[idx + 1]);
      }
      if (/Saldo Final/i.test(joined)) {
        const idx = cols.findIndex((c) => /Saldo Final/i.test(c));
        if (idx >= 0 && cols[idx + 1]) finalBalance = parseClpNumber(cols[idx + 1]);
      }
    }

    const headerIdx = lines.findIndex((l) => {
      const lower = normalizeText(l);
      return lower.includes("fecha") && lower.includes("descripcion");
    });

    if (headerIdx === -1) {
      return { strategyId: this.id, bankName: this.bankName, rows: [] };
    }

    const headers = splitCsvLine(lines[headerIdx], delimiter).map(normalizeText);
    const idxDate = headers.findIndex((h) => h.includes("fecha"));
    const idxOp = headers.findIndex((h) => h.includes("operacion"));
    const idxDesc = headers.findIndex((h) => h.includes("descripcion"));
    const idxAbono = headers.findIndex((h) => h.includes("abono"));
    const idxCargo = headers.findIndex((h) => h.includes("cargo"));

    const rows: ParsedBankRow[] = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      if (/subtotales|notas:/i.test(lines[i])) break;
      const cols = splitCsvLine(lines[i], delimiter);
      const rawDate = cols[idxDate] ?? "";
      const rawDesc = cols[idxDesc] ?? "";
      if (!rawDate || !rawDesc) continue;

      const abono = idxAbono >= 0 ? parseClpNumber(cols[idxAbono]) : 0;
      const cargo = idxCargo >= 0 ? parseClpNumber(cols[idxCargo]) : 0;
      const amount = abono > 0 ? abono : cargo > 0 ? -cargo : 0;
      if (amount === 0) continue;

      rows.push({
        date: parseChileanDate(rawDate, inferredYear),
        operationNumber: idxOp >= 0 ? cols[idxOp] || undefined : undefined,
        description: rawDesc,
        amount,
        isSelfTransfer: isSelfTransferByHolder(rawDesc, holderName),
      });
    }

    return {
      strategyId: this.id,
      bankName: this.bankName,
      accountNumber,
      holderName,
      holderRut,
      periodStart,
      periodEnd,
      previousBalance,
      finalBalance,
      rows,
    };
  }
}
