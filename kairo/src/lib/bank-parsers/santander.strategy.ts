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
 * Estrategia para Cartolas de Banco Santander Chile.
 */
export class SantanderStrategy implements BankStatementParserStrategy {
  readonly id = "santander";
  readonly bankName = "Banco Santander";

  canParse(rawCsv: string): boolean {
    const norm = normalizeText(rawCsv);
    return norm.includes("santander");
  }

  parse(rawCsv: string): ParsedBankStatement {
    const lines = getNonEmptyLines(rawCsv);
    const delimiter = detectDelimiter(lines);
    const year = new Date().getFullYear();

    const headerIdx = lines.findIndex((l) => {
      const lower = normalizeText(l);
      return lower.includes("fecha") && (lower.includes("detalle") || lower.includes("descripcion"));
    });

    if (headerIdx === -1) {
      return { strategyId: this.id, bankName: this.bankName, rows: [] };
    }

    const headers = splitCsvLine(lines[headerIdx], delimiter).map(normalizeText);
    const idxDate = headers.findIndex((h) => h.includes("fecha"));
    const idxDesc = headers.findIndex((h) => h.includes("detalle") || h.includes("descripcion"));
    const idxMonto = headers.findIndex((h) => h.includes("monto"));
    const idxCargo = headers.findIndex((h) => h.includes("cargo"));
    const idxAbono = headers.findIndex((h) => h.includes("abono"));

    const rows: ParsedBankRow[] = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      if (/total|saldo final/i.test(lines[i])) break;
      const cols = splitCsvLine(lines[i], delimiter);
      const rawDate = cols[idxDate] ?? "";
      const rawDesc = cols[idxDesc] ?? "";
      if (!rawDate || !rawDesc) continue;

      let amount = 0;
      if (idxAbono >= 0 || idxCargo >= 0) {
        const abono = idxAbono >= 0 ? parseClpNumber(cols[idxAbono]) : 0;
        const cargo = idxCargo >= 0 ? parseClpNumber(cols[idxCargo]) : 0;
        amount = abono > 0 ? abono : cargo > 0 ? -Math.abs(cargo) : 0;
      } else if (idxMonto >= 0) {
        amount = parseClpNumber(cols[idxMonto]);
      }
      if (amount === 0) continue;

      rows.push({
        date: parseChileanDate(rawDate, year),
        description: rawDesc,
        amount,
        isSelfTransfer: /traspaso.*propia/i.test(rawDesc),
      });
    }

    return { strategyId: this.id, bankName: this.bankName, rows };
  }
}
