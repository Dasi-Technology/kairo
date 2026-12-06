import { cleanRut } from "./format";
import {
  evaluatePolicyEngine,
  type PolicyAlert,
  type PolicyDecision,
  type PolicyEvaluationInput,
} from "./policy-engine";

export interface ReconcileDoc {
  id: string;
  direction: string; // AP | AR | EXPENSE
  folio: string | null;
  totalAmount: number;
  paidAmount?: number;
  issueDate: Date;
  status: string;
  duplicateStatus?: string;
  category?: string | null;
  counterpartyId: string;
  counterparty: { rut: string; name: string };
}

export interface ReconcileTx {
  id: string;
  date: Date;
  description: string;
  amount: number; // + Abono (AR), - Cargo (AP/EXPENSE)
  status: string;
}

export interface MemoryRuleInput {
  id: string;
  pattern: string;
  action: string;
  description: string;
}

export interface ProposedMatch {
  bankTransactionId: string;
  documentIds: string[];
  level: 1 | 2 | 3;
  confidence: number;
  reason: string;
  autoConfirm: boolean;
  ruleIdUsed?: string;
}

function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Motor de Conciliación Bancaria en 4 Niveles (con Memoria Agéntica):
 * Nivel 1 (100%): RUT exacto en glosa + monto exacto.
 * Nivel 2 (85%): Regla en memoria (AgentMemoryRule) o monto exacto ±5 días + coincidencia de nombre/folio.
 * Nivel 3 (Compuesto 1:N): 1 transferencia que suma exactamente 2 o 3 facturas abiertas de la misma contraparte.
 * Nivel 4: Queda sin cuadrar para conciliación manual con aprendizaje.
 */
export function runReconciliationEngine(
  transactions: ReconcileTx[],
  documents: ReconcileDoc[],
  memoryRules: MemoryRuleInput[]
): ProposedMatch[] {
  const proposals: ProposedMatch[] = [];
  const usedDocIds = new Set<string>();

  const getOpenAmount = (d: ReconcileDoc) =>
    Math.max(0, d.totalAmount - (d.paidAmount ?? 0));

  const candidateDocs = documents.filter(
    (d) =>
      d.status !== "PAID" &&
      d.status !== "BLOCKED" &&
      d.status !== "REJECTED" &&
      d.status !== "REVIEW" &&
      d.status !== "PENDING" &&
      getOpenAmount(d) > 0 &&
      (!d.duplicateStatus || d.duplicateStatus === "NONE")
  );

  for (const tx of transactions) {
    if (tx.status === "MATCHED") continue;

    const absAmount = Math.abs(tx.amount);
    const isInflow = tx.amount > 0;
    const descNorm = normalizeText(tx.description);
    const descDigits = tx.description.replace(/[^0-9kK]/g, "").toUpperCase();

    const eligibleDocs = candidateDocs.filter((d) => {
      if (usedDocIds.has(d.id)) return false;
      if (isInflow) return d.direction === "AR";
      return d.direction === "AP" || d.direction === "EXPENSE";
    });

    // --- NIVEL 1: Automático 100% (RUT en glosa + monto exacto) ---
    const level1 = eligibleDocs.find((d) => {
      const rutClean = cleanRut(d.counterparty.rut);
      const rutBody = rutClean.slice(0, -1);
      return getOpenAmount(d) === absAmount && (descDigits.includes(rutClean) || descDigits.includes(rutBody));
    });

    if (level1) {
      usedDocIds.add(level1.id);
      proposals.push({
        bankTransactionId: tx.id,
        documentIds: [level1.id],
        level: 1,
        confidence: 1.0,
        reason: `RUT ${level1.counterparty.rut} y monto exacto ($${absAmount.toLocaleString("es-CL")}).`,
        autoConfirm: true,
      });
      continue;
    }

    // --- NIVEL 2A: Memoria Agéntica (AgentMemoryRule) ---
    let matchedByMemory = false;
    for (const rule of memoryRules) {
      const pat = normalizeText(rule.pattern);
      if (pat && descNorm.includes(pat)) {
        const targetRut = rule.action.replace(/^MAP_COUNTERPARTY:/i, "").trim();
        const memDoc = eligibleDocs.find(
          (d) =>
            cleanRut(d.counterparty.rut) === cleanRut(targetRut) &&
            getOpenAmount(d) === absAmount
        );
        if (memDoc) {
          usedDocIds.add(memDoc.id);
          proposals.push({
            bankTransactionId: tx.id,
            documentIds: [memDoc.id],
            level: 2,
            confidence: 0.96,
            reason: `Regla recordada (${rule.description}): "${rule.pattern}" → ${memDoc.counterparty.name}.`,
            autoConfirm: true,
            ruleIdUsed: rule.id,
          });
          matchedByMemory = true;
          break;
        }
      }
    }
    if (matchedByMemory) continue;

    // Helper: tokens significativos del nombre de una contraparte
    const hasNameTokenMatch = (name: string) => {
      const tokens = normalizeText(name)
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !["ltda", "chile", "servicios", "comercial", "empresa"].includes(t));
      return tokens.some((tok) => descNorm.includes(tok));
    };

    // --- NIVEL 2B (Fuerte): monto exacto + coincidencia explícita de nombre o folio en glosa ---
    const level2Strong = eligibleDocs.find((d) => {
      if (getOpenAmount(d) !== absAmount) return false;
      const folioHit = d.folio ? descNorm.includes(normalizeText(d.folio)) : false;
      return hasNameTokenMatch(d.counterparty.name) || folioHit;
    });

    if (level2Strong) {
      usedDocIds.add(level2Strong.id);
      proposals.push({
        bankTransactionId: tx.id,
        documentIds: [level2Strong.id],
        level: 2,
        confidence: 0.9,
        reason: `Monto exacto + glosa coincide con ${level2Strong.counterparty.name} (#${level2Strong.folio ?? "S/N"}).`,
        autoConfirm: false,
      });
      continue;
    }

    // --- NIVEL 3: Compuesto 1:N (1 movimiento = suma exacta de 2 facturas de la misma contraparte) ---
    const byCounterparty = new Map<string, ReconcileDoc[]>();
    for (const d of eligibleDocs) {
      const list = byCounterparty.get(d.counterpartyId) ?? [];
      list.push(d);
      byCounterparty.set(d.counterpartyId, list);
    }

    let compoundFound = false;
    for (const [, docs] of byCounterparty.entries()) {
      if (docs.length < 2) continue;
      for (let i = 0; i < docs.length && !compoundFound; i++) {
        for (let j = i + 1; j < docs.length && !compoundFound; j++) {
          if (getOpenAmount(docs[i]) + getOpenAmount(docs[j]) === absAmount) {
            usedDocIds.add(docs[i].id);
            usedDocIds.add(docs[j].id);
            proposals.push({
              bankTransactionId: tx.id,
              documentIds: [docs[i].id, docs[j].id],
              level: 3,
              confidence: 0.94,
              reason: `Fact. #${docs[i].folio ?? "S/N"} + #${docs[j].folio ?? "S/N"} de ${docs[i].counterparty.name}.`,
              autoConfirm: false,
            });
            compoundFound = true;
          }
        }
      }
    }
    if (compoundFound) continue;

    // --- NIVEL 2C (Fallback): monto exacto dentro de ±15 días (solo si no hubo otro match por nombre y no es comisión bancaria) ---
    const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;
    const isLikelyBankFee =
      /\b(comision|mantencion|impuesto|interes|seguro|cargo\s+banco|gasto\s+bancario|iva\s+comision)\b/i.test(
        descNorm
      );
    const anyOtherNameMentioned = eligibleDocs.some((d) => hasNameTokenMatch(d.counterparty.name));
    if (!anyOtherNameMentioned) {
      const level2Date = eligibleDocs.find((d) => {
        if (getOpenAmount(d) !== absAmount) return false;
        if (Math.abs(tx.date.getTime() - d.issueDate.getTime()) > FIFTEEN_DAYS_MS) return false;
        if (isLikelyBankFee) {
          const isBankDoc =
            /banco/i.test(d.counterparty.name) ||
            /comision/i.test(d.category ?? "");
          if (!isBankDoc) return false;
        }
        return true;
      });
      if (level2Date) {
        usedDocIds.add(level2Date.id);
        proposals.push({
          bankTransactionId: tx.id,
          documentIds: [level2Date.id],
          level: 2,
          confidence: 0.82,
          reason: `Monto exacto en ventana de fecha con ${level2Date.counterparty.name} (#${level2Date.folio ?? "S/N"}).`,
          autoConfirm: false,
        });
      }
    }
  }

  return proposals;
}

/**
 * Agente Revisor (motor determinístico multi-regla de políticas de gasto/facturas):
 * Evalúa RUT Módulo 11, cuadratura matemática, montos negativos, antigüedad,
 * topes por categoría (con override de CompanySettings), restricciones por fondo
 * y umbral de Orden de Compra, resolviendo por prioridad BLOCK > WARN > PASS.
 */
export function evaluateReviewerPolicy(
  doc: PolicyEvaluationInput
): { decision: PolicyDecision; summary: string; alerts: PolicyAlert[] } {
  const result = evaluatePolicyEngine(doc);
  return {
    decision: result.decision,
    summary: result.summary,
    alerts: result.alerts,
  };
}
