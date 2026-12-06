/**
 * Motor Determinístico de Reglas de Políticas de Gastos y Documentos
 * ===================================================================
 * Implementado con patrón Strategy (reglas puras, contexto precomputado,
 * resolución por prioridad BLOCK > WARN > PASS y fecha de referencia inyectable).
 *
 * Sin I/O, sin efectos secundarios, 100% determinístico en enteros CLP.
 */

export type PolicyDecision = "PASS" | "WARN" | "BLOCK";

export type PolicyAlertCode =
  | "INVALID_RUT"
  | "MATH_MISMATCH"
  | "NEGATIVE_AMOUNT"
  | "ANTIQUITY"
  | "CATEGORY_LIMIT"
  | "FUND_RESTRICTION"
  | "PO_REQUIRED";

export interface PolicyAlert {
  code: PolicyAlertCode;
  decision: PolicyDecision;
  message: string;
}

export interface CategoryLimit {
  approvedUpTo: number; // CLP: <= este monto pasa automático (PASS)
  warnUpTo: number; // CLP: entre approvedUpTo y warnUpTo -> WARN; > warnUpTo -> BLOCK
}

export interface FundCategoryRestriction {
  fundCode: string; // ej. "#ObraNorte"
  prohibitedCategory: string; // ej. "Entretenimiento"
  reason?: string;
}

export interface ExpensePolicy {
  readonly antiquityLimit: {
    readonly warnDays: number;
    readonly blockDays: number;
  };
  readonly categoryLimits: Readonly<Record<string, CategoryLimit>>;
  readonly fundRestrictions: ReadonlyArray<FundCategoryRestriction>;
  readonly apPoThresholdClp: number;
}

export const DEFAULT_EXPENSE_POLICY: ExpensePolicy = Object.freeze({
  antiquityLimit: Object.freeze({
    warnDays: 30,
    blockDays: 60,
  }),
  categoryLimits: Object.freeze({
    alimentacion: { approvedUpTo: 35_000, warnUpTo: 70_000 },
    "combustible y peajes": { approvedUpTo: 80_000, warnUpTo: 150_000 },
    "transporte / viaticos": { approvedUpTo: 120_000, warnUpTo: 250_000 },
    "materiales de obra": { approvedUpTo: 300_000, warnUpTo: 600_000 },
    "rendicion terreno": { approvedUpTo: 150_000, warnUpTo: 350_000 },
    "otros gastos": { approvedUpTo: 50_000, warnUpTo: 120_000 },
  }),
  fundRestrictions: Object.freeze([
    {
      fundCode: "#MantencionSur",
      prohibitedCategory: "Materiales de Obra",
      reason: "Caja Chica Mantención Sur no puede rendir Materiales de Obra (usar #ObraNorte).",
    },
  ]),
  apPoThresholdClp: 2_500_000,
});

export interface PolicyEvaluationInput {
  direction: string; // "AP" | "AR" | "EXPENSE"
  docType?: string | null; // "FACTURA" | "BOLETA" | "NC"
  totalAmount: number;
  category?: string | null;
  folio?: string | null;
  issueDate?: Date | string | null;
  fundCode?: string | null;
  mathValid: boolean;
  rutValid: boolean;
  purchaseOrderNumber?: string | null;
  ocThresholdClp?: number;
  foodPolicyLimitClp?: number;
}

export interface PolicyRuleContext {
  readonly input: PolicyEvaluationInput;
  readonly normalizedCategory: string;
  readonly daysSinceIssue: number | null;
}

export interface PolicyRule {
  readonly name: string;
  evaluate(ctx: PolicyRuleContext, policy: ExpensePolicy): PolicyAlert | null;
}

export interface PolicyEvaluationResult {
  decision: PolicyDecision;
  summary: string;
  alerts: PolicyAlert[];
  daysSinceIssue: number | null;
}

function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function formatCLPInline(amount: number): string {
  return `$${Math.round(amount).toLocaleString("es-CL")}`;
}

function computeDaysSinceIssue(
  issueDate: Date | string | null | undefined,
  referenceDate: Date
): number | null {
  if (!issueDate) return null;
  const parsed = issueDate instanceof Date ? issueDate : new Date(issueDate);
  if (Number.isNaN(parsed.getTime())) return null;

  const refUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const issueUtc = Date.UTC(
    parsed.getUTCFullYear(),
    parsed.getUTCMonth(),
    parsed.getUTCDate()
  );
  return Math.floor((refUtc - issueUtc) / (24 * 60 * 60 * 1000));
}

// --- Reglas individuales (Patrón Strategy) ---

export const rutValidationRule: PolicyRule = {
  name: "RutValidationRule",
  evaluate(ctx) {
    if (!ctx.input.rutValid) {
      return {
        code: "INVALID_RUT",
        decision: "BLOCK",
        message: "RUT emisor inválido. Requiere corrección antes de aprobar.",
      };
    }
    return null;
  },
};

export const negativeAmountRule: PolicyRule = {
  name: "NegativeAmountRule",
  evaluate(ctx) {
    const isCreditNote = (ctx.input.docType ?? "").toUpperCase() === "NC";
    if (!isCreditNote && ctx.input.totalAmount <= 0) {
      return {
        code: "NEGATIVE_AMOUNT",
        decision: "BLOCK",
        message: `Monto inválido (${formatCLPInline(ctx.input.totalAmount)}). Solo las Notas de Crédito pueden tener monto negativo o cero.`,
      };
    }
    return null;
  },
};

export const mathValidationRule: PolicyRule = {
  name: "MathValidationRule",
  evaluate(ctx) {
    if (!ctx.input.mathValid) {
      return {
        code: "MATH_MISMATCH",
        decision: "WARN",
        message: "Diferencia matemática entre Neto + IVA y Total. Revisar y editar monto.",
      };
    }
    return null;
  },
};

export const antiquityRule: PolicyRule = {
  name: "AntiquityRule",
  evaluate(ctx, policy) {
    const days = ctx.daysSinceIssue;
    if (days === null) return null;

    // Fecha futura (tolerancia de 1 día por huso horario)
    if (days < -1) {
      return {
        code: "ANTIQUITY",
        decision: "WARN",
        message: `Fecha de emisión está en el futuro (${Math.abs(days)} días adelante). Requiere revisión.`,
      };
    }

    // Límites de antigüedad estrictos para rendiciones de gastos
    if (ctx.input.direction === "EXPENSE") {
      if (days > policy.antiquityLimit.blockDays) {
        return {
          code: "ANTIQUITY",
          decision: "BLOCK",
          message: `Rendición con ${days} días de antigüedad excede el máximo permitido (${policy.antiquityLimit.blockDays} días).`,
        };
      }
      if (days > policy.antiquityLimit.warnDays) {
        return {
          code: "ANTIQUITY",
          decision: "WARN",
          message: `Rendición con ${days} días de antigüedad supera el umbral de aprobación directa (${policy.antiquityLimit.warnDays} días). Requiere revisión.`,
        };
      }
    }

    return null;
  },
};

export const categoryLimitRule: PolicyRule = {
  name: "CategoryLimitRule",
  evaluate(ctx, policy) {
    if (ctx.input.direction !== "EXPENSE") return null;
    if (!ctx.normalizedCategory) return null;

    const baseLimit = policy.categoryLimits[ctx.normalizedCategory];
    if (!baseLimit) return null;

    // Respetar tope configurable de Alimentación desde CompanySettings si viene definido
    const limit: CategoryLimit =
      ctx.normalizedCategory === "alimentacion" &&
      ctx.input.foodPolicyLimitClp != null &&
      ctx.input.foodPolicyLimitClp > 0
        ? {
            approvedUpTo: ctx.input.foodPolicyLimitClp,
            warnUpTo: Math.max(ctx.input.foodPolicyLimitClp * 2, baseLimit.warnUpTo),
          }
        : baseLimit;

    const amount = ctx.input.totalAmount;
    const label = ctx.input.category ?? ctx.normalizedCategory;

    if (amount > limit.warnUpTo) {
      return {
        code: "CATEGORY_LIMIT",
        decision: "BLOCK",
        message: `Gasto en "${label}" (${formatCLPInline(amount)}) supera el tope máximo de política (${formatCLPInline(limit.warnUpTo)}).`,
      };
    }
    if (amount > limit.approvedUpTo) {
      return {
        code: "CATEGORY_LIMIT",
        decision: "WARN",
        message: `Gasto en "${label}" (${formatCLPInline(amount)}) excede aprobación automática (${formatCLPInline(limit.approvedUpTo)}). Requiere visto bueno de jefatura.`,
      };
    }
    return null;
  },
};

export const fundRestrictionRule: PolicyRule = {
  name: "FundRestrictionRule",
  evaluate(ctx, policy) {
    if (ctx.input.direction !== "EXPENSE") return null;
    const fundCode = ctx.input.fundCode?.trim();
    if (!fundCode || !ctx.normalizedCategory) return null;

    const match = policy.fundRestrictions.find(
      (r) =>
        normalizeKey(r.fundCode) === normalizeKey(fundCode) &&
        normalizeKey(r.prohibitedCategory) === ctx.normalizedCategory
    );

    if (match) {
      return {
        code: "FUND_RESTRICTION",
        decision: "BLOCK",
        message:
          match.reason ??
          `El fondo ${fundCode} no tiene permitido rendir la categoría "${ctx.input.category}".`,
      };
    }
    return null;
  },
};

export const apPurchaseOrderRule: PolicyRule = {
  name: "ApPurchaseOrderRule",
  evaluate(ctx, policy) {
    const ocThreshold = ctx.input.ocThresholdClp ?? policy.apPoThresholdClp;
    if (
      ctx.input.direction === "AP" &&
      ctx.input.totalAmount >= ocThreshold &&
      !ctx.input.purchaseOrderNumber?.trim()
    ) {
      return {
        code: "PO_REQUIRED",
        decision: "WARN",
        message: `Factura sobre ${formatCLPInline(ocThreshold)} requiere número de Orden de Compra antes de pasar a nómina.`,
      };
    }
    return null;
  },
};

export const DEFAULT_POLICY_RULES: ReadonlyArray<PolicyRule> = [
  rutValidationRule,
  negativeAmountRule,
  mathValidationRule,
  antiquityRule,
  categoryLimitRule,
  fundRestrictionRule,
  apPurchaseOrderRule,
];

/**
 * Resolución por prioridad explícita: BLOCK > WARN > PASS.
 */
function resolveDecision(alerts: PolicyAlert[]): PolicyDecision {
  if (alerts.some((a) => a.decision === "BLOCK")) return "BLOCK";
  if (alerts.some((a) => a.decision === "WARN")) return "WARN";
  return "PASS";
}

/**
 * Ejecuta todas las reglas contra el documento y acumula todas las alertas.
 */
export function evaluatePolicyEngine(
  input: PolicyEvaluationInput,
  options?: {
    policy?: ExpensePolicy;
    rules?: ReadonlyArray<PolicyRule>;
    referenceDate?: Date;
  }
): PolicyEvaluationResult {
  const policy = options?.policy ?? DEFAULT_EXPENSE_POLICY;
  const rules = options?.rules ?? DEFAULT_POLICY_RULES;
  const referenceDate = options?.referenceDate ?? new Date();

  const daysSinceIssue = computeDaysSinceIssue(input.issueDate, referenceDate);
  const ctx: PolicyRuleContext = {
    input,
    normalizedCategory: input.category ? normalizeKey(input.category) : "",
    daysSinceIssue,
  };

  const alerts: PolicyAlert[] = [];
  for (const rule of rules) {
    const alert = rule.evaluate(ctx, policy);
    if (alert) alerts.push(alert);
  }

  const decision = resolveDecision(alerts);
  const summary =
    alerts.length === 0
      ? input.purchaseOrderNumber?.trim()
        ? `Cumple políticas internas, RUT válido y Orden de Compra ${input.purchaseOrderNumber.trim()} registrada.`
        : "Cumple políticas internas, antigüedad, RUT válido y cuadratura matemática exacta."
      : alerts.map((a) => a.message).join(" · ");

  return {
    decision,
    summary,
    alerts,
    daysSinceIssue,
  };
}
