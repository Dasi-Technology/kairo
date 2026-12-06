import { BancoEstadoStrategy } from "./banco-estado.strategy";
import { BancoChileStrategy } from "./banco-chile.strategy";
import { SantanderStrategy } from "./santander.strategy";
import { GenericChileBankStrategy } from "./generic.strategy";
import { BankStatementParserStrategy, ParsedBankStatement } from "./types";

export * from "./types";

const strategies: BankStatementParserStrategy[] = [
  new BancoEstadoStrategy(),
  new BancoChileStrategy(),
  new SantanderStrategy(),
  new GenericChileBankStrategy(), // siempre último como fallback
];

export function listSupportedBankStrategies() {
  return strategies.map((s) => ({ id: s.id, bankName: s.bankName }));
}

export function resolveBankStrategy(
  rawCsv: string,
  preferredStrategyId?: string
): BankStatementParserStrategy {
  if (preferredStrategyId && preferredStrategyId !== "auto") {
    const explicit = strategies.find((s) => s.id === preferredStrategyId);
    if (explicit) return explicit;
  }
  return strategies.find((s) => s.canParse(rawCsv)) ?? strategies[strategies.length - 1];
}

export function parseChileanBankCsv(
  rawCsv: string,
  preferredStrategyId?: string
): ParsedBankStatement {
  const strategy = resolveBankStrategy(rawCsv, preferredStrategyId);
  return strategy.parse(rawCsv);
}
