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
 * Estrategia genérica de respaldo para cualquier CSV bancario chileno (BCI, Itaú, Scotiabank, etc.).
 */
export class GenericChileBankStrategy implements BankStatementParserStrategy {
  readonly id = "generic";
  readonly bankName = "Cartola Genérica (CSV)";

  canParse(): boolean {
    return true;
  }

  parse(rawCsv: string): ParsedBankStatement {
    const lines = getNonEmptyLines(rawCsv);
    const delimiter = detectDelimiter(lines);
    const year = new Date().getFullYear();

    const headerIdx = lines.findIndex((l) => {
      const lower = normalizeText(l);
      return (
        lower.includes("fecha") &&
        (lower.includes("descripcion") || lower.includes("glosa") || lower.includes("detalle"))
      );
    });

    if (headerIdx === -1) {
      return { strategyId: this.id, bankName: this.bankName, rows: [] };
    }

    const headers = splitCsvLine(lines[headerIdx], delimiter).map(normalizeText);
    const idxDate = headers.findIndex((h) => h.includes("fecha"));
    const idxDesc = headers.findIndex(
      (h) => h.includes("descripcion") || h.includes("glosa") || h.includes("detalle")
    );
    const idxAbono = headers.findIndex((h) => h.includes("abono") || h.includes("deposito"));
    const idxCargo = headers.findIndex((h) => h.includes("cargo") || h.includes("giro"));
    const idxMonto = headers.findIndex((h) => h === "monto" || h.includes("importe"));

    const rows: ParsedBankRow[] = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      if (/subtotales|notas:|saldo final/i.test(lines[i])) break;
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
        isSelfTransfer: false,
      });
    }

    return { strategyId: this.id, bankName: this.bankName, rows };
  }
}
