"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Receipt,
  Upload,
  Camera,
  Sparkles,
  X,
  FileText,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { validateRutMod11 } from "@/lib/deterministic";
import { formatCLP } from "@/lib/format";
import { Brand } from "@/components/KairoUi";

interface FundOption {
  id: string;
  code: string;
  name: string;
  ownerName: string;
  status: string;
  budgetAmount: number;
  spentAmount: number;
}

interface ExtractedFields {
  tipo_documento?: "FACTURA" | "BOLETA" | "NC" | null;
  rut_emisor?: string | null;
  razon_social?: string | null;
  folio?: string | null;
  fecha?: string | null;
  monto_neto?: number | null;
  iva?: number | null;
  monto_total?: number | null;
  moneda?: string;
  tiene_timbre_sii?: boolean;
  resolucion_sii?: string | null;
  referencia_oc?: string | null;
  categoria_sugerida?: string | null;
}

interface UploadedReceipt {
  name: string;
  size: number;
  attachmentRef: string;
  mimeType: string;
  imageHash: string;
  previewUrl: string | null;
  extracted: ExtractedFields | null;
}

const VALID_CATEGORIES = [
  "Materiales de Obra",
  "Alimentación",
  "Combustible y Peajes",
  "Transporte / Viáticos",
  "Otros Gastos",
];

export default function PublicRendicionesPage() {
  const [funds, setFunds] = useState<FundOption[]>([]);
  const [portalLoading, setPortalLoading] = useState(true);
  const [portalLocked, setPortalLocked] = useState(false);
  const [portalToken, setPortalToken] = useState<string | null>(null);
  const [pinCode, setPinCode] = useState("");
  const [pinValue, setPinValue] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [workerRut, setWorkerRut] = useState("");
  const [fundId, setFundId] = useState("");
  const [docType, setDocType] = useState<"BOLETA" | "FACTURA" | "NC">("BOLETA");
  const [merchantRut, setMerchantRut] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [folio, setFolio] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [netAmount, setNetAmount] = useState<number | null>(null);
  const [taxAmount, setTaxAmount] = useState<number | null>(null);
  const [issueDate, setIssueDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [category, setCategory] = useState("Materiales de Obra");

  const [uploadedFile, setUploadedFile] = useState<UploadedReceipt | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    tone: "info" | "success" | "warn" | "error";
    text: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [doneMsg, setDoneMsg] = useState<{
    tone: "APPROVED" | "REVIEW" | "BLOCKED";
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      if (cardRef.current) {
        gsap.fromTo(
          cardRef.current,
          { y: 14, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.34,
            ease: "power2.out",
            clearProps: "transform,opacity",
          }
        );
      }
    });
    return () => media.revert();
  }, [portalLocked]);

  const loadPortalFunds = useCallback(
    async (opts?: { token?: string | null; fundCode?: string; pin?: string }) => {
      let res: Response;
      if (opts?.fundCode && opts?.pin) {
        res = await fetch("/api/portal/rendiciones", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "UNLOCK",
            fundCode: opts.fundCode,
            pin: opts.pin,
          }),
        });
      } else {
        const qs = new URLSearchParams();
        if (opts?.token) qs.set("token", opts.token);
        const query = qs.toString();
        res = await fetch(
          query ? `/api/portal/rendiciones?${query}` : "/api/portal/rendiciones"
        );
      }
      const d = await res.json();
      if (!res.ok) {
        setPortalLocked(true);
        setPortalLoading(false);
        if (opts?.pin) setPinError(d.error || "Código o PIN inválido.");
        return;
      }
      setPortalLocked(false);
      setPinError(null);
      if (d.workerRut) {
        setWorkerRut((prev) => prev || d.workerRut);
      }
      const list: FundOption[] = (d.funds ?? []).filter(
        (f: FundOption) => f.status === "OPEN"
      );
      setFunds(list);
      setFundId((prev) =>
        prev && list.some((f) => f.id === prev) ? prev : list[0]?.id ?? ""
      );
      setPortalLoading(false);
    },
    []
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tok = params.get("token");
    setPortalToken(tok);
    loadPortalFunds({ token: tok });
  }, [loadPortalFunds]);

  useEffect(() => {
    return () => {
      if (uploadedFile?.previewUrl) {
        URL.revokeObjectURL(uploadedFile.previewUrl);
      }
    };
  }, [uploadedFile?.previewUrl]);

  const processReceiptFile = useCallback(
    async (file: File) => {
      if (file.size > 10 * 1024 * 1024) {
        setUploadStatus({
          tone: "error",
          text: "El archivo supera el límite de 10 MB.",
        });
        return;
      }

      const isImage = file.type.startsWith("image/");
      const localPreviewUrl = isImage ? URL.createObjectURL(file) : null;

      setUploading(true);
      setDoneMsg(null);
      setUploadStatus({
        tone: "info",
        text: "Subiendo imagen y extrayendo datos automáticamente…",
      });

      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("extract", "true");
        if (portalToken) fd.append("token", portalToken);
        if (pinCode && pinValue) {
          fd.append("fundCode", pinCode);
          fd.append("pin", pinValue);
        }

        const res = await fetch("/api/uploads?extract=true", {
          method: "POST",
          body: fd,
        });
        const json = await res.json();

        if (!res.ok || !json.attachmentRef) {
          if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
          setUploadStatus({
            tone: "error",
            text: json.error || "No se pudo subir el archivo. Intenta nuevamente.",
          });
          return;
        }

        const extracted: ExtractedFields | null = json.extracted ?? null;

        setUploadedFile((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
          return {
            name: file.name || "boleta.jpg",
            size: file.size,
            attachmentRef: json.attachmentRef,
            mimeType: json.mimeType,
            imageHash: json.imageHash,
            previewUrl: localPreviewUrl,
            extracted,
          };
        });

        if (extracted) {
          let filledCount = 0;
          if (extracted.tipo_documento) setDocType(extracted.tipo_documento);
          if (extracted.rut_emisor) {
            setMerchantRut(extracted.rut_emisor);
            filledCount++;
          }
          if (extracted.razon_social) {
            setMerchantName(extracted.razon_social);
            filledCount++;
          }
          if (extracted.folio) {
            setFolio(String(extracted.folio));
            filledCount++;
          }
          if (extracted.monto_total && extracted.monto_total > 0) {
            setTotalAmount(String(extracted.monto_total));
            filledCount++;
          }
          setNetAmount(extracted.monto_neto ?? null);
          setTaxAmount(extracted.iva ?? null);

          if (extracted.fecha && /^\d{4}-\d{2}-\d{2}$/.test(extracted.fecha)) {
            setIssueDate(extracted.fecha);
            filledCount++;
          }
          if (
            extracted.categoria_sugerida &&
            VALID_CATEGORIES.includes(extracted.categoria_sugerida)
          ) {
            setCategory(extracted.categoria_sugerida);
          }

          if (filledCount > 0) {
            setUploadStatus({
              tone: "success",
              text: `Datos leídos automáticamente (${filledCount} campos). Revisa y envía tu rendición.`,
            });
          } else {
            setUploadStatus({
              tone: "warn",
              text: "Imagen adjuntada, pero no se distinguieron los campos. Complétalos manualmente.",
            });
          }
        } else {
          setUploadStatus({
            tone: "warn",
            text:
              json.extractionError ||
              "Imagen adjuntada. Completa los campos manualmente para enviar.",
          });
        }
      } catch {
        if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
        setUploadStatus({
          tone: "error",
          text: "Error de conexión al procesar el archivo.",
        });
      } finally {
        setUploading(false);
      }
    },
    [portalToken, pinCode, pinValue]
  );

  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/") || item.type === "application/pdf") {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processReceiptFile(file);
            break;
          }
        }
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [processReceiptFile]);

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void processReceiptFile(file);
    e.target.value = "";
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processReceiptFile(file);
  }

  function clearUploadedFile() {
    if (uploadedFile?.previewUrl) {
      URL.revokeObjectURL(uploadedFile.previewUrl);
    }
    setUploadedFile(null);
    setUploadStatus(null);
    setNetAmount(null);
    setTaxAmount(null);
  }

  const workerCheck = workerRut.trim()
    ? validateRutMod11(workerRut)
    : { valid: false, formatted: "" };
  const merchantCheck = merchantRut.trim()
    ? validateRutMod11(merchantRut)
    : { valid: false, formatted: "" };

  const canSubmit =
    workerCheck.valid &&
    merchantCheck.valid &&
    Number(totalAmount) > 0 &&
    Boolean(fundId) &&
    !uploading &&
    !submitting;

  const selectedFund = funds.find((f) => f.id === fundId) ?? null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setDoneMsg(null);
    try {
      const parsedTotal = Number(totalAmount);
      const res = await fetch("/api/portal/rendiciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: portalToken ?? undefined,
          fundCode: pinCode || undefined,
          pin: pinValue || undefined,
          workerRut: workerCheck.formatted,
          docType,
          rut: merchantCheck.formatted,
          supplierName: merchantName,
          folio: folio || undefined,
          issueDate,
          netAmount:
            netAmount != null && taxAmount != null && netAmount + taxAmount === parsedTotal
              ? netAmount
              : undefined,
          taxAmount:
            netAmount != null && taxAmount != null && netAmount + taxAmount === parsedTotal
              ? taxAmount
              : undefined,
          totalAmount: parsedTotal,
          category,
          fundId,
          attachmentRef: uploadedFile?.attachmentRef ?? null,
          mimeType: uploadedFile?.mimeType ?? null,
          imageHash: uploadedFile?.imageHash ?? null,
          extractedFields: uploadedFile?.extracted ?? null,
        }),
      });
      const json = await res.json();
      const doc = json.document;
      const reviewerTrace = doc?.traces?.find(
        (t: { agentName: string; summary: string }) => t.agentName === "REVIEWER"
      );
      if (doc?.duplicateStatus && doc.duplicateStatus !== "NONE") {
        setDoneMsg({
          tone: "BLOCKED",
          text: `Atención: esta boleta parece duplicada y quedó retenida para revisión del administrador.`,
        });
      } else if (doc?.status === "BLOCKED") {
        setDoneMsg({
          tone: "BLOCKED",
          text: `Rendición bloqueada por política: ${
            reviewerTrace?.summary ?? "Revisar con administración."
          }`,
        });
      } else if (doc?.status === "REVIEW") {
        setDoneMsg({
          tone: "REVIEW",
          text: `Rendición enviada a revisión (${formatCLP(parsedTotal)}): ${
            reviewerTrace?.summary ?? "Requiere aprobación de jefatura."
          }`,
        });
      } else {
        setDoneMsg({
          tone: "APPROVED",
          text: `Rendición aprobada y descontada del fondo por ${formatCLP(parsedTotal)}.`,
        });
      }
      setDocType("BOLETA");
      setFolio("");
      setTotalAmount("");
      setNetAmount(null);
      setTaxAmount(null);
      setMerchantRut("");
      setMerchantName("");
      clearUploadedFile();
      await loadPortalFunds({
        token: portalToken,
        fundCode: pinValue ? pinCode : undefined,
        pin: pinValue || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (portalLoading) {
    return (
      <div className="portal-page">
        <div
          className="muted"
          style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}
        >
          <Loader2 size={16} className="spin" />
          Verificando acceso al portal…
        </div>
      </div>
    );
  }

  if (portalLocked) {
    return (
      <div className="portal-page">
        <div className="portal-wrap" ref={cardRef} style={{ width: "min(410px, 100%)" }}>
          <div className="portal-header">
            <div>
              <Brand compact />
              <p className="muted" style={{ marginTop: 4 }}>
                Portal seguro de rendiciones · acceso con PIN
              </p>
            </div>
            <Link href="/login" className="text-link">
              Iniciar sesión
            </Link>
          </div>

          <div className="panel portal-card">
            <div>
              <h1 style={{ fontSize: 20, letterSpacing: "-0.04em", fontWeight: 580 }}>
                Ingresar a tu fondo por rendir
              </h1>
              <p className="muted" style={{ marginTop: 4 }}>
                Ingresa el código de tu fondo y su PIN de acceso.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadPortalFunds({ fundCode: pinCode, pin: pinValue });
              }}
              className="stack"
            >
              <label className="field">
                Código de Fondo
                <input
                  required
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="#ObraNorte"
                />
              </label>
              <label className="field">
                PIN de acceso
                <input
                  required
                  type="password"
                  value={pinValue}
                  onChange={(e) => setPinValue(e.target.value)}
                  placeholder="Ej. 1234"
                  className="tabular-nums"
                />
              </label>
              {pinError && (
                <div className="alert-danger" role="alert">
                  {pinError}
                </div>
              )}
              <button type="submit" className="btn btn-dark" style={{ width: "100%" }}>
                Validar y rendir boleta
              </button>
            </form>

            <div
              className="muted"
              style={{
                textAlign: "center",
                paddingTop: 12,
                borderTop: "1px solid var(--line)",
                fontSize: 11.5,
              }}
            >
              ¿No recuerdas tu PIN? Solicítalo a Tesorería o ingresa desde el enlace
              enviado a tu WhatsApp.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="portal-page">
      <div className="portal-wrap" ref={cardRef}>
        <div className="portal-header">
          <div>
            <Brand compact />
            <p className="muted" style={{ marginTop: 4 }}>
              Portal de rendiciones · lectura automática de boletas
            </p>
          </div>
          <Link href="/payables" className="text-link">
            <ArrowLeft size={14} /> Volver a Kairo
          </Link>
        </div>

        <div className="panel portal-card">
          <div>
            <h1 style={{ fontSize: 22, letterSpacing: "-0.04em", fontWeight: 580 }}>
              Rendir boleta o gasto
            </h1>
            <p className="muted" style={{ marginTop: 4 }}>
              Sube o pega la foto de tu boleta y completaremos los datos automáticamente,
              igual que por WhatsApp.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="stack">
            <label className="field">
              Tu RUT (Colaborador)
              <input
                required
                placeholder="Ej: 19.944.403-4"
                value={workerRut}
                onChange={(e) => setWorkerRut(e.target.value)}
                className={
                  "tabular-nums " +
                  (!workerRut
                    ? ""
                    : workerCheck.valid
                    ? "input-valid"
                    : "input-invalid")
                }
              />
              {workerRut && (
                <span
                  className={
                    "rut-feedback " + (workerCheck.valid ? "valid" : "invalid")
                  }
                >
                  {workerCheck.valid ? (
                    <>
                      <CheckCircle2 size={13} /> RUT válido ({workerCheck.formatted})
                    </>
                  ) : (
                    <>
                      <AlertCircle size={13} />{" "}
                      {workerCheck.reason ?? "RUT inválido"}
                    </>
                  )}
                </span>
              )}
            </label>

            <label className="field">
              Fondo por rendir
              {funds.length === 0 ? (
                <div className="alert">
                  No hay fondos por rendir abiertos en este momento. Solicita a Finanzas que
                  asigne uno.
                </div>
              ) : (
                <select value={fundId} onChange={(e) => setFundId(e.target.value)}>
                  {funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.code} — {f.name} (Disp.{" "}
                      {formatCLP(f.budgetAmount - f.spentAmount)})
                    </option>
                  ))}
                </select>
              )}
              {selectedFund?.ownerName && (
                <small className="muted" style={{ fontWeight: 400 }}>
                  Responsable del fondo: <strong>{selectedFund.ownerName}</strong>
                </small>
              )}
            </label>

            {/* Subida inteligente de imagen / foto / PDF */}
            <div className="field">
              <div className="alert-row">
                <span>Foto o PDF de la boleta</span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    color: "#217654",
                    fontWeight: 560,
                  }}
                >
                  <Sparkles size={12} /> Lectura automática
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                onChange={handleFileInputChange}
                hidden
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileInputChange}
                hidden
              />

              {!uploadedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={"ap-drop" + (isDragging ? " dragging" : "")}
                  style={{ minHeight: 116 }}
                >
                  {uploading ? (
                    <>
                      <Loader2 size={20} className="spin" />
                      <strong>Leyendo boleta automáticamente…</strong>
                      <span>Extrayendo RUT, comercio, folio y monto</span>
                    </>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        Arrastra una imagen, pégala con <code>Ctrl+V</code> o elige:
                      </span>
                      <div className="inline-actions" style={{ justifyContent: "center" }}>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="btn btn-secondary btn-sm"
                        >
                          <Upload size={13} />
                          Subir imagen / PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="btn btn-emerald btn-sm"
                        >
                          <Camera size={13} />
                          Tomar foto
                        </button>
                      </div>
                      <span>JPG, PNG, WebP, HEIC o PDF · máx. 10 MB</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="ap-file-head" style={{ alignItems: "flex-start" }}>
                  {uploadedFile.previewUrl ? (
                    <span className="receipt-thumb" style={{ width: 58, height: 58 }}>
                      <img
                        src={uploadedFile.previewUrl}
                        alt="Vista previa de boleta"
                      />
                    </span>
                  ) : (
                    <span className="receipt-thumb" style={{ width: 58, height: 58 }}>
                      <FileText size={22} />
                    </span>
                  )}
                  <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
                    <strong style={{ fontSize: 12.5 }}>{uploadedFile.name}</strong>
                    <small className="muted">
                      {Math.max(1, Math.round(uploadedFile.size / 1024))} KB ·{" "}
                      {uploadedFile.mimeType.split("/")[1]?.toUpperCase() || "ARCHIVO"}
                    </small>
                    {uploadedFile.extracted?.tiene_timbre_sii && (
                      <span
                        className="plain-pill success-pill"
                        style={{ width: "fit-content" }}
                      >
                        <ShieldCheck size={12} /> Timbre SII detectado
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-link"
                      style={{ marginLeft: 0 }}
                    >
                      Cambiar imagen
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={clearUploadedFile}
                    className="icon-button"
                    aria-label="Quitar archivo"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              {uploadStatus && (
                <div
                  className={
                    uploadStatus.tone === "success"
                      ? "alert-success"
                      : uploadStatus.tone === "error"
                      ? "alert-danger"
                      : uploadStatus.tone === "warn"
                      ? "alert"
                      : "alert-info"
                  }
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    {uploadStatus.tone === "success" && <CheckCircle2 size={15} />}
                    {(uploadStatus.tone === "warn" || uploadStatus.tone === "error") && (
                      <AlertCircle size={15} />
                    )}
                    {uploadStatus.tone === "info" && (
                      <Loader2 size={15} className="spin" />
                    )}
                    <span>{uploadStatus.text}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="field-grid">
              <label className="field">
                RUT Comercio *
                <input
                  required
                  placeholder="Ej: 96.792.430-K"
                  value={merchantRut}
                  onChange={(e) => setMerchantRut(e.target.value)}
                  className={
                    "tabular-nums " +
                    (!merchantRut
                      ? ""
                      : merchantCheck.valid
                      ? "input-valid"
                      : "input-invalid")
                  }
                />
              </label>
              <label className="field">
                Comercio / Local *
                <input
                  required
                  placeholder="Ej: Sodimac S.A."
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                />
              </label>
            </div>

            <div className="field-grid">
              <label className="field">
                N° Boleta / Folio
                <input
                  placeholder="Ej: 88121"
                  value={folio}
                  onChange={(e) => setFolio(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Monto Total (CLP) *
                <input
                  required
                  type="number"
                  placeholder="Ej: 28500"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>

            {category === "Alimentación" && Number(totalAmount) > 35000 && (
              <div className="alert">
                Este gasto en <strong>Alimentación</strong> supera el tope de aprobación
                automática ({formatCLP(35000)}). Puedes enviarlo igual, pero pasará a
                revisión de jefatura.
              </div>
            )}

            <div className="field-grid">
              <label className="field">
                Categoría
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {VALID_CATEGORIES.map((cat) => (
                    <option key={cat}>{cat}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Fecha de boleta
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>

            <button
              disabled={!canSubmit}
              type="submit"
              className="btn btn-dark"
              style={{ width: "100%" }}
            >
              <Receipt size={15} />
              {submitting ? "Enviando rendición…" : "Enviar rendición"}
            </button>
          </form>

          {doneMsg && (
            <div
              className={
                doneMsg.tone === "APPROVED"
                  ? "alert-success"
                  : doneMsg.tone === "REVIEW"
                  ? "alert"
                  : "alert-danger"
              }
            >
              {doneMsg.tone === "APPROVED" && <CheckCircle2 size={16} />}
              <span>{doneMsg.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
