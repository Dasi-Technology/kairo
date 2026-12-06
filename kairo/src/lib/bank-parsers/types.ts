export interface ParsedBankRow {
  date: string; // ISO YYYY-MM-DD
  operationNumber?: string;
  description: string;
  amount: number; // + Abono, - Cargo
  isSelfTransfer: boolean;
}

export interface ParsedBankStatement {
  strategyId: string;
  bankName: string;
  accountNumber?: string;
  holderName?: string;
  holderRut?: string;
  periodStart?: string;
  periodEnd?: string;
  previousBalance?: number;
  finalBalance?: number;
  rows: ParsedBankRow[];
}

export interface BankStatementParserStrategy {
  readonly id: string;
  readonly bankName: string;
  canParse(rawCsv: string): boolean;
  parse(rawCsv: string): ParsedBankStatement;
}

const MONTH_MAP: Record<string, number> = {
  ene: 0,
  jan: 0,
  feb: 1,
  mar: 2,
  abr: 3,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  ago: 7,
  aug: 7,
  sep: 8,
  set: 8,
  oct: 9,
  nov: 10,
  dic: 11,
  dec: 11,
};

export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function parseClpNumber(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw
    .replace(/\$/g, "")
    .replace(/\./g, "")
    .replace(/\s+/g, "")
    .replace(/,/g, ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function detectDelimiter(lines: string[]): string {
  const sample =
    lines.find((l) => /descripci[oó]n|abono|cargo|monto|detalle/i.test(l)) ??
    lines[0] ??
    "";
  return (sample.match(/;/g)?.length ?? 0) > (sample.match(/,/g)?.length ?? 0)
    ? ";"
    : ",";
}

export function parseChileanDate(raw: string, fallbackYear: number): string {
  const trimmed = raw.trim();
  const monMatch = trimmed.match(/^(\d{1,2})[\/\-]([A-Za-zÁÉÍÓÚáéíóú]{3,})$/);
  if (monMatch) {
    const day = Number(monMatch[1]);
    const monKey = monMatch[2].slice(0, 3).toLowerCase();
    const monthIdx = MONTH_MAP[monKey] ?? 0;
    return new Date(Date.UTC(fallbackYear, monthIdx, day)).toISOString().slice(0, 10);
  }
  const fullMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (fullMatch) {
    const day = Number(fullMatch[1]);
    const month = Number(fullMatch[2]) - 1;
    let year = Number(fullMatch[3]);
    if (year < 100) year += 2000;
    return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

export function getNonEmptyLines(rawCsv: string): string[] {
  return rawCsv
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);
}

export function isSelfTransferByHolder(description: string, holderName?: string): boolean {
  if (!holderName) return false;
  const holderTokens = normalizeText(holderName)
    .split(/\s+/)
    .filter((t) => t.length >= 4);
  if (holderTokens.length < 2) return false;
  const descNorm = normalizeText(description);
  const hits = holderTokens.filter((t) => descNorm.includes(t));
  return hits.length >= 2;
}
