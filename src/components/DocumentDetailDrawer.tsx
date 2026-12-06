"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Ban,
  ShieldAlert,
  Save,
  Bot,
  FileCheck2,
  ArrowRightLeft,
  Trash2,
  ExternalLink,
  FileText,
  ClipboardCheck,
  Landmark,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatCLP, formatDateCL, formatSourceLabel, safeJsonParse } from "@/lib/format";
import { Modal, RiskBadge, StatusBadge } from "./KairoUi";

export interface DrawerDocument {
  id: string;
  direction: string;
  source: string;
  docType: string;
  folio: string | null;
  issueDate: string;
  dueDate: string | null;
  netAmount: number;
  taxAmount: number;
  totalAmount: number;
  status: string;
  isFactoringCeded: boolean;
  factoringEntity: string | null;
  factoringRut?: string | null;
  factoringBankInfo?: string | null;
  purchaseOrderNumber?: string | null;
  duplicateStatus: string;
  duplicateOf?: {
    id: string;
    folio: string | null;
    issueDate: string;
    totalAmount: number;
    status: string;
    counterpartyName: string;
    fundCode: string | null;
  } | null;
  category: string | null;
  notes: string | null;
  fund?: { id: string; name: string; code: string } | null;
  counterparty: {
    id: string;
    rut: string;
    name: string;
    cromaRiskLevel: string | null;
    bankAccountInfo?: string | null;
  };
  traces?: Array<{
    id: string;
    agentName: string;
    decision: string;
    summary: string;
    createdAt: string;
  }>;
  captures?: Array<{
    id: string;
    mimeType: string;
    attachmentRef: string | null;
  }>;
  paykuPayments?: Array<{
    id: string;
    kind: string;
    orderId: string;
    paykuId: string | null;
    paymentUrl: string | null;
    amount: number;
    status: string;
    createdAt: string;
  }>;
}

const DUPLICATE_LABELS: Record<string, string> = {
  EXACT_DATA: "Duplicado exacto (mismo RUT, folio y monto)",
  EXACT_IMAGE: "Archivo duplicado (misma imagen o PDF)",
  PARTIAL: "Posible duplicado (mismo RUT y monto en ±2 días)",
};

export function DocumentDetailDrawer({
  doc,
  onClose,
  onUpdated,
  ocThresholdClp = 2500000,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  positionLabel,
}: {
  doc: DrawerDocument | null;
  onClose: () => void;
  onUpdated: () => void;
  ocThresholdClp?: number;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
}) {
  const [tab, setTab] = useState<"detail" | "traces">("detail");
  const [folio, setFolio] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [category, setCategory] = useState("");
  const [netAmount, setNetAmount] = useState(0);
  const [taxAmount, setTaxAmount] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [notes, setNotes] = useState("");
  const [purchaseOrderNumber, setPurchaseOrderNumber] = useState("");
  const [isFactoringCeded, setIsFactoringCeded] = useState(false);
  const [factoringEntity, setFactoringEntity] = useState("");
  const [factoringRut, setFactoringRut] = useState("");
  const [factoringBank, setFactoringBank] = useState("");
  const [factoringAccount, setFactoringAccount] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (doc) {
      setTab("detail");
      setFolio(doc.folio ?? "");
      setIssueDate(doc.issueDate ? doc.issueDate.slice(0, 10) : "");
      setCategory(doc.category ?? "");
      setNetAmount(doc.netAmount);
      setTaxAmount(doc.taxAmount);
      setTotalAmount(doc.totalAmount);
      setNotes(doc.notes ?? "");
      setPurchaseOrderNumber(doc.purchaseOrderNumber ?? "");
      setIsFactoringCeded(Boolean(doc.isFactoringCeded));
      setFactoringEntity(doc.factoringEntity ?? "");
      setFactoringRut(doc.factoringRut ?? "");
      const parsedBank = safeJsonParse<{ bank?: string; accountNumber?: string } | null>(
        doc.factoringBankInfo,
        null
      );
      setFactoringBank(parsedBank?.bank ?? "");
      setFactoringAccount(parsedBank?.accountNumber ?? "");
      setErrorMsg(null);
    }
  }, [doc]);

  useEffect(() => {
    if (!doc || (!onPrev && !onNext)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft" && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && hasNext && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [doc, hasPrev, hasNext, onPrev, onNext]);

  if (!doc) return null;

  const needsOc = doc.direction === "AP" && totalAmount >= ocThresholdClp;
  const approveBlockedByFactoring = isFactoringCeded && !factoringEntity.trim();
  const approveBlockedByOc = needsOc && !purchaseOrderNumber.trim();
  const approveDisabled = saving || approveBlockedByFactoring || approveBlockedByOc;

  const approveLabel =
    doc.direction === "EXPENSE"
      ? "Aprobar rendición"
      : doc.direction === "AR"
      ? "Confirmar documento"
      : "Aprobar pago";

  const dirLabel =
    doc.direction === "AR"
      ? "Cuenta por cobrar"
      : doc.direction === "EXPENSE"
      ? "Rendición de gasto"
      : "Factura de proveedor";

  const bank = safeJsonParse<{
    bank?: string;
    accountType?: string;
    accountNumber?: string;
  }>(doc.counterparty.bankAccountInfo, {});

  const attachmentCapture = doc.captures?.find((c) => c.attachmentRef);
  const isPdfAttachment =
    attachmentCapture?.mimeType === "application/pdf" ||
    Boolean(attachmentCapture?.attachmentRef?.endsWith(".pdf"));

  async function patchDoc(payload: Record<string, unknown>) {
    if (!doc) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData.error || "No se pudo guardar el cambio. Intenta nuevamente.");
        return;
      }
      onUpdated();
      onClose();
    } catch {
      setErrorMsg("Error de conexión al guardar cambios.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      key={doc.id}
      title={`${doc.docType} #${doc.folio ?? "S/N"}`}
      subtitle={`${doc.counterparty.name} · RUT ${doc.counterparty.rut}`}
      close={onClose}
      wide
    >
      <div className="stack">
        {(onPrev || onNext) && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
            }}
          >
            <div className="inline-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onPrev}
                disabled={!hasPrev}
              >
                <ChevronLeft size={14} />
                Anterior
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onNext}
                disabled={!hasNext}
              >
                Siguiente
                <ChevronRight size={14} />
              </button>
            </div>
            {positionLabel && (
              <span className="muted tabular-nums" style={{ fontSize: "0.78rem" }}>
                {positionLabel}
              </span>
            )}
          </div>
        )}

        {/* Kairo signature .invoice-total summary banner */}
        <div className="invoice-total">
          <span>
            <small>
              {dirLabel} · Emitida {formatDateCL(doc.issueDate)}
              {doc.dueDate ? ` · Vence ${formatDateCL(doc.dueDate)}` : ""}
            </small>
            <strong className="tabular-nums">
              {formatCLP(totalAmount)} <em>CLP</em>
            </strong>
          </span>
          <div className="inline-actions">
            <RiskBadge level={doc.counterparty.cromaRiskLevel} />
            <StatusBadge status={doc.status} />
          </div>
        </div>

        {/* Error inline */}
        {errorMsg && (
          <div className="alert-danger" role="alert">
            {errorMsg}
          </div>
        )}

        {/* Critical Alerts (Factoring Ley 19.983 & Duplicates) */}
        {(isFactoringCeded || doc.duplicateStatus !== "NONE") && (
          <div className="alert-danger" role="alert">
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldAlert size={16} />
              <strong>Alerta crítica detectada</strong>
            </div>
            {isFactoringCeded && (
              <p>
                <strong>Factoring (Ley 19.983):</strong> Factura cedida a{" "}
                {factoringEntity || doc.factoringEntity || "entidad externa"}. No pagar a la
                cuenta del emisor original; redirige el pago al cesionario abajo.
              </p>
            )}
            {doc.duplicateStatus !== "NONE" && (
              <div className="stack" style={{ gap: 8 }}>
                <p>
                  <strong>
                    {DUPLICATE_LABELS[doc.duplicateStatus] ?? "Documento duplicado"}:
                  </strong>{" "}
                  Coincide con otro documento ya registrado en Kairo. Puedes descartar este
                  duplicado o aprobarlo manualmente si es válido.
                </p>
                {doc.duplicateOf && (
                  <div className="dup-compare">
                    <strong>Documento ya registrado en sistema:</strong>
                    <div className="dup-compare-row tabular-nums">
                      <span>
                        {doc.duplicateOf.counterpartyName} · Folio #
                        {doc.duplicateOf.folio ?? "S/N"}
                        {doc.duplicateOf.fundCode ? ` · ${doc.duplicateOf.fundCode}` : ""}
                      </span>
                      <strong>{formatCLP(doc.duplicateOf.totalAmount)}</strong>
                    </div>
                    <div className="dup-compare-row">
                      <span className="muted">
                        Emitido: {formatDateCL(doc.duplicateOf.issueDate)}
                      </span>
                      <StatusBadge status={doc.duplicateOf.status} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Modal inner tabs */}
        <div className="tabs" style={{ padding: "0 0 10px" }}>
          <button
            type="button"
            className={"tab" + (tab === "detail" ? " active" : "")}
            onClick={() => setTab("detail")}
          >
            <FileText size={13} style={{ marginRight: 5 }} />
            Detalle y edición
          </button>
          <button
            type="button"
            className={"tab" + (tab === "traces" ? " active" : "")}
            onClick={() => setTab("traces")}
          >
            <ClipboardCheck size={13} style={{ marginRight: 5 }} />
            Cómo se revisó ({doc.traces?.length ?? 0})
          </button>
        </div>

        {tab === "detail" && (
          <div className="stack">
            {/* Comprobante adjunto (imagen o PDF) */}
            {attachmentCapture?.attachmentRef && (
              <div className="ap-attachment">
                <div className="ap-file-head">
                  <FileText size={15} />
                  <strong>Comprobante recibido</strong>
                  <a
                    href={attachmentCapture.attachmentRef}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link"
                  >
                    Abrir completo <ExternalLink size={12} />
                  </a>
                </div>
                {isPdfAttachment ? (
                  <iframe
                    src={attachmentCapture.attachmentRef}
                    title="Comprobante PDF"
                  />
                ) : (
                  <a
                    href={attachmentCapture.attachmentRef}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <img
                      src={attachmentCapture.attachmentRef}
                      alt="Comprobante adjunto"
                    />
                  </a>
                )}
              </div>
            )}

            {/* Flujo de resolución: Redirección de pago a Factoring (Ley 19.983) */}
            {isFactoringCeded && (
              <div className="factoring-box">
                <div className="alert-row">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      fontWeight: 600,
                      fontSize: 12.5,
                      color: "#1e3776",
                    }}
                  >
                    <ArrowRightLeft size={15} color="#2656d9" />
                    Redirección de pago a Factoring (Ley 19.983)
                  </div>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setIsFactoringCeded(false);
                      setFactoringEntity("");
                      setFactoringRut("");
                      setFactoringBank("");
                      setFactoringAccount("");
                    }}
                  >
                    No está cedida
                  </button>
                </div>
                <div className="field-grid">
                  <label className="field">
                    Cesionario (Factoring)
                    <input
                      type="text"
                      placeholder="Ej: Cumplo Factoring S.A."
                      value={factoringEntity}
                      onChange={(e) => setFactoringEntity(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    RUT Cesionario
                    <input
                      type="text"
                      placeholder="Ej: 76.222.333-4"
                      value={factoringRut}
                      onChange={(e) => setFactoringRut(e.target.value)}
                      className="tabular-nums"
                    />
                  </label>
                  <label className="field">
                    Banco Cesionario
                    <input
                      type="text"
                      placeholder="Ej: Banco de Chile"
                      value={factoringBank}
                      onChange={(e) => setFactoringBank(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Cuenta Cesionario
                    <input
                      type="text"
                      placeholder="Ej: 00-76222333-01"
                      value={factoringAccount}
                      onChange={(e) => setFactoringAccount(e.target.value)}
                      className="tabular-nums"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={saving || !factoringEntity.trim()}
                  onClick={() =>
                    patchDoc({
                      status: "APPROVED",
                      isFactoringCeded: true,
                      factoringEntity: factoringEntity.trim(),
                      factoringRut: factoringRut.trim() || null,
                      factoringBankInfo:
                        factoringBank.trim() || factoringAccount.trim()
                          ? {
                              bank: factoringBank.trim() || "Banco Cesionario",
                              accountType: "Cuenta Corriente",
                              accountNumber: factoringAccount.trim() || "VER-CESION",
                            }
                          : undefined,
                      notes:
                        notes ||
                        `Pago redirigido a ${factoringEntity.trim()} conforme Ley 19.983.`,
                      auditReason: `Pago redirigido al cesionario ${factoringEntity.trim()} (Ley 19.983) y aprobado para nómina`,
                    })
                  }
                  className="btn btn-primary"
                  style={{ width: "100%" }}
                >
                  Redirigir pago a {factoringEntity || "Factoring"} y aprobar
                </button>
              </div>
            )}

            {/* Flujo de resolución: Validación de Orden de Compra (Three-Way Matching) */}
            {needsOc && (
              <div className="oc-box">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    fontWeight: 600,
                    fontSize: 12.5,
                    color: "#734e15",
                  }}
                >
                  <FileCheck2 size={15} color="#aa6923" />
                  Validación de Orden de Compra
                </div>
                <p className="muted" style={{ color: "#785c28" }}>
                  Factura igual o superior al umbral de aprobación ({formatCLP(ocThresholdClp)})
                  requiere N° de Orden de Compra antes de pasar a nómina.
                </p>
                <div className="inline-actions" style={{ width: "100%" }}>
                  <input
                    type="text"
                    placeholder="N° Orden de Compra (ej. OC-2026-0412)"
                    value={purchaseOrderNumber}
                    onChange={(e) => setPurchaseOrderNumber(e.target.value)}
                    className="tabular-nums"
                    style={{ flex: 1, minWidth: 180 }}
                  />
                  <button
                    type="button"
                    disabled={saving || !purchaseOrderNumber.trim()}
                    onClick={() =>
                      patchDoc({
                        status: "APPROVED",
                        purchaseOrderNumber: purchaseOrderNumber.trim(),
                        notes,
                        auditReason: `Orden de Compra ${purchaseOrderNumber.trim()} validada`,
                      })
                    }
                    className="btn btn-dark btn-sm"
                  >
                    Validar OC y Aprobar
                  </button>
                </div>
              </div>
            )}

            {/* Destination / Supplier info */}
            <div className="ap-destination">
              <div className="alert-row">
                <h3>
                  <Landmark size={15} />
                  Contraparte y destino bancario
                </h3>
                <Link
                  href={`/suppliers?id=${doc.counterparty.id}`}
                  onClick={onClose}
                  className="text-link"
                >
                  Ver ficha del proveedor <ArrowUpRight size={13} />
                </Link>
              </div>
              <p>
                {doc.counterparty.name} · {bank.bank || "Banco por registrar"}
                {bank.accountType ? ` (${bank.accountType})` : ""} ·{" "}
                {bank.accountNumber || "Cuenta por registrar"}
              </p>
              <small>
                Origen: {formatSourceLabel(doc.source)}
                {doc.fund ? ` · Fondo ${doc.fund.code} (${doc.fund.name})` : ""}
              </small>
            </div>

            {/* Editable financial fields */}
            <div className="field-grid">
              <label className="field">
                Folio
                <input
                  value={folio}
                  onChange={(e) => setFolio(e.target.value)}
                  className="tabular-nums"
                  placeholder="Número de folio"
                />
              </label>
              <label className="field">
                Fecha de emisión
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Categoría
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ej: Materiales, Servicios TI"
                />
              </label>
              {!needsOc && doc.direction === "AP" ? (
                <label className="field">
                  Orden de Compra (opcional)
                  <input
                    value={purchaseOrderNumber}
                    onChange={(e) => setPurchaseOrderNumber(e.target.value)}
                    placeholder="Ej: OC-2026-0192"
                    className="tabular-nums"
                  />
                </label>
              ) : (
                <div className="field">
                  <span>Estado</span>
                  <div style={{ paddingTop: 6 }}>
                    <StatusBadge status={doc.status} />
                  </div>
                </div>
              )}
            </div>

            <div className="ap-amount-fields">
              <label className="field">
                Neto (CLP)
                <input
                  type="number"
                  value={netAmount}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value) || 0);
                    setNetAmount(n);
                    setTotalAmount(n + taxAmount);
                  }}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                IVA (CLP)
                <input
                  type="number"
                  value={taxAmount}
                  onChange={(e) => {
                    const t = Math.round(Number(e.target.value) || 0);
                    setTaxAmount(t);
                    setTotalAmount(netAmount + t);
                  }}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Total (CLP)
                <input
                  type="number"
                  value={totalAmount}
                  onChange={(e) => {
                    const tot = Math.round(Number(e.target.value) || 0);
                    const calcNet = Math.round(tot / 1.19);
                    setTotalAmount(tot);
                    setNetAmount(calcNet);
                    setTaxAmount(tot - calcNet);
                  }}
                  className="tabular-nums"
                />
              </label>
            </div>

            {!isFactoringCeded && doc.direction === "AP" && (
              <label className="choice-line">
                <input
                  type="checkbox"
                  checked={isFactoringCeded}
                  onChange={(e) => setIsFactoringCeded(e.target.checked)}
                />
                <span>Marcar como factura cedida a Factoring (Ley 19.983)</span>
              </label>
            )}

            <label className="field">
              Notas / Motivo de auditoría
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Detalle o resolución de tesorería"
              />
            </label>
          </div>
        )}

        {tab === "traces" && (
          <div className="stack">
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <Bot size={16} color="#586070" />
              <h3>Historial de revisiones automáticas y manuales</h3>
            </div>
            {(doc.traces ?? []).length === 0 ? (
              <p className="muted">Sin revisiones registradas aún.</p>
            ) : (
              doc.traces!.map((t) => (
                <div className="trace-card" key={t.id}>
                  <div className="trace-card-top">
                    <strong>
                      {t.agentName === "AUDITOR"
                        ? "Verificación de proveedor"
                        : t.agentName === "REVIEWER"
                        ? "Revisión de factura"
                        : "Regla y seguimiento"}
                    </strong>
                    <span
                      className={
                        "plain-pill " +
                        (t.decision === "PASS"
                          ? "success-pill"
                          : t.decision === "BLOCK"
                          ? "badge-BLOCKED"
                          : t.decision === "WARN"
                          ? "badge-REVIEW"
                          : "badge-SCHEDULED")
                      }
                    >
                      {t.decision === "BLOCK"
                        ? "Frenado"
                        : t.decision === "WARN"
                        ? "Atención"
                        : t.decision === "LEARNED"
                        ? "Recordado"
                        : "OK"}
                    </span>
                  </div>
                  <p className="muted" style={{ color: "var(--ink)" }}>
                    {t.summary.replace(/\s*\(whatsapp-web\.js\)/gi, "")}
                  </p>
                  <small className="muted">{formatDateCL(t.createdAt)}</small>
                </div>
              ))
            )}
          </div>
        )}

        {/* Aviso si falta completar Factoring u OC antes de aprobar */}
        {(approveBlockedByFactoring || approveBlockedByOc) && (
          <div className="alert">
            {approveBlockedByFactoring
              ? "Completa los datos del Factoring (o indica que no está cedida) para aprobar."
              : `Ingresa el N° de Orden de Compra (monto ≥ ${formatCLP(ocThresholdClp)}) para aprobar.`}
          </div>
        )}

        {/* Sticky Footer Actions */}
        <div
          className="form-actions"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            position: "sticky",
            bottom: 0,
            background: "#fff",
            marginBottom: -22,
            paddingBottom: 18,
            zIndex: 2,
          }}
        >
          <button
            type="button"
            disabled={saving}
            className="btn btn-secondary"
            onClick={() =>
              patchDoc({
                folio,
                issueDate: issueDate || undefined,
                category: category.trim() || null,
                netAmount,
                taxAmount,
                totalAmount,
                isFactoringCeded,
                factoringEntity: isFactoringCeded ? factoringEntity.trim() || null : null,
                factoringRut: isFactoringCeded ? factoringRut.trim() || null : null,
                factoringBankInfo: isFactoringCeded
                  ? factoringBank.trim() || factoringAccount.trim()
                    ? {
                        bank: factoringBank.trim() || "Banco Cesionario",
                        accountType: "Cuenta Corriente",
                        accountNumber: factoringAccount.trim() || "VER-CESION",
                      }
                    : undefined
                  : null,
                purchaseOrderNumber: purchaseOrderNumber.trim() || null,
                notes,
                auditReason: "Edición manual de campos en ficha",
              })
            }
          >
            <Save size={14} />
            Guardar
          </button>

          <div className="inline-actions">
            {doc.status !== "REJECTED" && (
              <button
                type="button"
                disabled={saving}
                className="btn btn-danger"
                onClick={() =>
                  patchDoc({
                    status: "REJECTED",
                    notes,
                    auditReason:
                      doc.duplicateStatus !== "NONE"
                        ? "Duplicado descartado manualmente desde revisión"
                        : "Documento rechazado manualmente desde revisión",
                  })
                }
              >
                {doc.duplicateStatus !== "NONE" ? (
                  <Trash2 size={14} />
                ) : (
                  <Ban size={14} />
                )}
                {doc.duplicateStatus !== "NONE" ? "Descartar duplicado" : "Rechazar"}
              </button>
            )}
            {doc.status !== "APPROVED" && doc.status !== "PAID" && (
              <button
                type="button"
                disabled={approveDisabled}
                className="btn btn-dark"
                onClick={() =>
                  patchDoc({
                    status: "APPROVED",
                    duplicateStatus: "NONE",
                    folio,
                    issueDate: issueDate || undefined,
                    category: category.trim() || null,
                    netAmount,
                    taxAmount,
                    totalAmount,
                    isFactoringCeded,
                    factoringEntity: isFactoringCeded ? factoringEntity.trim() || null : null,
                    factoringRut: isFactoringCeded ? factoringRut.trim() || null : null,
                    factoringBankInfo: isFactoringCeded
                      ? factoringBank.trim() || factoringAccount.trim()
                        ? {
                            bank: factoringBank.trim() || "Banco Cesionario",
                            accountType: "Cuenta Corriente",
                            accountNumber: factoringAccount.trim() || "VER-CESION",
                          }
                        : undefined
                      : null,
                    purchaseOrderNumber: purchaseOrderNumber.trim() || null,
                    notes,
                    auditReason: "Aprobado manualmente desde revisión",
                  })
                }
              >
                <CheckCircle2 size={14} />
                {approveLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
