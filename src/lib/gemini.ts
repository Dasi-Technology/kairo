import { generateObject } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";
import type { ParsedBankStatement } from "./bank-parsers/types";

export interface ReconciliationSuggestion {
  recommendedAction: "MATCH_DOCS" | "DIRECT_EXPENSE" | "DIRECT_INCOME" | "SELF_TRANSFER";
  documentIds: string[];
  suggestedCategory: string;
  explanation: string;
  suggestedRulePattern: string;
  poweredBy: "gemini" | "rules";
}

export const EXPENSE_CATEGORIES = [
  "Combustible y Peajes",
  "Comisiones Bancarias",
  "Servicios Básicos (Luz / Agua / Internet)",
  "Arriendos / Dividendos",
  "Viáticos y Alimentación",
  "Gastos Generales",
];

export const INCOME_CATEGORIES = [
  "Anticipo de Cliente",
  "Devolución / Reembolso",
  "Intereses Ganados",
  "Aporte / Préstamo",
  "Otros Ingresos",
];

export function getGeminiModel() {
  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!apiKey) return null;

  const google = createGoogleGenerativeAI({ apiKey });
  const modelName = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  return google(modelName);
}

const reconciliationSuggestionSchema = z.object({
  recommendedAction: z.enum([
    "MATCH_DOCS",
    "DIRECT_EXPENSE",
    "DIRECT_INCOME",
    "SELF_TRANSFER",
  ]),
  documentIds: z.array(z.string()),
  suggestedCategory: z.string(),
  explanation: z.string(),
  suggestedRulePattern: z.string(),
});

function heuristicFallback(
  tx: { description: string; amount: number },
  openDocs: Array<{
    id: string;
    direction: string;
    folio: string | null;
    totalAmount: number;
    counterparty: { name: string; rut: string };
  }>
): ReconciliationSuggestion {
  const abs = Math.abs(tx.amount);
  const desc = tx.description.toLowerCase();
  const pattern = tx.description.split(" ").slice(0, 4).join(" ");
  const isInflow = tx.amount > 0;

  if (/traspaso.*propio|entre\s+cuentas|cuenta\s+propia|mismo\s+titular/i.test(desc)) {
    return {
      recommendedAction: "SELF_TRANSFER",
      documentIds: [],
      suggestedCategory: "Traspaso entre cuentas",
      explanation:
        "Parece un traspaso interno entre cuentas propias. Márcalo como traspaso para no duplicar ingresos ni gastos.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }

  const eligible = openDocs.filter((d) =>
    isInflow ? d.direction === "AR" : d.direction !== "AR"
  );

  const exact = eligible.find((d) => d.totalAmount === abs);
  if (exact) {
    return {
      recommendedAction: "MATCH_DOCS",
      documentIds: [exact.id],
      suggestedCategory: isInflow ? INCOME_CATEGORIES[0] : "Gastos Generales",
      explanation: `El monto ($${abs.toLocaleString("es-CL")}) coincide exactamente con ${exact.counterparty.name} (Fact. #${exact.folio ?? "S/N"}).`,
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }

  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      if (
        eligible[i].counterparty.rut === eligible[j].counterparty.rut &&
        eligible[i].totalAmount + eligible[j].totalAmount === abs
      ) {
        return {
          recommendedAction: "MATCH_DOCS",
          documentIds: [eligible[i].id, eligible[j].id],
          suggestedCategory: isInflow ? INCOME_CATEGORIES[0] : "Gastos Generales",
          explanation: `Esta transferencia cubre exactamente la suma de 2 facturas de ${eligible[i].counterparty.name} (#${eligible[i].folio ?? "S/N"} y #${eligible[j].folio ?? "S/N"}).`,
          suggestedRulePattern: pattern,
          poweredBy: "rules",
        };
      }
    }
  }

  if (isInflow) {
    if (/interes|rescate|fondo\s+mutuo|deposito\s+a\s+plazo/i.test(desc)) {
      return {
        recommendedAction: "DIRECT_INCOME",
        documentIds: [],
        suggestedCategory: "Intereses Ganados",
        explanation:
          "Corresponde a un abono financiero sin factura. Regístralo como Intereses Ganados.",
        suggestedRulePattern: pattern,
        poweredBy: "rules",
      };
    }
    if (/devolucion|reembolso|reverso|nota\s+credito/i.test(desc)) {
      return {
        recommendedAction: "DIRECT_INCOME",
        documentIds: [],
        suggestedCategory: "Devolución / Reembolso",
        explanation:
          "Abono por devolución o reembolso sin factura de venta asociada.",
        suggestedRulePattern: pattern,
        poweredBy: "rules",
      };
    }
    if (/cliente|anticipo|abono/i.test(desc)) {
      return {
        recommendedAction: "DIRECT_INCOME",
        documentIds: [],
        suggestedCategory: "Anticipo de Cliente",
        explanation:
          "No hay una factura de venta abierta por este monto. Puedes registrarlo como Anticipo de Cliente.",
        suggestedRulePattern: pattern,
        poweredBy: "rules",
      };
    }
    return {
      recommendedAction: "DIRECT_INCOME",
      documentIds: [],
      suggestedCategory: "Otros Ingresos",
      explanation:
        "No hay factura de venta abierta con este monto. Regístralo como ingreso sin factura o traspaso propio.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }

  if (/copec|shell|petrobras|autopista|tag|peaje/i.test(desc)) {
    return {
      recommendedAction: "DIRECT_EXPENSE",
      documentIds: [],
      suggestedCategory: "Combustible y Peajes",
      explanation:
        "Corresponde a carga de combustible o peaje sin factura en bandeja. Conviene registrarlo directo en Combustible y Peajes.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }
  if (/entel|movistar|wom|claro|enel|aguas|vtr|gtd/i.test(desc)) {
    return {
      recommendedAction: "DIRECT_EXPENSE",
      documentIds: [],
      suggestedCategory: "Servicios Básicos (Luz / Agua / Internet)",
      explanation:
        "Pago recurrente de telecomunicaciones o servicio básico. Regístralo directo sin esperar factura.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }
  if (/comision|mantencion|impuesto|tarjeta|mastercard|visa/i.test(desc)) {
    return {
      recommendedAction: "DIRECT_EXPENSE",
      documentIds: [],
      suggestedCategory: "Comisiones Bancarias",
      explanation:
        "Cargo financiero o pago de tarjeta bancaria. Regístralo como Comisiones Bancarias.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }
  if (/hipotecario|arriendo|dividendo/i.test(desc)) {
    return {
      recommendedAction: "DIRECT_EXPENSE",
      documentIds: [],
      suggestedCategory: "Arriendos / Dividendos",
      explanation:
        "Pago de cuota de arriendo o crédito hipotecario. Regístralo en Arriendos / Dividendos.",
      suggestedRulePattern: pattern,
      poweredBy: "rules",
    };
  }

  return {
    recommendedAction: "DIRECT_EXPENSE",
    documentIds: [],
    suggestedCategory: "Gastos Generales",
    explanation:
      "No hay una factura abierta con este monto. Puedes clasificarlo directo como gasto bancario o buscar manualmente.",
    suggestedRulePattern: pattern,
    poweredBy: "rules",
  };
}

/**
 * Asistente de Conciliación impulsado por Vercel AI SDK (`generateObject`) + Gemini (`@ai-sdk/google`).
 */
export async function analyzeBankTransactionWithGemini(
  tx: { date: string; description: string; amount: number },
  openDocs: Array<{
    id: string;
    direction: string;
    folio: string | null;
    issueDate: string;
    totalAmount: number;
    counterparty: { name: string; rut: string };
  }>,
  memoryRules: Array<{ pattern: string; description: string }>
): Promise<ReconciliationSuggestion> {
  const model = getGeminiModel();
  const isInflow = tx.amount > 0;
  const eligibleDocs = openDocs.filter((d) =>
    isInflow ? d.direction === "AR" : d.direction !== "AR"
  );

  if (!model) {
    return heuristicFallback(tx, eligibleDocs);
  }

  try {
    const allowedDirectAction = isInflow ? "DIRECT_INCOME" : "DIRECT_EXPENSE";
    const validCategories = isInflow ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

    const { object } = await generateObject({
      model,
      schema: reconciliationSuggestionSchema,
      temperature: 0.1,
      prompt: `Eres un asistente senior de conciliación bancaria en Chile.
Analiza este movimiento bancario y decide la acción contable correcta:
- "MATCH_DOCS": cruzar con una o más facturas abiertas compatibles.
- "${allowedDirectAction}": registrar directamente sin factura (${isInflow ? "ingreso bancario" : "gasto bancario"}).
- "SELF_TRANSFER": traspaso entre cuentas propias de la empresa.

Movimiento bancario:
- Fecha: ${tx.date}
- Glosa: ${tx.description}
- Monto CLP: ${tx.amount} (${isInflow ? "ABONO / INGRESO POSITIVO" : "CARGO / EGRESO NEGATIVO"})

Documentos abiertos compatibles (ya filtrados por dirección):
${JSON.stringify(
  eligibleDocs.map((d) => ({
    id: d.id,
    tipo: d.direction,
    contraparte: d.counterparty.name,
    rut: d.counterparty.rut,
    folio: d.folio,
    saldoAbierto: d.totalAmount,
    fecha: d.issueDate,
  }))
)}

Reglas ya recordadas:
${JSON.stringify(memoryRules)}

Categorías válidas si es ${allowedDirectAction}:
${JSON.stringify(validCategories)}

Reglas contables estrictas:
- NUNCA inventes IDs de documentos que no estén en la lista.
- ${isInflow ? "Este movimiento es un ABONO positivo: JAMÁS devuelvas DIRECT_EXPENSE." : "Este movimiento es un CARGO negativo: JAMÁS devuelvas DIRECT_INCOME."}
- Si el monto coincide exacto con 1 factura o con la suma exacta de 2 facturas de la misma contraparte, elige MATCH_DOCS.
- Escribe "explanation" en español claro, máximo 1 frase corta, sin jerga técnica ni mencionar IA.`,
    });

    const validDocIds = object.documentIds.filter((id) =>
      eligibleDocs.some((d) => d.id === id)
    );
    const category = validCategories.includes(object.suggestedCategory)
      ? object.suggestedCategory
      : validCategories[validCategories.length - 1];

    let action: ReconciliationSuggestion["recommendedAction"] = allowedDirectAction;
    if (object.recommendedAction === "MATCH_DOCS" && validDocIds.length > 0) {
      action = "MATCH_DOCS";
    } else if (object.recommendedAction === "SELF_TRANSFER") {
      action = "SELF_TRANSFER";
    }

    return {
      recommendedAction: action,
      documentIds: action === "MATCH_DOCS" ? validDocIds : [],
      suggestedCategory: category,
      explanation:
        object.explanation || "Sugerencia lista para revisar y confirmar.",
      suggestedRulePattern:
        object.suggestedRulePattern || tx.description.split(" ").slice(0, 4).join(" "),
      poweredBy: "gemini",
    };
  } catch (err) {
    console.error("AI SDK Gemini reconciliation assist error:", err);
    return heuristicFallback(tx, eligibleDocs);
  }
}

/* -------------------------------------------------------------------------- */
/* TRANSFORMADOR ESTRUCTURADO DE CARTOLAS EXCEL / CSV CON AI SDK + GEMINI     */
/* -------------------------------------------------------------------------- */
const bankStatementSchema = z.object({
  bankName: z
    .string()
    .describe("Nombre del banco detectado (ej. BancoEstado, Banco de Chile, Santander, BCI, Itaú, Scotiabank, o 'Banco Genérico')"),
  accountNumber: z
    .string()
    .nullable()
    .describe("Número de cuenta corriente si aparece en el encabezado, o null"),
  holderName: z
    .string()
    .nullable()
    .describe("Nombre del titular de la cuenta si aparece, o null"),
  finalBalance: z
    .number()
    .int()
    .nullable()
    .describe("Saldo final de la cartola en pesos chilenos enteros si aparece, o null"),
  rows: z.array(
    z.object({
      date: z
        .string()
        .describe("Fecha del movimiento en formato estricto YYYY-MM-DD"),
      description: z
        .string()
        .describe("Glosa o descripción limpia del movimiento bancario"),
      amount: z
        .number()
        .int()
        .describe(
          "Monto entero en CLP: POSITIVO (>0) para abonos/depósitos/ingresos, NEGATIVO (<0) para cargos/giros/pagos/egresos"
        ),
      isSelfTransfer: z
        .boolean()
        .describe("true solo si corresponde claramente a un traspaso entre cuentas propias del mismo titular"),
    })
  ),
});

/**
 * Transforma cualquier archivo Excel (.xlsx/.xls) o CSV no estándar en el formato
 * estructurado `ParsedBankStatement` usando Vercel AI SDK (`generateObject`) + Gemini.
 */
export async function transformBankStatementWithAI(
  rawTableText: string,
  fileName = "cartola"
): Promise<ParsedBankStatement> {
  const model = getGeminiModel();
  if (!model) {
    throw new Error(
      "No se pudo interpretar el formato automáticamente. Descarga la plantilla CSV o sube una cartola estándar."
    );
  }

  // Limitar tamaño razonable para evitar desbordes de contexto
  const trimmedInput = rawTableText.slice(0, 45000);

  const { object } = await generateObject({
    model,
    schema: bankStatementSchema,
    temperature: 0,
    prompt: `Eres un especialista en tesorería y cartolas bancarias de Chile.
Recibes el contenido tabular crudo extraído de un archivo Excel o CSV ("${fileName}") que NO sigue el formato estándar del sistema.
Tu trabajo es transformarlo al formato estructurado exacto de movimientos bancarios.

Reglas estrictas de transformación:
1. Ignora filas de título, encabezados de tabla, subtotales, totales generales, "Saldo inicial", "Saldo anterior", "Saldo final" y líneas vacías. Extrae ÚNICAMENTE movimientos reales.
2. Convierte todas las fechas a formato estricto YYYY-MM-DD (en Chile las fechas suelen venir como DD/MM/YYYY o DD-MM-YYYY; si falta el año, infiérelo del encabezado o usa ${new Date().getFullYear()}).
3. Normaliza los montos a enteros CLP (sin puntos de miles, sin signo $, sin decimales):
   - Si hay columnas separadas "Cargo / Cheques / Giros / Débito" y "Abono / Depósitos / Crédito": los cargos van NEGATIVOS (< 0) y los abonos van POSITIVOS (> 0).
   - Si hay una sola columna de monto con signo o paréntesis "(50.000)": respeta el signo contable (egreso negativo, ingreso positivo).
   - Descarta filas cuyo monto sea 0.
4. Conserva la glosa completa útil (incluyendo RUT, folio, nombre de contraparte o referencia).
5. Si el encabezado o la última fila muestra el saldo final de la cuenta, devuélvelo como entero en "finalBalance"; si no existe, devuelve null.
6. Marca "isSelfTransfer": true solo si la glosa indica traspaso entre cuentas propias del mismo titular.

Contenido crudo del archivo:
\`\`\`
${trimmedInput}
\`\`\``,
  });

  const validRows = object.rows
    .filter((r) => r.amount !== 0 && r.description.trim().length > 0)
    .map((r) => {
      const normalizedDate = /^\d{4}-\d{2}-\d{2}$/.test(r.date)
        ? r.date
        : new Date().toISOString().slice(0, 10);
      return {
        date: normalizedDate,
        description: r.description.trim(),
        amount: Math.round(r.amount),
        isSelfTransfer: Boolean(r.isSelfTransfer),
      };
    });

  const dates = validRows.map((r) => r.date).sort();

  return {
    strategyId: "ai-sdk-gemini",
    bankName: object.bankName || "Cartola transformada (IA)",
    accountNumber: object.accountNumber ?? undefined,
    holderName: object.holderName ?? undefined,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    finalBalance:
      typeof object.finalBalance === "number" ? Math.round(object.finalBalance) : undefined,
    rows: validRows,
  };
}

/* -------------------------------------------------------------------------- */
/* EXTRACTOR DE BOLETAS Y FACTURAS DESDE IMAGEN / PDF (MISMO MOTOR WHATSAPP)  */
/* -------------------------------------------------------------------------- */
export const RENDICION_CATEGORIES = [
  "Materiales de Obra",
  "Alimentación",
  "Combustible y Peajes",
  "Transporte / Viáticos",
  "Otros Gastos",
] as const;

export const invoiceExtractionSchema = z.object({
  tipo_documento: z.enum(["FACTURA", "BOLETA", "NC"]).nullable(),
  rut_emisor: z.string().nullable(),
  razon_social: z.string().nullable(),
  folio: z.string().nullable(),
  fecha: z.string().nullable(),
  monto_neto: z.number().int().nullable(),
  iva: z.number().int().nullable(),
  monto_total: z.number().int().nullable(),
  moneda: z.string().default("CLP"),
  tiene_timbre_sii: z.boolean().default(false),
  resolucion_sii: z.string().nullable(),
  referencia_oc: z.string().nullable(),
  categoria_sugerida: z.enum(RENDICION_CATEGORIES).nullable(),
});

export type ExtractedInvoiceFields = z.infer<typeof invoiceExtractionSchema>;

export async function extractInvoiceWithGemini(
  buffer: Buffer,
  mimeType: string
): Promise<ExtractedInvoiceFields> {
  const model = getGeminiModel();
  if (!model) {
    throw new Error("La lectura automática no está disponible en este momento.");
  }

  const prompt = `Eres un extractor de facturas y boletas chilenas.
Extrae los datos visibles del documento adjunto con precisión:
- tipo_documento: "FACTURA", "BOLETA" o "NC"
- rut_emisor: formato "XX.XXX.XXX-X" o null si no es legible
- razon_social: nombre del comercio o proveedor o null
- folio: número de folio/boleta como string o null
- fecha: "YYYY-MM-DD" o null
- monto_neto, iva, monto_total: números enteros en CLP o null
- moneda: "CLP"
- tiene_timbre_sii: true si se ve el código de barras 2D Timbre Electrónico SII
- resolucion_sii: ej. "Res. 80 del 22-08-2014" o null
- referencia_oc: ej. "Orden de Compra 25099" o null si no aparece
- categoria_sugerida: elige una de ${JSON.stringify(RENDICION_CATEGORIES)} según el comercio y los ítems comprados, o null si no es claro
Omite datos personales del comprador. Si un campo no es legible o no existe, usa null.`;

  const { object } = await generateObject({
    model,
    schema: invoiceExtractionSchema,
    temperature: 0.1,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "file",
            data: buffer,
            mediaType: mimeType,
          },
        ],
      },
    ],
  });

  return object;
}
