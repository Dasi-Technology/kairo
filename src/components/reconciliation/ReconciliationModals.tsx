"use client";

import React, { useEffect, useState } from "react";
import {
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Pencil,
  Check,
  Sparkles,
  Lock,
  Unlock,
  Undo2,
  FileSpreadsheet,
  User,
  Calendar,
  ShieldCheck,
} from "lucide-react";
import { formatCLP, formatDateCL } from "@/lib/format";
import { Modal } from "@/components/KairoUi";
import {
  BankAccountItem,
  BankTx,
  DocItem,
  MemoryRule,
  NettingItem,
  Proposal,
  formatPeriodLabel,
} from "./types";

/* -------------------------------------------------------------------------- */
/* 1. MODAL: IMPORTADOR GUIADO DE CARTOLA CSV/EXCEL CON PREVIEW Y DUPLICADOS  */
/* -------------------------------------------------------------------------- */
interface PreviewRow {
  index: number;
  date: string;
  description: string;
  amount: number;
  isSelfTransfer: boolean;
  isDuplicate: boolean;
}

export function CsvImportModal({
  open,
  onClose,
  bankAccounts,
  defaultAccountId,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  bankAccounts: BankAccountItem[];
  defaultAccountId: string;
  onImported: (message: string) => void;
}) {
  const [accountId, setAccountId] = useState(
    defaultAccountId !== "ALL" ? defaultAccountId : bankAccounts[0]?.id ?? ""
  );
  const [fileName, setFileName] = useState("");
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [transformedByAI, setTransformedByAI] = useState(false);
  const [statementMeta, setStatementMeta] = useState<{
    bankName?: string;
    accountNumber?: string;
    holderName?: string;
    periodStart?: string;
    periodEnd?: string;
    finalBalance?: number;
  } | null>(null);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAccountId(
        defaultAccountId !== "ALL" ? defaultAccountId : bankAccounts[0]?.id ?? ""
      );
    }
  }, [open, defaultAccountId, bankAccounts]);

  if (!open) return null;

  function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function downloadTemplate() {
    const sample = [
      "Fecha;Descripcion;Cargo;Abono;Saldo",
      "2026-12-06;TRANSFERENCIA PROVEEDOR SODIMAC SA;1250000;0;16127510",
      "2026-12-06;ABONO CLIENTE SERVICIOS MANTENCION;0;450000;16577510",
      "2026-12-06;COMISION MANTENCION CUENTA;12990;0;16564520",
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla-cartola-kairo.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    setFileName(file.name);
    setTransformedByAI(false);
    try {
      const isExcel = /\.(xlsx|xls)$/i.test(file.name);
      const payload: Record<string, unknown> = {
        action: "PREVIEW_RAW_CSV",
        fileName: file.name,
        bankAccountId: accountId || bankAccounts[0]?.id,
      };
      if (isExcel) {
        const buffer = await file.arrayBuffer();
        payload.fileBase64 = arrayBufferToBase64(buffer);
      } else {
        payload.csvText = await file.text();
      }

      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No se pudo leer la cartola.");
        setPreviewRows([]);
        return;
      }
      setPreviewRows(json.rows ?? []);
      setDuplicateCount(json.duplicateCount ?? 0);
      setStatementMeta(json.statement ?? null);
      setTransformedByAI(Boolean(json.transformedByAI));
    } catch (err) {
      setError(`Error al procesar archivo: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmImport() {
    if (previewRows.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPLOAD_RAW_CSV",
          parsedRows: previewRows.map((r) => ({
            date: r.date,
            description: r.description,
            amount: r.amount,
            isSelfTransfer: r.isSelfTransfer,
          })),
          statementMeta,
          bankAccountId: accountId || bankAccounts[0]?.id,
          skipDuplicates,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Error al importar cartola.");
        return;
      }
      onImported(
        `Cartola ${json.statement?.bankName ?? "bancaria"}${
          transformedByAI ? " (transformada con IA)" : ""
        } importada: ${json.inserted} nuevos movimientos${
          json.skippedDuplicates > 0
            ? ` (${json.skippedDuplicates} duplicados omitidos)`
            : ""
        }.`
      );
      onClose();
    } finally {
      setLoading(false);
    }
  }

  const newRowsCount = previewRows.filter(
    (r) => !skipDuplicates || !r.isDuplicate
  ).length;

  return (
    <Modal
      title="Importar cartola bancaria (Excel / CSV)"
      subtitle="Soporta Excel (.xlsx, .xls) y CSV de cualquier banco. Si el formato no es estándar, Kairo lo adapta automáticamente."
      close={onClose}
      wide
    >
      <div className="stack">
        <div className="field-grid" style={{ alignItems: "end" }}>
          <label className="field">
            Cuenta bancaria destino
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {bankAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.bankName} · {acc.name} ({acc.accountNumber})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={downloadTemplate}
            className="btn btn-secondary"
            style={{ width: "100%" }}
          >
            <Download size={14} />
            Descargar plantilla CSV
          </button>
        </div>

        <label className="ap-drop" style={{ cursor: "pointer" }}>
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.txt"
            onChange={handleFileChange}
            hidden
          />
          <Upload size={22} />
          <strong>
            {loading
              ? "Analizando y transformando cartola…"
              : fileName
              ? `Archivo cargado: ${fileName}`
              : "Haz clic para seleccionar Excel (.xlsx, .xls) o CSV"}
          </strong>
          <span>
            Previsualiza movimientos, normalización con IA y detección de duplicados antes
            de importar.
          </span>
        </label>

        {error && (
          <div className="alert-danger" role="alert">
            {error}
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="stack">
            {transformedByAI && (
              <div className="alert-info">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Sparkles size={15} />
                  <span>
                    Formato no estándar detectado: <strong>Kairo</strong> adaptó
                    automáticamente las columnas de tu cartola bancaria.
                  </span>
                </div>
              </div>
            )}

            <div className="alert-row" style={{ flexWrap: "wrap", fontSize: 12 }}>
              <span className="muted">
                Detectado:{" "}
                <strong style={{ color: "var(--ink)" }}>
                  {statementMeta?.bankName || "Formato estándar"}
                </strong>{" "}
                · {previewRows.length} filas
                {duplicateCount > 0 && (
                  <strong style={{ color: "#a6671c", marginLeft: 8 }}>
                    ({duplicateCount} posibles duplicados)
                  </strong>
                )}
              </span>
              {duplicateCount > 0 && (
                <label className="choice-line" style={{ cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  <span>Omitir duplicados automáticamente</span>
                </label>
              )}
            </div>

            <div
              className="table-scroll"
              style={{
                border: "1px solid var(--line)",
                borderRadius: 9,
                maxHeight: 240,
              }}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Glosa</th>
                    <th className="num">Monto</th>
                    <th className="num">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.slice(0, 50).map((r) => (
                    <tr
                      key={r.index}
                      style={r.isDuplicate ? { background: "#fffbf1", opacity: 0.7 } : undefined}
                    >
                      <td className="tabular-nums" style={{ whiteSpace: "nowrap" }}>
                        {r.date}
                      </td>
                      <td>{r.description}</td>
                      <td
                        className="num"
                        style={{
                          fontWeight: 600,
                          color: r.amount > 0 ? "#217654" : undefined,
                        }}
                      >
                        {r.amount > 0 ? "+" : ""}
                        {formatCLP(r.amount)}
                      </td>
                      <td className="num">
                        {r.isDuplicate ? (
                          <span className="plain-pill badge-REVIEW">Duplicado</span>
                        ) : r.isSelfTransfer ? (
                          <span className="plain-pill">Traspaso</span>
                        ) : (
                          <span className="plain-pill success-pill">Nuevo</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="form-actions">
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={loading || previewRows.length === 0 || newRowsCount === 0}
            onClick={handleConfirmImport}
            className="btn btn-dark"
          >
            {loading ? "Procesando…" : `Importar ${newRowsCount} movimientos`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. MODAL: GESTOR DE REGLAS RECORDADAS (VER / EDITAR / ELIMINAR)            */
/* -------------------------------------------------------------------------- */
export function RulesManagerModal({
  open,
  onClose,
  rules,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  rules: MemoryRule[];
  onChanged: (msg: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPattern, setEditPattern] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleSave(ruleId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_RULE",
          ruleId,
          pattern: editPattern,
          description: editDesc,
        }),
      });
      if (res.ok) {
        setEditingId(null);
        onChanged("Regla actualizada correctamente.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(ruleId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE_RULE", ruleId }),
      });
      if (res.ok) {
        onChanged("Regla eliminada.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Reglas recordadas (${rules.length})`}
      subtitle="Patrones de glosa que el motor aplica automáticamente cada mes."
      close={onClose}
      wide
    >
      <div className="stack">
        {rules.length === 0 ? (
          <p className="empty">
            No hay reglas guardadas todavía. Marca &ldquo;Recordar esta regla&rdquo; al
            conciliar un movimiento.
          </p>
        ) : (
          rules.map((r) => {
            const isEditing = editingId === r.id;
            return (
              <div key={r.id} className="trace-card" style={{ gap: 10 }}>
                {isEditing ? (
                  <div className="stack" style={{ gap: 10 }}>
                    <label className="field">
                      Patrón de glosa
                      <input
                        value={editPattern}
                        onChange={(e) => setEditPattern(e.target.value)}
                        style={{ fontFamily: "ui-monospace, monospace" }}
                      />
                    </label>
                    <label className="field">
                      Descripción
                      <input
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                    </label>
                    <div className="inline-actions" style={{ justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="btn btn-secondary btn-sm"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={busy || !editPattern.trim()}
                        onClick={() => handleSave(r.id)}
                        className="btn btn-dark btn-sm"
                      >
                        <Check size={13} /> Guardar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="alert-row" style={{ alignItems: "flex-start" }}>
                    <div className="stack" style={{ gap: 5 }}>
                      <div>
                        <span className="micro-tag-code">{r.pattern}</span>
                      </div>
                      <span>{r.description}</span>
                      <small className="muted">
                        {r.action.startsWith("MAP_COUNTERPARTY:")
                          ? `Asocia al RUT ${r.action.replace(/^MAP_COUNTERPARTY:/i, "")}`
                          : r.action}{" "}
                        · Aplicada {r.timesUsed}{" "}
                        {r.timesUsed === 1 ? "vez" : "veces"}
                      </small>
                    </div>
                    <div className="inline-actions">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(r.id);
                          setEditPattern(r.pattern);
                          setEditDesc(r.description);
                        }}
                        title="Editar regla"
                        className="icon-button"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(r.id)}
                        title="Eliminar regla"
                        className="icon-button"
                        style={{ color: "#a44130" }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. MODAL: REVISIÓN Y APROBACIÓN EN LOTE DE SUGERENCIAS                     */
/* -------------------------------------------------------------------------- */
export function BatchSuggestionsModal({
  open,
  onClose,
  proposals,
  transactions,
  documents,
  onApproved,
}: {
  open: boolean;
  onClose: () => void;
  proposals: Proposal[];
  transactions: BankTx[];
  documents: DocItem[];
  onApproved: (count: number) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    proposals.map((p) => p.bankTransactionId)
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedIds(proposals.map((p) => p.bankTransactionId));
    }
  }, [open, proposals]);

  if (!open) return null;

  const validProposals = proposals.filter((p) =>
    transactions.some((t) => t.id === p.bankTransactionId && t.status !== "MATCHED")
  );

  function toggle(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleApproveBatch() {
    const items = validProposals.filter((p) => selectedIds.includes(p.bankTransactionId));
    if (items.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "APPROVE_SUGGESTIONS", items }),
      });
      const json = await res.json();
      if (res.ok) {
        onApproved(json.approved ?? items.length);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  const activeSelectedCount = selectedIds.filter((id) =>
    validProposals.some((p) => p.bankTransactionId === id)
  ).length;

  return (
    <Modal
      title={`Revisión en lote de sugerencias (${validProposals.length})`}
      subtitle="Verifica el motivo y confianza antes de conciliar en bloque."
      close={onClose}
      wide
    >
      <div className="stack">
        {validProposals.length === 0 ? (
          <p className="empty">No hay sugerencias pendientes en el período seleccionado.</p>
        ) : (
          <div className="recon-docs-box" style={{ maxHeight: 380 }}>
            {validProposals.map((p) => {
              const tx = transactions.find((t) => t.id === p.bankTransactionId);
              if (!tx) return null;
              const matchedDocs = documents.filter((d) => p.documentIds.includes(d.id));
              const checked = selectedIds.includes(p.bankTransactionId);
              return (
                <label
                  key={p.bankTransactionId}
                  className={"recon-doc-row" + (checked ? " checked" : "")}
                  style={{ alignItems: "flex-start" }}
                >
                  <div className="recon-doc-left" style={{ alignItems: "flex-start" }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(p.bankTransactionId)}
                      style={{ marginTop: 3 }}
                    />
                    <div className="stack" style={{ gap: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>{tx.description}</strong>
                      <small className="muted">
                        {formatDateCL(tx.date)} →{" "}
                        <strong style={{ color: "var(--ink)" }}>
                          {matchedDocs
                            .map((d) => `${d.counterparty.name} #${d.folio ?? "S/N"}`)
                            .join(" + ")}
                        </strong>
                      </small>
                      <div className="inline-actions" style={{ gap: 6 }}>
                        <span className="micro-tag micro-tag-blue" style={{ marginTop: 0 }}>
                          <Sparkles size={11} />
                          {Math.round(p.confidence * 100)}% confianza · Nivel {p.level}
                        </span>
                        <small className="muted">{p.reason}</small>
                      </div>
                    </div>
                  </div>
                  <strong
                    className="tabular-nums"
                    style={{
                      color: tx.amount > 0 ? "#217654" : undefined,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {tx.amount > 0 ? "+" : ""}
                    {formatCLP(tx.amount)}
                  </strong>
                </label>
              );
            })}
          </div>
        )}

        <div className="form-actions" style={{ justifyContent: "space-between" }}>
          <span className="muted">{activeSelectedCount} seleccionados</span>
          <div className="inline-actions">
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || activeSelectedCount === 0}
              onClick={handleApproveBatch}
              className="btn btn-dark"
            >
              {busy ? "Conciliando…" : "Confirmar seleccionados"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. MODAL: DETALLE DE AUDITORÍA DE MOVIMIENTO CONCILIADO                    */
/* -------------------------------------------------------------------------- */
export function AuditDetailDrawer({
  tx,
  onClose,
  onRequestUnmatch,
  isPeriodClosed,
}: {
  tx: BankTx | null;
  onClose: () => void;
  onRequestUnmatch: (tx: BankTx) => void;
  isPeriodClosed: boolean;
}) {
  if (!tx) return null;

  const avgConfidence =
    tx.matches.length > 0
      ? Math.round(
          (tx.matches.reduce((acc, m) => acc + m.confidence, 0) / tx.matches.length) *
            100
        )
      : 100;

  return (
    <Modal
      title="Detalle de conciliación"
      subtitle="Trazabilidad completa y respaldo de auditoría del movimiento."
      close={onClose}
      wide
    >
      <div className="stack">
        <div className="invoice-total">
          <span>
            <small>Movimiento bancario · {formatDateCL(tx.date)}</small>
            <strong
              className="tabular-nums"
              style={{ color: tx.amount > 0 ? "#217654" : undefined }}
            >
              {tx.amount > 0 ? "+" : ""}
              {formatCLP(tx.amount)} <em>CLP</em>
            </strong>
            <small style={{ color: "var(--ink)", fontWeight: 520, marginTop: 4 }}>
              {tx.description}
            </small>
          </span>
          <span className="badge badge-MATCHED">
            <i />
            Conciliado
          </span>
        </div>

        <div>
          <div className="croma-section-label">Auditoría del registro</div>
          <dl className="sf-detail-grid">
            <div>
              <dt style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <User size={12} /> Conciliado por
              </dt>
              <dd>{tx.reconciledBy || tx.matches[0]?.createdBy || "Motor Automático"}</dd>
            </div>
            <div>
              <dt style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Calendar size={12} /> Fecha cierre
              </dt>
              <dd className="tabular-nums">
                {tx.reconciledAt
                  ? new Date(tx.reconciledAt).toLocaleString("es-CL")
                  : tx.matches[0]?.createdAt
                  ? new Date(tx.matches[0].createdAt).toLocaleString("es-CL")
                  : "Registrado"}
              </dd>
            </div>
            <div>
              <dt style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <ShieldCheck size={12} /> Confianza / Nivel
              </dt>
              <dd>
                {avgConfidence}% · Nivel {tx.matchLevel ?? 4}
              </dd>
            </div>
            <div>
              <dt>Tipo</dt>
              <dd>
                {tx.txType === "SELF_TRANSFER"
                  ? "Traspaso propio"
                  : tx.matches[0]?.confirmedByHuman
                  ? "Confirmación manual"
                  : "Automático"}
              </dd>
            </div>
          </dl>
        </div>

        {tx.adjustmentReason && (
          <div className="alert">
            <strong>Ajuste contable registrado:</strong> {tx.adjustmentReason}
            {typeof tx.adjustmentAmount === "number" && tx.adjustmentAmount !== 0 && (
              <>
                {" "}
                · Monto:{" "}
                <strong className="tabular-nums">{formatCLP(tx.adjustmentAmount)}</strong>
              </>
            )}
          </div>
        )}

        {tx.notes && (
          <div className="trace-card">
            <small className="muted">Nota del encargado</small>
            <span>{tx.notes}</span>
          </div>
        )}

        <div className="stack" style={{ gap: 8 }}>
          <span className="croma-section-label" style={{ margin: 0 }}>
            Documentos vinculados ({tx.matches.length})
          </span>
          {tx.matches.length === 0 ? (
            <div className="trace-card">
              <span className="muted">
                Traspaso interno entre cuentas propias (sin documento tributario).
              </span>
            </div>
          ) : (
            tx.matches.map((m) => (
              <div key={m.id} className="trace-card">
                <div className="trace-card-top">
                  <strong>
                    {m.document.docType === "GASTO_BANCARIO"
                      ? `Gasto: ${m.document.category ?? "Directo"}`
                      : m.document.docType === "INGRESO_BANCARIO"
                      ? `Ingreso: ${m.document.category ?? "Directo"}`
                      : `${m.document.counterparty.name} · ${m.document.docType} #${
                          m.document.folio ?? "S/N"
                        }`}
                  </strong>
                  <strong className="tabular-nums">{formatCLP(m.matchedAmount)}</strong>
                </div>
                <small className="muted">{m.reason}</small>
              </div>
            ))
          )}
        </div>

        <div className="form-actions" style={{ justifyContent: "space-between" }}>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cerrar
          </button>
          <button
            type="button"
            disabled={isPeriodClosed}
            onClick={() => {
              onClose();
              onRequestUnmatch(tx);
            }}
            className="btn btn-danger"
          >
            <Undo2 size={14} />
            Desconciliar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. MODALES DE CONFIRMACIÓN (CRUCE DE SALDOS, DESCONCILIAR, CIERRE PERÍODO) */
/* -------------------------------------------------------------------------- */
export function ConfirmNettingModal({
  netting,
  documents,
  pendingTxs,
  onCancel,
  onConfirm,
  busy,
}: {
  netting: NettingItem | null;
  documents: DocItem[];
  pendingTxs: BankTx[];
  onCancel: () => void;
  onConfirm: (n: NettingItem) => void;
  busy: boolean;
}) {
  if (!netting) return null;

  const involvedDocs = documents.filter(
    (d) => netting.apDocIds.includes(d.id) || netting.arDocIds.includes(d.id)
  );
  const matchingBankTx = pendingTxs.find(
    (t) =>
      Math.abs(t.amount) === netting.arTotal || Math.abs(t.amount) === netting.apTotal
  );

  return (
    <Modal
      title={`Confirmar cruce de saldos · ${netting.counterpartyName}`}
      subtitle="Compensa cuentas por pagar y cuentas por cobrar de la misma contraparte."
      close={onCancel}
    >
      <div className="stack">
        <p className="muted" style={{ color: "var(--ink)" }}>
          Esta acción marcará como compensados los siguientes documentos de{" "}
          <strong>{netting.counterpartyName}</strong> ahorrando{" "}
          <strong className="tabular-nums" style={{ color: "#217654" }}>
            {formatCLP(netting.cashSaved)}
          </strong>{" "}
          en transferencias:
        </p>

        <div className="recon-docs-box">
          {involvedDocs.map((d) => (
            <div key={d.id} className="recon-doc-row" style={{ cursor: "default" }}>
              <div className="inline-actions">
                <span
                  className={
                    "plain-pill " + (d.direction === "AR" ? "success-pill" : "")
                  }
                >
                  {d.direction === "AR" ? "Por cobrar" : "Por pagar"}
                </span>
                <span className="tabular-nums">
                  {d.docType} #{d.folio ?? "S/N"}
                </span>
              </div>
              <strong className="tabular-nums">{formatCLP(d.remainingAmount)}</strong>
            </div>
          ))}
        </div>

        {matchingBankTx && (
          <div className="alert">
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <AlertTriangle size={15} style={{ marginTop: 2 }} />
              <span>
                <strong>Atención:</strong> Existe un movimiento bancario pendiente por{" "}
                <strong className="tabular-nums">
                  {formatCLP(Math.abs(matchingBankTx.amount))}
                </strong>{" "}
                (&ldquo;{matchingBankTx.description}&rdquo;). Si ya te pagaron por banco,
                concilia el movimiento en lugar de cruzar saldos.
              </span>
            </div>
          </div>
        )}

        <div className="form-actions">
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(netting)}
            className="btn btn-dark"
          >
            {busy ? "Ejecutando…" : "Confirmar cruce de saldos"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ConfirmUnmatchModal({
  tx,
  onCancel,
  onConfirm,
  busy,
}: {
  tx: BankTx | null;
  onCancel: () => void;
  onConfirm: (txId: string, reason: string) => void;
  busy: boolean;
}) {
  const [reason, setReason] = useState("");
  if (!tx) return null;

  return (
    <Modal
      title="Confirmar desconciliación"
      subtitle="El movimiento volverá a Por conciliar y se restaurarán los saldos."
      close={onCancel}
    >
      <div className="stack">
        <p className="muted" style={{ color: "var(--ink)" }}>
          ¿Deseas revertir la conciliación de <strong>{tx.description}</strong> (
          <strong className="tabular-nums">{formatCLP(tx.amount)}</strong>)?
        </p>
        <label className="field">
          Motivo (opcional para auditoría)
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ej: Factura equivocada, requiere pago parcial…"
          />
        </label>
        <div className="form-actions">
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(tx.id, reason)}
            className="btn btn-danger"
          >
            {busy ? "Revirtiendo…" : "Sí, desconciliar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ClosePeriodModal({
  open,
  onClose,
  account,
  periodKey,
  isClosed,
  pendingCount,
  balanceDiff,
  onConfirm,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  account: BankAccountItem | null;
  periodKey: string;
  isClosed: boolean;
  pendingCount: number;
  balanceDiff: number;
  onConfirm: (notes: string) => void;
  busy: boolean;
}) {
  const [notes, setNotes] = useState("");
  if (!open || !account) return null;

  return (
    <Modal
      title={isClosed ? "Reabrir período contable" : "Cerrar período de conciliación"}
      subtitle={`${account.bankName} · ${account.name} · ${formatPeriodLabel(periodKey)}`}
      close={onClose}
    >
      <div className="stack">
        {!isClosed && (pendingCount > 0 || balanceDiff !== 0) && (
          <div className="alert">
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <AlertTriangle size={15} style={{ marginTop: 2 }} />
              <div className="stack" style={{ gap: 4 }}>
                {pendingCount > 0 && (
                  <span>
                    Aún hay <strong>{pendingCount} movimientos pendientes</strong> por
                    conciliar.
                  </span>
                )}
                {balanceDiff !== 0 && (
                  <span>
                    Existe una diferencia de cuadratura de{" "}
                    <strong className="tabular-nums">{formatCLP(balanceDiff)}</strong>{" "}
                    contra la cartola.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {!isClosed ? (
          <label className="field">
            Nota de cierre / partidas conciliatorias (opcional)
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Cierre conforme, 1 cheque en tránsito…"
            />
          </label>
        ) : (
          <p className="muted" style={{ color: "var(--ink)" }}>
            Al reabrir el período podrás volver a conciliar, desconciliar o ajustar
            movimientos de <strong>{formatPeriodLabel(periodKey)}</strong>.
          </p>
        )}

        <div className="form-actions">
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(notes)}
            className="btn btn-dark"
          >
            {isClosed ? <Unlock size={14} /> : <Lock size={14} />}
            {busy ? "Guardando…" : isClosed ? "Reabrir período" : "Confirmar cierre"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* Helper para exportar reporte de conciliación CSV (compatible con Excel) */
export function exportReconciliationReportCsv({
  accountLabel,
  periodLabel,
  openingBalance,
  totalInflows,
  totalOutflows,
  calculatedEndingBalance,
  statementBalance,
  transactions,
}: {
  accountLabel: string;
  periodLabel: string;
  openingBalance: number;
  totalInflows: number;
  totalOutflows: number;
  calculatedEndingBalance: number;
  statementBalance: number | null;
  transactions: BankTx[];
}) {
  const esc = (v: string | number | null | undefined) =>
    `"${String(v ?? "").replace(/"/g, '""')}"`;

  const lines: string[] = [
    ["REPORTE DE CONCILIACION BANCARIA — KAIRO"].map(esc).join(";"),
    ["Cuenta", accountLabel].map(esc).join(";"),
    ["Periodo", periodLabel].map(esc).join(";"),
    ["Saldo Inicial", openingBalance].map(esc).join(";"),
    ["Total Abonos (+)", totalInflows].map(esc).join(";"),
    ["Total Cargos (-)", totalOutflows].map(esc).join(";"),
    ["Saldo Calculado Libro", calculatedEndingBalance].map(esc).join(";"),
    ["Saldo Cartola Banco", statementBalance ?? calculatedEndingBalance].map(esc).join(";"),
    [
      "Diferencia Cuadratura",
      (statementBalance ?? calculatedEndingBalance) - calculatedEndingBalance,
    ]
      .map(esc)
      .join(";"),
    "",
    [
      "Fecha",
      "Glosa",
      "Monto CLP",
      "Estado",
      "Documentos / Categoria",
      "Ajuste",
      "Motivo Ajuste",
      "Conciliado Por",
      "Fecha Conciliacion",
    ]
      .map(esc)
      .join(";"),
  ];

  for (const tx of transactions) {
    const docsLabel =
      tx.txType === "SELF_TRANSFER"
        ? "Traspaso entre cuentas propias"
        : tx.matches.length > 0
        ? tx.matches
            .map((m) =>
              m.document.docType === "GASTO_BANCARIO"
                ? `Gasto: ${m.document.category ?? "Directo"}`
                : m.document.docType === "INGRESO_BANCARIO"
                ? `Ingreso: ${m.document.category ?? "Directo"}`
                : `${m.document.counterparty.name} #${m.document.folio ?? "S/N"} ($${m.matchedAmount})`
            )
            .join(" + ")
        : "Pendiente";

    lines.push(
      [
        tx.date.slice(0, 10),
        tx.description,
        tx.amount,
        tx.status === "MATCHED" ? "CONCILIADO" : "PENDIENTE",
        docsLabel,
        tx.adjustmentAmount ?? 0,
        tx.adjustmentReason ?? "",
        tx.reconciledBy ?? "",
        tx.reconciledAt ? tx.reconciledAt.slice(0, 19).replace("T", " ") : "",
      ]
        .map(esc)
        .join(";")
    );
  }

  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `conciliacion-${periodLabel.replace(/\s+/g, "-").toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export { FileSpreadsheet, CheckCircle2 };
