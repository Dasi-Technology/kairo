import { cleanRut, formatRut } from "./format";

export interface RutValidationResult {
  valid: boolean;
  formatted: string;
  reason?: string;
}

/**
 * Validación determinística de RUT chileno (Módulo 11).
 */
export function validateRutMod11(rawRut: string): RutValidationResult {
  const cleaned = cleanRut(rawRut);
  if (cleaned.length < 7 || cleaned.length > 9) {
    return {
      valid: false,
      formatted: rawRut,
      reason: "Largo de RUT inválido (debe tener entre 7 y 9 caracteres).",
    };
  }
  const body = cleaned.slice(0, -1);
  const dv = cleaned.slice(-1);
  if (!/^\d+$/.test(body)) {
    return { valid: false, formatted: rawRut, reason: "Cuerpo de RUT no numérico." };
  }

  let sum = 0;
  let multiplier = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const remainder = 11 - (sum % 11);
  const expectedDv =
    remainder === 11 ? "0" : remainder === 10 ? "K" : String(remainder);

  const formatted = formatRut(cleaned);
  if (dv !== expectedDv) {
    return {
      valid: false,
      formatted,
      reason: `Dígito verificador inválido (esperado ${expectedDv}, recibido ${dv}).`,
    };
  }
  return { valid: true, formatted };
}

export interface MathValidationResult {
  valid: boolean;
  expectedTotal: number;
  diff: number;
  ivaWarning?: string;
}

/**
 * Validación matemática exacta en enteros CLP (cero floats, cero LLM).
 */
export function validateDocumentMath(
  netAmount: number,
  taxAmount: number,
  totalAmount: number
): MathValidationResult {
  const expectedTotal = Math.round(netAmount) + Math.round(taxAmount);
  const diff = Math.round(totalAmount) - expectedTotal;
  const expectedIva = Math.round(netAmount * 0.19);
  const ivaWarning =
    taxAmount > 0 && Math.abs(taxAmount - expectedIva) > 5
      ? `IVA (${taxAmount}) difiere del 19% esperado (${expectedIva}).`
      : undefined;

  return {
    valid: diff === 0,
    expectedTotal,
    diff,
    ivaWarning,
  };
}

export type DuplicateLevel = "NONE" | "EXACT_IMAGE" | "EXACT_DATA" | "PARTIAL";

export interface DuplicateCandidate {
  id: string;
  folio: string | null;
  totalAmount: number;
  issueDate: Date;
  imageHash: string | null;
  counterpartyRut: string;
}

export interface DuplicateCheckResult {
  status: DuplicateLevel;
  matchedDocId?: string;
  reason?: string;
}

/**
 * Detección de duplicados en 3 niveles.
 */
export function detectDuplicates(
  input: {
    counterpartyRut: string;
    folio?: string | null;
    totalAmount: number;
    issueDate: Date;
    imageHash?: string | null;
  },
  existing: DuplicateCandidate[]
): DuplicateCheckResult {
  const targetRut = cleanRut(input.counterpartyRut);

  if (input.imageHash) {
    const sameImage = existing.find((d) => d.imageHash && d.imageHash === input.imageHash);
    if (sameImage) {
      return {
        status: "EXACT_IMAGE",
        matchedDocId: sameImage.id,
        reason: `Archivo idéntico ya registrado anteriormente en el documento #${sameImage.folio ?? sameImage.id}.`,
      };
    }
  }

  if (input.folio) {
    const sameData = existing.find(
      (d) =>
        cleanRut(d.counterpartyRut) === targetRut &&
        d.folio &&
        d.folio.trim().toLowerCase() === input.folio!.trim().toLowerCase() &&
        d.totalAmount === input.totalAmount
    );
    if (sameData) {
      return {
        status: "EXACT_DATA",
        matchedDocId: sameData.id,
        reason: `Duplicado exacto: mismo RUT, folio #${input.folio} y monto ($${input.totalAmount.toLocaleString("es-CL")}).`,
      };
    }
  }

  const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
  const partial = existing.find(
    (d) =>
      cleanRut(d.counterpartyRut) === targetRut &&
      d.totalAmount === input.totalAmount &&
      Math.abs(d.issueDate.getTime() - input.issueDate.getTime()) <= TWO_DAYS_MS
  );
  if (partial) {
    return {
      status: "PARTIAL",
      matchedDocId: partial.id,
      reason: `Sospecha de duplicado parcial: mismo RUT y monto dentro de ±2 días (doc ${partial.folio ?? partial.id}).`,
    };
  }

  return { status: "NONE" };
}

export interface NettingOpportunity {
  counterpartyId: string;
  counterpartyRut: string;
  counterpartyName: string;
  apDocIds: string[];
  arDocIds: string[];
  apTotal: number;
  arTotal: number;
  netBalance: number; // AP - AR (>0 pagar diferencia, <0 cobrar diferencia, 0 extinción total)
  cashSaved: number;  // min(AP, AR) que se evita transferir
}

export function calculateNettingOpportunities(
  docs: Array<{
    id: string;
    direction: string;
    status: string;
    totalAmount: number;
    counterpartyId: string;
    counterparty: { rut: string; name: string };
  }>
): NettingOpportunity[] {
  const openStatuses = new Set(["PENDING", "REVIEW", "APPROVED", "SCHEDULED"]);
  const grouped = new Map<
    string,
    {
      rut: string;
      name: string;
      ap: Array<{ id: string; amount: number }>;
      ar: Array<{ id: string; amount: number }>;
    }
  >();

  for (const d of docs) {
    if (!openStatuses.has(d.status)) continue;
    if (d.direction !== "AP" && d.direction !== "AR") continue;
    const entry = grouped.get(d.counterpartyId) ?? {
      rut: d.counterparty.rut,
      name: d.counterparty.name,
      ap: [],
      ar: [],
    };
    if (d.direction === "AP") entry.ap.push({ id: d.id, amount: d.totalAmount });
    if (d.direction === "AR") entry.ar.push({ id: d.id, amount: d.totalAmount });
    grouped.set(d.counterpartyId, entry);
  }

  const results: NettingOpportunity[] = [];
  for (const [counterpartyId, entry] of grouped.entries()) {
    if (entry.ap.length > 0 && entry.ar.length > 0) {
      const apTotal = entry.ap.reduce((acc, x) => acc + x.amount, 0);
      const arTotal = entry.ar.reduce((acc, x) => acc + x.amount, 0);
      results.push({
        counterpartyId,
        counterpartyRut: entry.rut,
        counterpartyName: entry.name,
        apDocIds: entry.ap.map((x) => x.id),
        arDocIds: entry.ar.map((x) => x.id),
        apTotal,
        arTotal,
        netBalance: apTotal - arTotal,
        cashSaved: Math.min(apTotal, arTotal),
      });
    }
  }
  return results;
}

export interface PayrollDocInput {
  folio: string | null;
  totalAmount: number;
  isFactoringCeded: boolean;
  factoringEntity: string | null;
  factoringRut?: string | null;
  factoringBankInfo?: string | null;
  counterparty: {
    rut: string;
    name: string;
    bankAccountInfo: string | null;
  };
}

export function resolvePayrollTarget(d: PayrollDocInput) {
  const isFactoring = Boolean(d.isFactoringCeded && d.factoringEntity);
  const rawBankInfo = isFactoring && d.factoringBankInfo
    ? d.factoringBankInfo
    : d.counterparty.bankAccountInfo;

  let bank = "Sin banco registrado";
  let accountType = "Cuenta Corriente";
  let accountNumber = "SIN-CUENTA";

  if (rawBankInfo) {
    try {
      const parsed = JSON.parse(rawBankInfo);
      if (parsed.bank) bank = String(parsed.bank);
      if (parsed.accountType) accountType = String(parsed.accountType);
      if (parsed.accountNumber) accountNumber = String(parsed.accountNumber);
    } catch {
      // fallback defaults
    }
  }

  const beneficiaryRut = isFactoring && d.factoringRut ? d.factoringRut : d.counterparty.rut;
  const beneficiaryName = isFactoring
    ? `${d.factoringEntity} (Cesión Fact. #${d.folio ?? "S/N"})`
    : d.counterparty.name;
  const obs = isFactoring
    ? `FACTURA CEDIDA LEY 19.983 - Pagar a ${d.factoringEntity}`
    : "Pago directo proveedor";

  return { beneficiaryRut, beneficiaryName, bank, accountType, accountNumber, obs };
}

export function generateBankPayrollCsv(docs: PayrollDocInput[]): string {
  const header = [
    "RUT_BENEFICIARIO",
    "NOMBRE_BENEFICIARIO",
    "BANCO",
    "TIPO_CUENTA",
    "NUMERO_CUENTA",
    "MONTO_CLP",
    "GLOSA",
    "OBSERVACION_LEY_19983",
  ].join(",");

  const rows = docs.map((d) => {
    const t = resolvePayrollTarget(d);
    return [
      `"${t.beneficiaryRut}"`,
      `"${t.beneficiaryName.replace(/"/g, '""')}"`,
      `"${t.bank.replace(/"/g, '""')}"`,
      `"${t.accountType.replace(/"/g, '""')}"`,
      `"${t.accountNumber.replace(/"/g, '""')}"`,
      d.totalAmount,
      `"Pago Factura ${d.folio ?? "S/N"}"`,
      `"${t.obs.replace(/"/g, '""')}"`,
    ].join(",");
  });

  return [header, ...rows].join("\n");
}
