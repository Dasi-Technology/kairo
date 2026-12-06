import {
  BankStatementParserStrategy,
  ParsedBankRow,
  ParsedBankStatement,
  detectDelimiter,
  getNonEmptyLines,
  normalizeText,
  parseChileanDate,
  parseClpNumber,
  splitCsvLine,
} from "./types";

/**
 * Estrategia para Cartolas de Banco de Chile (Cargos (CLP) / Abonos (CLP) / Canal o Sucursal).
 */
export class BancoChileStrategy implements BankStatementParserStrategy {
  readonly id = "banco_chile";
  readonly bankName = "Banco de Chile";

  canParse(rawCsv: string): boolean {
    const norm = normalizeText(rawCsv);
    return (
      norm.includes("banco de chile") ||
      (norm.includes("canal o sucursal") && norm.includes("cargos"))
    );
  }

  parse(rawCsv: string): ParsedBankStatement {
    const lines = getNonEmptyLines(rawCsv);
    const delimiter = detectDelimiter(lines);
    const year = new Date().getFullYear();

    const headerIdx = lines.findIndex((l) => {
      const lower = normalizeText(l);
      return lower.includes("fecha") && (lower.includes("descripcion") || lower.includes("detalle"));
    });

    if (headerIdx === -1) {
      return { strategyId: this.id, bankName: this.bankName, rows: [] };
    }

    const headers = splitCsvLine(lines[headerIdx], delimiter).map(normalizeText);
    const idxDate = headers.findIndex((h) => h.includes("fecha"));
    const idxDesc = headers.findIndex((h) => h.includes("descripcion") || h.includes("detalle"));
    const idxCargo = headers.findIndex((h) => h.includes("cargo"));
    const idxAbono = headers.findIndex((h) => h.includes("abono"));

    const rows: ParsedBankRow[] = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      if (/total|saldo final/i.test(lines[i])) break;
      const cols = splitCsvLine(lines[i], delimiter);
      const rawDate = cols[idxDate] ?? "";
      const rawDesc = cols[idxDesc] ?? "";
      if (!rawDate || !rawDesc) continue;

      const abono = idxAbono >= 0 ? parseClpNumber(cols[idxAbono]) : 0;
      const cargo = idxCargo >= 0 ? parseClpNumber(cols[idxCargo]) : 0;
      const amount = abono > 0 ? abono : cargo > 0 ? -Math.abs(cargo) : 0;
      if (amount === 0) continue;

      rows.push({
        date: parseChileanDate(rawDate, year),
        description: rawDesc,
        amount,
        isSelfTransfer: /traspaso.*cuenta propia/i.test(rawDesc),
      });
    }

    return { strategyId: this.id, bankName: this.bankName, rows };
  }
}
