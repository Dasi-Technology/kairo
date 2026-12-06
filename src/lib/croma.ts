import { formatRut } from "./format";

const CROMA_BASE_URL = "https://api.croma.run";

export interface CromaSanctionItem {
  id: string;
  resolutionNumber: string | null;
  issuedAt: string | null;
  subject: string;
  party: string | null;
  documentUrl: string | null;
  sourceUrl: string | null;
}

export interface CromaJudicialSample {
  caseNumber: string | null;
  rulingDate: string | null;
  court: string | null;
  caseTitle: string | null;
}

export interface CromaRiskFactor {
  label: string;
  impact: "POSITIVE" | "NEUTRAL" | "WARNING" | "CRITICAL";
  detail: string;
}

export type CromaEntityTier =
  | "REGULATED_LARGE"
  | "ESTABLISHED"
  | "PYME"
  | "NEW_OR_MICRO";

export interface CromaAuditReport {
  rut: string;
  resolvedName: string;
  checkedAt: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  riskScore?: number;
  entityTier?: CromaEntityTier;
  riskFactors?: CromaRiskFactor[];
  riskSummary: string;
  siiProfile: {
    constitutionDate?: string;
    startActivitiesDate?: string;
    sizeClassification?: string;
    capital?: string;
    commune?: string;
    activities: string[];
    stateSalesSummary?: string;
    partnersSummary?: string;
    primaryProfileUrl?: string;
    sources: Array<{ title: string; url: string }>;
  };
  cmfSanctions: {
    total: number;
    items: CromaSanctionItem[];
  };
  pjud: {
    civilTotal: number;
    laborTotal: number;
    laborCollectionTotal: number;
    ttaTotal: number;
    samples: CromaJudicialSample[];
  };
  legalCitations: Array<{
    title: string;
    summary: string;
    documentUrl: string | null;
  }>;
}

export interface CorporateGraphNode {
  id: string;
  name: string;
  rut: string | null;
  type: "target" | "partner_company" | "partner_person" | "related_company";
  depth: number;
  siiSummary?: string;
  riskLevel?: "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";
  cmfSanctions?: number;
  pjudCases?: number;
  sourceUrl?: string | null;
}

export interface CorporateGraphEdge {
  from: string;
  to: string;
  relation: string;
}

export interface CorporateGraphResult {
  rootRut: string;
  rootName: string;
  generatedAt: string;
  nodes: CorporateGraphNode[];
  edges: CorporateGraphEdge[];
}

async function cromaPost<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
  const apiKey = process.env.CROMA_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch(`${CROMA_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "kairo-fintech/1.0",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function parseSiiHighlights(highlightsText: string) {
  const constitutionMatch = highlightsText.match(/Constituci[oó]n\s+([0-9]{2}\/[0-9]{2}\/[0-9]{4})/i);
  const startMatch = highlightsText.match(
    /(?:Inicio de actividades|Inici[oó] actividades)\s+([^\n]+)/i
  );
  const capitalMatch = highlightsText.match(/Capital(?:\s+inicial)?\s+(\$[0-9.,]+)/i);
  const communeMatch = highlightsText.match(/(?:Comuna|Ubicaci[oó]n)\s+([^\n]+)/i);
  const sizeMatch = highlightsText.match(/(Gran empresa|Mediana empresa|Pequeña empresa|Microempresa)/i);
  const salesMatch = highlightsText.match(/Ha vendido[^\n.]+/i);
  const partnersMatch = highlightsText.match(/\d+\s+socios?\s+conocidos[^\n]*/i);

  const activities: string[] = [];
  const actRegex = /\b(\d{6})\s+([A-ZÁÉÍÓÚÑa-záéíóúñ][^|\n]{8,90})/g;
  let m: RegExpExecArray | null;
  while ((m = actRegex.exec(highlightsText)) !== null && activities.length < 5) {
    const item = `${m[1]} — ${m[2].trim()}`;
    if (!activities.includes(item)) activities.push(item);
  }

  return {
    constitutionDate: constitutionMatch?.[1]?.trim(),
    startActivitiesDate: startMatch?.[1]?.trim(),
    capital: capitalMatch?.[1]?.trim(),
    commune: communeMatch?.[1]?.trim(),
    sizeClassification: sizeMatch?.[1]?.trim(),
    stateSalesSummary: salesMatch?.[0]?.trim(),
    partnersSummary: partnersMatch?.[0]?.trim(),
    activities,
  };
}

const GENERIC_SCRAPED_TITLES =
  /rutificador|buscar|como consultar|informaci[oó]n del proveedor|mercado\s*p[uú]blico|chileproveedores|inicio|p[aá]gina principal|error\s*\d{3}|acceso denegado|sin resultados|ficha del proveedor/i;

export function isGenericCompanyName(name: string | null | undefined): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  if (trimmed.length < 4) return true;
  if (/^(empresa|proveedor)\s+\d/i.test(trimmed)) return true;
  return GENERIC_SCRAPED_TITLES.test(trimmed);
}

function extractCompanyNameFromSearch(
  results: Array<{ title?: string; url?: string; highlights?: string[] }>,
  fallback: string
): string {
  for (const r of results) {
    const title = r.title ?? "";
    const cleaned = title
      .replace(/[:·—|-].*$/, "")
      .replace(/\s+con\s+RUT.*$/i, "")
      .trim();
    if (!isGenericCompanyName(cleaned)) {
      return cleaned;
    }
  }
  return fallback;
}

function parseCompanyAgeYears(
  constitutionDate?: string,
  startActivitiesDate?: string
): number | null {
  const raw = constitutionDate || startActivitiesDate;
  if (!raw) return null;
  const dmy = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) {
    const year = Number(dmy[3]);
    const month = Number(dmy[2]) - 1;
    const day = Number(dmy[1]);
    const dt = new Date(year, month, day);
    if (!Number.isNaN(dt.getTime())) {
      return Math.max(0, Math.floor((Date.now() - dt.getTime()) / (365.25 * 24 * 60 * 60 * 1000)));
    }
  }
  const yearOnly = raw.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearOnly) {
    return Math.max(0, new Date().getFullYear() - Number(yearOnly[1]));
  }
  return null;
}

function parseCapitalClp(capital?: string): number | null {
  if (!capital) return null;
  const digits = capital.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export interface RiskEvaluationInput {
  resolvedName: string;
  siiProfile: {
    constitutionDate?: string;
    startActivitiesDate?: string;
    sizeClassification?: string;
    capital?: string;
    stateSalesSummary?: string;
    activities?: string[];
  };
  cmfTotal: number;
  civilTotal: number;
  laborTotal: number;
  laborCollectionTotal: number;
  ttaTotal: number;
  extraContextText?: string;
}

/**
 * Motor de evaluación contextual de riesgo (0-100):
 * Pondera antigüedad, escala/patrimonio y tipo de entidad frente al volumen
 * de causas judiciales y sanciones, evitando falsos positivos en bancos y grandes empresas.
 */
export function evaluateCounterpartyRisk(input: RiskEvaluationInput): {
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  riskScore: number;
  entityTier: CromaEntityTier;
  riskFactors: CromaRiskFactor[];
  riskSummary: string;
} {
  const {
    resolvedName,
    siiProfile,
    cmfTotal,
    civilTotal,
    laborTotal,
    laborCollectionTotal,
    ttaTotal,
    extraContextText = "",
  } = input;

  const combinedText = `${resolvedName} ${siiProfile.sizeClassification ?? ""} ${siiProfile.capital ?? ""} ${siiProfile.stateSalesSummary ?? ""} ${(siiProfile.activities ?? []).join(" ")} ${extraContextText}`;
  const ageYears = parseCompanyAgeYears(
    siiProfile.constitutionDate,
    siiProfile.startActivitiesDate
  );
  const capitalClp = parseCapitalClp(siiProfile.capital);

  const isBankOrRegulatedFinancial =
    /\b(banco|bancoestado|bci|scotiabank|actividades bancarias|banco regulado|afp|isapre|compa[ñn][ií]a de seguros|corredora de bolsa)\b/i.test(
      combinedText
    );
  const isLargeEnterprise =
    /\b(gran empresa|gran contribuyente|sociedad an[oó]nima abierta|grupo falabella|mil millones)\b/i.test(
      combinedText
    );
  const isMediumEnterprise = /\bmediana empresa\b/i.test(combinedText);
  const isMicroOrSmall = /\b(microempresa|peque[ñn]a empresa|reciente)\b/i.test(combinedText);

  let entityTier: CromaEntityTier = "PYME";
  if (isBankOrRegulatedFinancial || isLargeEnterprise) {
    entityTier = "REGULATED_LARGE";
  } else if (
    isMediumEnterprise ||
    (ageYears !== null && ageYears >= 5 && (!capitalClp || capitalClp >= 20_000_000))
  ) {
    entityTier = "ESTABLISHED";
  } else if (
    isMicroOrSmall ||
    (ageYears !== null && ageYears < 2) ||
    (capitalClp !== null && capitalClp <= 1_000_000)
  ) {
    entityTier = "NEW_OR_MICRO";
  }

  let score = 0;
  const factors: CromaRiskFactor[] = [];

  // 1. Factores positivos / respaldo estructural
  if (isBankOrRegulatedFinancial) {
    factors.push({
      label: "Entidad financiera regulada",
      impact: "POSITIVE",
      detail:
        "Institución fiscalizada con alto respaldo patrimonial; las causas civiles y resoluciones administrativas se evalúan en proporción a su escala.",
    });
  } else if (isLargeEnterprise) {
    factors.push({
      label: "Gran Empresa / Gran Contribuyente",
      impact: "POSITIVE",
      detail: siiProfile.stateSalesSummary
        ? siiProfile.stateSalesSummary
        : "Clasificación SII de gran escala y operación consolidada.",
    });
  }

  if (ageYears !== null && ageYears >= 10) {
    factors.push({
      label: `Trayectoria consolidada (${ageYears} años)`,
      impact: "POSITIVE",
      detail: `Operando desde ${siiProfile.constitutionDate ?? siiProfile.startActivitiesDate}, lo que reduce significativamente el riesgo de empresa de papel.`,
    });
  } else if (ageYears !== null && ageYears >= 4) {
    factors.push({
      label: `Antigüedad verificada (${ageYears} años)`,
      impact: "POSITIVE",
      detail: `Constituida el ${siiProfile.constitutionDate ?? siiProfile.startActivitiesDate}.`,
    });
  } else if (ageYears !== null && ageYears < 2) {
    score += 28;
    factors.push({
      label: "Empresa recién constituida",
      impact: "WARNING",
      detail: `Menos de 2 años de antigüedad (${siiProfile.constitutionDate ?? siiProfile.startActivitiesDate}). Validar respaldo antes de pagos altos.`,
    });
  }

  if (capitalClp !== null && capitalClp <= 1_000_000 && entityTier !== "REGULATED_LARGE") {
    score += 12;
    factors.push({
      label: `Capital inicial bajo (${siiProfile.capital})`,
      impact: "WARNING",
      detail: "Patrimonio declarado acotado frente a montos de contratación altos.",
    });
  }

  // 2. Cobranza laboral / previsional (clave por responsabilidad solidaria)
  if (laborCollectionTotal > 0) {
    if (entityTier === "REGULATED_LARGE") {
      if (laborCollectionTotal >= 25) {
        score += 25;
        factors.push({
          label: `${laborCollectionTotal} causas de cobranza laboral`,
          impact: "WARNING",
          detail: "Volumen elevado incluso para una entidad de gran tamaño; revisar detalle.",
        });
      } else {
        score += 6;
        factors.push({
          label: `${laborCollectionTotal} causas de cobranza laboral (escala baja)`,
          impact: "NEUTRAL",
          detail:
            "Marginal en proporción a la dotación de una gran empresa o banco; no indica insolvencia.",
        });
      }
    } else if (laborCollectionTotal >= 2) {
      score += 60;
      factors.push({
        label: `${laborCollectionTotal} causas de cobranza laboral/previsional`,
        impact: "CRITICAL",
        detail:
          "Alerta crítica de posible deuda previsional y responsabilidad solidaria en subcontratación.",
      });
    } else {
      score += 28;
      factors.push({
        label: "1 causa de cobranza laboral/previsional",
        impact: "WARNING",
        detail: "Se recomienda solicitar certificado de cumplimiento laboral (F30/F30-1).",
      });
    }
  }

  // 3. Sanciones CMF
  if (cmfTotal > 0) {
    if (isBankOrRegulatedFinancial) {
      if (cmfTotal > 12) {
        score += 25;
        factors.push({
          label: `${cmfTotal} resoluciones sancionatorias CMF`,
          impact: "WARNING",
          detail: "Cantidad superior al promedio regulatorio habitual; revisar resoluciones recientes.",
        });
      } else {
        score += 8;
        factors.push({
          label: `${cmfTotal} multas administrativas CMF (monitoreo regulatorio)`,
          impact: "NEUTRAL",
          detail:
            "Habitual en bancos y emisores fiscalizados continuamente por la CMF; no afecta capacidad de cumplimiento como proveedor.",
        });
      }
    } else if (entityTier === "REGULATED_LARGE") {
      score += cmfTotal >= 5 ? 25 : 10;
      factors.push({
        label: `${cmfTotal} resoluciones CMF`,
        impact: cmfTotal >= 5 ? "WARNING" : "NEUTRAL",
        detail: "Entidad emisora fiscalizada; revisar si la sanción afecta el servicio contratado.",
      });
    } else {
      score += 60;
      factors.push({
        label: `${cmfTotal} sanciones CMF`,
        impact: "CRITICAL",
        detail: "Sanción regulatoria grave para una empresa no bancaria. Revisar PDF antes de operar.",
      });
    }
  }

  // 4. Causas civiles y laborales ordinarias
  if (civilTotal > 0 || laborTotal > 0) {
    if (entityTier === "REGULATED_LARGE") {
      score += civilTotal > 1000 ? 6 : 2;
      factors.push({
        label: `${civilTotal} civiles · ${laborTotal} laborales`,
        impact: "NEUTRAL",
        detail: isBankOrRegulatedFinancial
          ? "Volumen propio del giro bancario (cobranza de créditos y cartera masiva)."
          : "Volumen acorde a la escala operativa de una Gran Empresa.",
      });
    } else if (civilTotal > 5 || laborTotal > 5) {
      score += 22;
      factors.push({
        label: `${civilTotal} causas civiles · ${laborTotal} laborales`,
        impact: "WARNING",
        detail: "Litigiosidad alta para el tamaño de la empresa; revisar causas antes de contratar.",
      });
    }
  }

  // 5. Causas tributarias (TTA)
  if (ttaTotal > 0) {
    if (entityTier === "REGULATED_LARGE") {
      score += ttaTotal >= 30 ? 15 : 2;
      factors.push({
        label: `${ttaTotal} causas TTA`,
        impact: ttaTotal >= 30 ? "WARNING" : "NEUTRAL",
        detail: "Reclamos tributarios administrativos habituales en grandes contribuyentes.",
      });
    } else {
      score += 25;
      factors.push({
        label: `${ttaTotal} causas en Tribunales Tributarios (TTA)`,
        impact: "WARNING",
        detail: "Existen controversias tributarias activas o históricas con el SII.",
      });
    }
  }

  // Atenuación adicional por trayectoria + respaldo sólido cuando no hay alertas críticas
  const hasCritical = factors.some((f) => f.impact === "CRITICAL");
  if (!hasCritical && entityTier === "REGULATED_LARGE" && ageYears !== null && ageYears >= 10) {
    score = Math.min(score, 22);
  }

  const riskScore = Math.max(0, Math.min(100, Math.round(score)));
  const riskLevel: "LOW" | "MEDIUM" | "HIGH" =
    riskScore >= 60 ? "HIGH" : riskScore >= 25 ? "MEDIUM" : "LOW";

  if (factors.length === 0) {
    factors.push({
      label: "Sin alertas en registros públicos",
      impact: "POSITIVE",
      detail: "Sin sanciones CMF, causas de cobranza laboral ni reclamos TTA detectados.",
    });
  }

  let riskSummary: string;
  if (riskLevel === "HIGH") {
    const critLabels = factors
      .filter((f) => f.impact === "CRITICAL")
      .map((f) => f.label)
      .join(" y ");
    riskSummary = `Riesgo alto (${riskScore}/100): ${critLabels || "antecedentes críticos detectados"}. Validar antes de liberar pagos.`;
  } else if (riskLevel === "MEDIUM") {
    const warnLabels = factors
      .filter((f) => f.impact === "WARNING")
      .map((f) => f.label)
      .join(" · ");
    riskSummary = `Riesgo medio (${riskScore}/100): ${warnLabels || "revisar antecedentes antes de montos altos"}.`;
  } else if (entityTier === "REGULATED_LARGE" && (cmfTotal > 0 || civilTotal > 0 || laborCollectionTotal > 0)) {
    const ageTxt = ageYears ? `${ageYears} años de trayectoria` : "trayectoria consolidada";
    const detailTxt =
      cmfTotal > 0
        ? `Las ${cmfTotal} resoluciones CMF y causas judiciales son proporcionales a su escala y giro.`
        : "Las causas judiciales registradas son proporcionales a su escala y volumen operativo.";
    riskSummary = `Riesgo bajo (${riskScore}/100): ${isBankOrRegulatedFinancial ? "entidad financiera regulada" : "Gran Empresa"} con ${ageTxt}. ${detailTxt}`;
  } else {
    riskSummary = `Riesgo bajo (${riskScore}/100): sin alertas relevantes en SII, CMF ni cobranza laboral/previsional.`;
  }

  return {
    riskLevel,
    riskScore,
    entityTier,
    riskFactors: factors,
    riskSummary,
  };
}

/**
 * Flujo verificado de 3 pasos con Croma API:
 * 1) /global/web-search/v1 por RUT -> Razón Social + Perfil SII
 * 2) Paralelo: PJUD (Civil, Laboral, Cobranza) + TTA por RUT, y CMF Sanciones por Razón Social
 * 3) Evaluación contextual de riesgo con score explicable (LOW / MEDIUM / HIGH)
 */
export async function auditCounterpartyWithCroma(
  rawRut: string,
  fallbackName?: string
): Promise<CromaAuditReport> {
  const rut = formatRut(rawRut);
  const checkedAt = new Date().toISOString();

  // Paso 1: Perfil Societario y SII por RUT
  const webRes = await cromaPost<{
    data?: {
      results?: Array<{ url: string; title: string; highlights?: string[] }>;
    };
  }>("/global/web-search/v1", {
    query: `"${rut}" OR "${rut.replace(/\./g, "")}" Chile empresa RUT`,
  });

  const webResults = webRes?.data?.results ?? [];
  const resolvedName = extractCompanyNameFromSearch(webResults, fallbackName ?? `Empresa ${rut}`);
  const combinedHighlights = webResults
    .slice(0, 3)
    .flatMap((r) => r.highlights ?? [])
    .join("\n");
  const parsedSii = parseSiiHighlights(combinedHighlights);
  const primaryProfileUrl =
    webResults.find((r) => /verificadatos\.cl|ibero\.center|datario\.cl|portalchile\.org/i.test(r.url))
      ?.url ?? webResults[0]?.url;

  // Normalizar término de búsqueda para CMF (sin SpA/Ltda/S.A. para evitar misses)
  const cmfQuery = resolvedName
    .replace(/\b(S\.?P\.?A\.?|LTDA\.?|LIMITADA|S\.?A\.?|E\.?I\.?R\.?L\.?)\b/gi, "")
    .trim();

  // Paso 2: Consultas paralelas a fuentes oficiales chilenas en Croma
  const [cmfRes, civilRes, laborRes, laborColRes, ttaRes] = await Promise.all([
    cmfQuery.length >= 3
      ? cromaPost<{
          data?: {
            total?: number;
            results?: Array<{
              id: string;
              resolution_number?: string;
              issued_at?: string;
              subject?: string;
              party?: string;
              document_url?: string;
              source_document_url?: string;
            }>;
          };
        }>("/cl/cmf/sanctions-search/v1", { query: cmfQuery })
      : Promise.resolve(null),
    cromaPost<{
      data?: {
        total?: number;
        results?: Array<{
          case_number?: string;
          ruling_date?: string;
          court?: string;
          case_title?: string;
        }>;
      };
    }>("/cl/pjud/civil-court-rulings-search/v1", { query: rut }),
    cromaPost<{ data?: { total?: number } }>("/cl/pjud/labor-court-rulings-search/v1", {
      query: rut,
    }),
    cromaPost<{
      data?: {
        total?: number;
        results?: Array<{
          case_number?: string;
          ruling_date?: string;
          court?: string;
          case_title?: string;
        }>;
      };
    }>("/cl/pjud/labor-collection-court-rulings-search/v1", { query: rut }),
    cromaPost<{ data?: { total?: number } }>("/cl/tta/rulings-search/v1", { query: rut }),
  ]);

  const cmfItems: CromaSanctionItem[] = (cmfRes?.data?.results ?? []).slice(0, 5).map((r) => ({
    id: r.id,
    resolutionNumber: r.resolution_number ?? null,
    issuedAt: r.issued_at ?? null,
    subject: r.subject ?? "Resolución sancionatoria CMF",
    party: r.party ?? null,
    documentUrl: r.document_url ?? null,
    sourceUrl: r.source_document_url ?? null,
  }));

  const civilTotal = civilRes?.data?.total ?? 0;
  const laborTotal = laborRes?.data?.total ?? 0;
  const laborCollectionTotal = laborColRes?.data?.total ?? 0;
  const ttaTotal = ttaRes?.data?.total ?? 0;
  const cmfTotal = cmfRes?.data?.total ?? 0;

  const samples: CromaJudicialSample[] = [
    ...(laborColRes?.data?.results ?? []).slice(0, 2),
    ...(civilRes?.data?.results ?? []).slice(0, 2),
  ].map((r) => ({
    caseNumber: r.case_number ?? null,
    rulingDate: r.ruling_date ?? null,
    court: r.court ?? null,
    caseTitle: r.case_title ?? null,
  }));

  // Paso 3: Evaluación contextual con score 0-100 y factores explicables
  const evaluation = evaluateCounterpartyRisk({
    resolvedName,
    siiProfile: parsedSii,
    cmfTotal,
    civilTotal,
    laborTotal,
    laborCollectionTotal,
    ttaTotal,
    extraContextText: combinedHighlights,
  });

  return {
    rut,
    resolvedName,
    checkedAt,
    riskLevel: evaluation.riskLevel,
    riskScore: evaluation.riskScore,
    entityTier: evaluation.entityTier,
    riskFactors: evaluation.riskFactors,
    riskSummary: evaluation.riskSummary,
    siiProfile: {
      ...parsedSii,
      primaryProfileUrl,
      sources: webResults.slice(0, 4).map((r) => ({ title: r.title, url: r.url })),
    },
    cmfSanctions: {
      total: cmfTotal,
      items: cmfItems,
    },
    pjud: {
      civilTotal,
      laborTotal,
      laborCollectionTotal,
      ttaTotal,
      samples,
    },
    legalCitations: [],
  };
}

/**
 * Malla Societaria Recursiva On-Demand (maxDepth = 2, maxNodes = 6) usando Croma.
 */
export async function exploreCorporateGraphWithCroma(
  rawRut: string,
  companyName: string,
  profileUrl?: string | null
): Promise<CorporateGraphResult> {
  const rut = formatRut(rawRut);
  const rootId = `company:${rut}`;
  const nodes: CorporateGraphNode[] = [
    {
      id: rootId,
      name: companyName,
      rut,
      type: "target",
      depth: 0,
      sourceUrl: profileUrl ?? null,
    },
  ];
  const edges: CorporateGraphEdge[] = [];

  // Si no tenemos profileUrl, buscar primero en web-search
  let targetUrl = profileUrl ?? null;
  if (!targetUrl) {
    const ws = await cromaPost<{ data?: { results?: Array<{ url: string }> } }>(
      "/global/web-search/v1",
      { query: `"${rut}" verificadatos.cl OR ibero.center` }
    );
    targetUrl =
      ws?.data?.results?.find((r) => /verificadatos\.cl|ibero\.center/i.test(r.url))?.url ?? null;
  }

  if (!targetUrl) {
    return {
      rootRut: rut,
      rootName: companyName,
      generatedAt: new Date().toISOString(),
      nodes,
      edges,
    };
  }

  // Nivel 0 -> extraer socios estructurados con /global/extract/json/v1
  const extracted = await cromaPost<{
    data?: {
      result?: {
        partners?: Array<{ name: string; type: string; rut?: string | null }>;
      };
    };
  }>("/global/extract/json/v1", {
    url: targetUrl,
    json_schema: {
      type: "object",
      properties: {
        partners: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              type: { type: "string", description: "company or person" },
              rut: { type: "string" },
            },
            required: ["name", "type"],
          },
        },
      },
      required: ["partners"],
    },
  });

  const rawPartners = extracted?.data?.result?.partners ?? [];
  const rootNameNorm = companyName.trim().toLowerCase();
  const rootRutClean = rut.replace(/[^0-9kK]/g, "").toUpperCase();

  const isSelfPartner = (p: { name?: string; rut?: string | null }) => {
    if (p.name && p.name.trim().toLowerCase() === rootNameNorm) return true;
    if (p.rut && p.rut.replace(/[^0-9kK]/g, "").toUpperCase() === rootRutClean) return true;
    return false;
  };

  const corporatePartners = rawPartners
    .filter(
      (p) =>
        p.name &&
        !isSelfPartner(p) &&
        !/persona natural/i.test(p.name) &&
        (/spa|ltda|limitada|s\.a\.|inversiones|investments|holding|empresa/i.test(
          `${p.name} ${p.type}`
        ) ||
          p.type === "company")
    )
    .slice(0, 3);

  const namedPersons = rawPartners
    .filter(
      (p) =>
        p.name &&
        !isSelfPartner(p) &&
        !/persona natural/i.test(p.name) &&
        !corporatePartners.includes(p)
    )
    .slice(0, 3);

  for (const person of namedPersons) {
    const pid = `person:${person.name.toLowerCase()}`;
    nodes.push({
      id: pid,
      name: person.name,
      rut: person.rut ?? null,
      type: "partner_person",
      depth: 1,
      riskLevel: "UNKNOWN",
    });
    edges.push({ from: pid, to: rootId, relation: "Socio persona natural" });
  }

  // Nivel 1 -> recursión controlada sobre las sociedades socias (máx 3)
  await Promise.all(
    corporatePartners.map(async (corp) => {
      const ws = await cromaPost<{
        data?: { results?: Array<{ url: string; title: string; highlights?: string[] }> };
      }>("/global/web-search/v1", {
        query: `"${corp.name}" Chile RUT socios portalchile OR verificadatos`,
      });
      const resList = ws?.data?.results ?? [];
      const text = resList
        .slice(0, 2)
        .flatMap((r) => [r.title, ...(r.highlights ?? [])])
        .join("\n");
      const rutMatch = text.match(/(\d{2}\.?\d{3}\.?\d{3}-[0-9kK])/);
      const partnerRut = rutMatch ? formatRut(rutMatch[1]) : null;
      const partnerRutClean = partnerRut ? partnerRut.replace(/[^0-9kK]/g, "").toUpperCase() : null;
      if (partnerRutClean && partnerRutClean === rootRutClean) return;
      const cid = `company:${partnerRut ?? corp.name.toLowerCase()}`;
      if (cid === rootId || nodes.some((n) => n.id === cid)) return;

      const parsed = parseSiiHighlights(text);
      let pjudCases = 0;
      if (partnerRut) {
        const pjud = await cromaPost<{ data?: { total?: number } }>(
          "/cl/pjud/civil-court-rulings-search/v1",
          { query: partnerRut }
        );
        pjudCases = pjud?.data?.total ?? 0;
      }

      nodes.push({
        id: cid,
        name: corp.name,
        rut: partnerRut,
        type: "partner_company",
        depth: 1,
        siiSummary: parsed.activities[0] ?? parsed.commune ?? "Sociedad de inversión / socia",
        riskLevel: pjudCases > 3 ? "MEDIUM" : "LOW",
        pjudCases,
        sourceUrl: resList[0]?.url ?? null,
      });
      edges.push({ from: cid, to: rootId, relation: "Empresa socia" });

      // Nivel 2 -> empresas relacionadas/hermanas donde también es accionista
      const relatedMatches = [...text.matchAll(/([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,40}\bSpA)\s+RUT\s+(\d{7,8})/g)];
      for (const rm of relatedMatches.slice(0, 2)) {
        const relName = rm[1].trim();
        if (relName.toLowerCase() === companyName.toLowerCase()) continue;
        const relId = `related:${relName.toLowerCase()}`;
        if (!nodes.some((n) => n.id === relId)) {
          nodes.push({
            id: relId,
            name: relName,
            rut: rm[2],
            type: "related_company",
            depth: 2,
            siiSummary: "Empresa relacionada (accionista común)",
            riskLevel: "UNKNOWN",
          });
          edges.push({ from: cid, to: relId, relation: "También accionista de" });
        }
      }
    })
  );

  return {
    rootRut: rut,
    rootName: companyName,
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
  };
}
