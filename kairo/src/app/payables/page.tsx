"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpFromLine,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Lock,
  MessageSquare,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Unlock,
  Upload,
  Wallet,
} from "lucide-react";
import { formatCLP, formatDateCL, formatDuplicateLabel, safeJsonParse } from "@/lib/format";
import { copyToClipboard } from "@/lib/clipboard";
import { validateRutMod11 } from "@/lib/deterministic";
import { useKairo } from "@/components/KairoContext";
import { Modal, PageHeading, RiskBadge, StatusBadge } from "@/components/KairoUi";
import {
  DocumentDetailDrawer,
  type DrawerDocument,
} from "@/components/DocumentDetailDrawer";

interface FundItem {
  id: string;
  name: string;
  code: string;
  ownerName: string;
  ownerRut?: string | null;
  budgetAmount: number;
  spentAmount: number;
  status: string;
  closingDate: string | null;
  accessPin?: string;
  portalUrl?: string;
  documents: DrawerDocument[];
}

interface PayrollPreview {
  filename: string;
  delimiter: ";" | ",";
  headers: string[];
  rows: Array<Array<string | number>>;
  missingBankSuppliers: string[];
  totalAmount: number;
  count: number;
}

interface CaptureItem {
  id: string;
  provider: string;
  sourceMessageId: string;
  mimeType: string;
  attachmentRef: string | null;
  status: string;
  extractedFields: string | null;
  createdAt: string;
  document: {
    id: string;
    folio: string | null;
    totalAmount: number;
    status: string;
    counterparty: { name: string; rut: string };
  } | null;
}

export default function PayablesPage() {
  const { refreshKey, triggerRefresh, notify } = useKairo();

  const [tab, setTab] = useState<"AP" | "FUNDS" | "WHATSAPP">("AP");
  const [documents, setDocuments] = useState<DrawerDocument[]>([]);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [copiedFundId, setCopiedFundId] = useState<string | null>(null);
  const [expandedFunds, setExpandedFunds] = useState<Record<string, boolean>>({});
  const [funds, setFunds] = useState<FundItem[]>([]);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DrawerDocument | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [payrollBank, setPayrollBank] = useState("banco_estado");
  const [payrollDelimiter, setPayrollDelimiter] = useState<";" | ",">(";");
  const [payrollRutFormat, setPayrollRutFormat] = useState<"clean" | "formatted">("clean");
  const [payerAccount, setPayerAccount] = useState("00-76842190-01");
  const [ocThresholdClp, setOcThresholdClp] = useState(2500000);
  const [showPayrollModal, setShowPayrollModal] = useState(false);
  const [payrollTargetIds, setPayrollTargetIds] = useState<string[] | undefined>(undefined);
  const [payrollPreview, setPayrollPreview] = useState<PayrollPreview | null>(null);
  const [payrollError, setPayrollError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);

  // Payku Wallet & Payout state
  const [paykuWallet, setPaykuWallet] = useState<{
    walletId: string | null;
    amountAvailable: number;
    currency: string;
  } | null>(null);
  const [showPaykuPayoutModal, setShowPaykuPayoutModal] = useState(false);
  const [paykuTargetIds, setPaykuTargetIds] = useState<string[]>([]);
  const [paykuExecuting, setPaykuExecuting] = useState(false);
  const [paykuSyncing, setPaykuSyncing] = useState(false);
  const [paykuToast, setPaykuToast] = useState<string | null>(null);
  const [paykuPayoutResults, setPaykuPayoutResults] = useState<Array<{
    documentId: string;
    folio: string | null;
    supplier: string;
    beneficiary: string;
    amount: number;
    ok: boolean;
    orderId?: string;
    paykuId?: string;
    error?: string;
  }> | null>(null);

  // Modal crear/asignar nuevo Fondo por Rendir
  const [showNewFundModal, setShowNewFundModal] = useState(false);
  const [fundName, setFundName] = useState("");
  const [fundCode, setFundCode] = useState("");
  const [fundOwner, setFundOwner] = useState("");
  const [fundOwnerRut, setFundOwnerRut] = useState("");
  const [fundBudget, setFundBudget] = useState("");
  const [fundClosingDate, setFundClosingDate] = useState("");
  const [fundError, setFundError] = useState<string | null>(null);

  // Formulario nueva factura web
  const [docType, setDocType] = useState("FACTURA");
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rut, setRut] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [folio, setFolio] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [category, setCategory] = useState("Servicios TI");
  const [purchaseOrderNumber, setPurchaseOrderNumber] = useState("");
  const [isFactoringCeded, setIsFactoringCeded] = useState(false);
  const [factoringEntity, setFactoringEntity] = useState("");
  const [factoringRut, setFactoringRut] = useState("");
  const [runLiveCroma, setRunLiveCroma] = useState(true);
  const [uploadedFile, setUploadedFile] = useState<{
    name: string;
    attachmentRef: string;
    mimeType: string;
    imageHash: string;
  } | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadOcrNote, setUploadOcrNote] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modal completar captura incompleta de WhatsApp
  const [completingCapture, setCompletingCapture] = useState<CaptureItem | null>(null);
  const [capRut, setCapRut] = useState("");
  const [capName, setCapName] = useState("");
  const [capDocType, setCapDocType] = useState("BOLETA");
  const [capFolio, setCapFolio] = useState("");
  const [capTotal, setCapTotal] = useState("");
  const [capCategory, setCapCategory] = useState("General");
  const [capError, setCapError] = useState<string | null>(null);

  const batchBarRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/documents", { cache: "no-store" });
    let role: string | null = null;
    if (res.ok) {
      const data = await res.json();
      setDocuments(data.documents ?? []);
      setFunds(data.funds ?? []);
      setCaptures(data.captures ?? []);
      if (data.userRole) {
        role = data.userRole;
        setUserRole(data.userRole);
      }
    }
    if (role !== "SUBMITTER") {
      const walletRes = await fetch("/api/payku/wallet", { cache: "no-store" }).catch(() => null);
      if (walletRes && walletRes.ok) {
        const w = await walletRes.json();
        if (w.wallet) setPaykuWallet(w.wallet);
      }
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get("tab");
    if (initialTab === "AP" || initialTab === "FUNDS" || initialTab === "WHATSAPP") {
      setTab(initialTab);
    }
    if (params.get("new") === "1" || params.get("action") === "upload") {
      setShowNewModal(true);
    }
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.settings) return;
        if (d.settings.defaultPayrollBank) setPayrollBank(d.settings.defaultPayrollBank);
        if (d.settings.payerAccountNumber) setPayerAccount(d.settings.payerAccountNumber);
        if (typeof d.settings.ocThresholdClp === "number") {
          setOcThresholdClp(d.settings.ocThresholdClp);
        }
        if (d.settings.payrollDelimiter === "," || d.settings.payrollDelimiter === ";") {
          setPayrollDelimiter(d.settings.payrollDelimiter);
        }
        if (
          d.settings.payrollRutFormat === "formatted" ||
          d.settings.payrollRutFormat === "clean"
        ) {
          setPayrollRutFormat(d.settings.payrollRutFormat);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!selectedIds.length || !batchBarRef.current) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        batchBarRef.current,
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.24, ease: "power2.out" }
      );
    });
    return () => media.revert();
  }, [selectedIds.length > 0]);

  // Live preview when payroll modal is open
  useEffect(() => {
    if (!showPayrollModal) return;
    let cancelled = false;
    setLoadingPreview(true);
    setPayrollError(null);
    fetch("/api/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bank: payrollBank,
        ids: payrollTargetIds,
        delimiter: payrollDelimiter,
        rutFormat: payrollRutFormat,
        payerAccount,
        preview: true,
      }),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!cancelled) {
          if (!r.ok) {
            setPayrollPreview(null);
            setPayrollError(
              data?.error || "No se pudo generar la vista previa de la nómina."
            );
          } else {
            setPayrollPreview(data);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPayrollPreview(null);
          setPayrollError("Error de conexión al generar la vista previa.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    showPayrollModal,
    payrollBank,
    payrollTargetIds,
    payrollDelimiter,
    payrollRutFormat,
    payerAccount,
  ]);

  const apDocs = documents.filter((d) => d.direction === "AP");
  const filteredAp = apDocs.filter((d) => {
    const matchesStatus = statusFilter === "all" || d.status === statusFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      `${d.counterparty.name} ${d.counterparty.rut} ${d.folio ?? ""} ${d.category ?? ""}`
        .toLowerCase()
        .includes(q);
    return matchesStatus && matchesQuery;
  });

  const approvedApCount = apDocs.filter(
    (d) => d.status === "APPROVED" && d.duplicateStatus === "NONE"
  ).length;
  const selectedApDocs = apDocs.filter((d) => selectedIds.includes(d.id));
  const selectedTotalClp = selectedApDocs.reduce((acc, d) => acc + d.totalAmount, 0);
  const allApSelected =
    filteredAp.length > 0 && filteredAp.every((d) => selectedIds.includes(d.id));

  const rutValidation = rut.trim()
    ? validateRutMod11(rut)
    : { valid: false, formatted: "" };
  const capRutValidation = capRut.trim()
    ? validateRutMod11(capRut)
    : { valid: false, formatted: "" };

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allApSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAp.map((d) => d.id));
    }
  }

  function openPayrollModal(ids?: string[]) {
    setPayrollTargetIds(ids && ids.length > 0 ? ids : undefined);
    setShowPayrollModal(true);
  }

  function openPaykuPayoutModal(ids?: string[]) {
    const eligible = (ids && ids.length > 0
      ? documents.filter(
          (d) =>
            d.direction === "AP" &&
            ids.includes(d.id) &&
            d.duplicateStatus === "NONE" &&
            (d.status === "APPROVED" || d.status === "SCHEDULED")
        )
      : documents.filter(
          (d) =>
            d.direction === "AP" &&
            d.duplicateStatus === "NONE" &&
            d.status === "APPROVED"
        )
    ).map((d) => d.id);

    setPaykuTargetIds(eligible);
    setPaykuPayoutResults(null);
    setShowPaykuPayoutModal(true);
  }

  async function handleExecutePaykuPayout() {
    if (paykuTargetIds.length === 0) return;
    setPaykuExecuting(true);
    try {
      const res = await fetch("/api/payku/payout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentIds: paykuTargetIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || "No se pudo ejecutar el pago en Payku.";
        setPaykuToast(msg);
        notify(msg);
        setTimeout(() => setPaykuToast(null), 5000);
        return;
      }
      setPaykuPayoutResults(data.results ?? []);
      const msg = `Payku Wallet: ${data.succeeded} pago(s) enviado(s)${
        data.failed > 0 ? `, ${data.failed} con error` : ""
      }.`;
      setPaykuToast(msg);
      notify(msg);
      setTimeout(() => setPaykuToast(null), 6000);
      setSelectedIds([]);
      triggerRefresh();
      await load();
    } finally {
      setPaykuExecuting(false);
    }
  }

  async function handleSyncPaykuPayouts() {
    setPaykuSyncing(true);
    try {
      const res = await fetch("/api/payku/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok) {
        const msg =
          data.settled > 0
            ? `¡${data.settled} pago(s) Payku liquidado(s), conciliado(s) y contabilizado(s)!`
            : `Sincronización Payku: ${data.checked} operación(es) revisadas.`;
        setPaykuToast(msg);
        notify(msg);
        setTimeout(() => setPaykuToast(null), 5000);
        triggerRefresh();
        await load();
      }
    } finally {
      setPaykuSyncing(false);
    }
  }

  async function handleConfirmDownloadPayroll() {
    setSubmitting(true);
    setPayrollError(null);
    try {
      const res = await fetch("/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bank: payrollBank,
          ids: payrollTargetIds,
          delimiter: payrollDelimiter,
          rutFormat: payrollRutFormat,
          payerAccount,
          markScheduled: true,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        setPayrollError(
          errJson?.error ||
            "No se pudo exportar la nómina. Revisa los datos bancarios de los beneficiarios."
        );
        return;
      }
      const blob = await res.blob();
      const filename =
        res.headers.get("X-Payroll-Filename") ||
        `nomina-${payrollBank}-${new Date().toISOString().slice(0, 10)}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setShowPayrollModal(false);
      setSelectedIds([]);
      notify(`Nómina ${filename} descargada y facturas marcadas En nómina`);
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateFund(e: React.FormEvent) {
    e.preventDefault();
    setFundError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/funds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: fundName,
          code: fundCode,
          ownerName: fundOwner,
          ownerRut: fundOwnerRut,
          budgetAmount: Number(fundBudget),
          closingDate: fundClosingDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFundError(json.error || "No se pudo crear el fondo.");
        return;
      }
      setShowNewFundModal(false);
      setFundName("");
      setFundCode("");
      setFundOwner("");
      setFundOwnerRut("");
      setFundBudget("");
      setFundClosingDate("");
      notify("Fondo por rendir creado y asignado");
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleFundStatus(fund: FundItem) {
    setSubmitting(true);
    try {
      await fetch(`/api/funds/${fund.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: fund.status === "OPEN" ? "CLOSED" : "OPEN",
        }),
      });
      notify(fund.status === "OPEN" ? "Fondo cerrado y liquidado" : "Fondo reabierto");
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setUploadOcrNote(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("extract", "true");
      const res = await fetch("/api/uploads?extract=true", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok || !json.attachmentRef) {
        setUploadOcrNote(json.error || "No se pudo subir el archivo.");
        return;
      }
      setUploadedFile({
        name: file.name,
        attachmentRef: json.attachmentRef,
        mimeType: json.mimeType,
        imageHash: json.imageHash,
      });

      const ext = json.extracted as {
        tipo_documento?: string | null;
        rut_emisor?: string | null;
        razon_social?: string | null;
        folio?: string | number | null;
        monto_total?: number | null;
        fecha?: string | null;
        categoria_sugerida?: string | null;
      } | null;

      if (ext) {
        let filled = 0;
        if (ext.tipo_documento === "FACTURA" || ext.tipo_documento === "BOLETA" || ext.tipo_documento === "NC") {
          setDocType(ext.tipo_documento);
          filled++;
        }
        if (ext.rut_emisor) {
          setRut(ext.rut_emisor);
          filled++;
        }
        if (ext.razon_social) {
          setSupplierName(ext.razon_social);
          filled++;
        }
        if (ext.folio) {
          setFolio(String(ext.folio));
          filled++;
        }
        if (ext.monto_total && ext.monto_total > 0) {
          setTotalAmount(String(Math.round(ext.monto_total)));
          filled++;
        }
        if (ext.fecha && /^\d{4}-\d{2}-\d{2}$/.test(ext.fecha)) {
          setIssueDate(ext.fecha);
          filled++;
        }
        if (ext.categoria_sugerida) {
          setCategory(ext.categoria_sugerida);
        }
        setUploadOcrNote(
          filled > 0
            ? `Datos leídos automáticamente (${filled} campos). Revisa antes de guardar.`
            : "Archivo adjunto. Completa los campos manualmente."
        );
      } else {
        setUploadOcrNote("Archivo adjunto. Completa o revisa los campos manualmente.");
      }
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleBatchApprove() {
    setSubmitting(true);
    try {
      await Promise.all(
        selectedIds.map((id) =>
          fetch(`/api/documents/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "APPROVED",
              auditReason: "Aprobación en lote desde Facturas",
            }),
          })
        )
      );
      notify(`${selectedIds.length} facturas aprobadas en lote`);
      setSelectedIds([]);
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!rutValidation.valid) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "AP",
          source: "WEB_UPLOAD",
          docType,
          issueDate,
          rut: rutValidation.formatted,
          supplierName,
          folio,
          totalAmount: Number(totalAmount),
          category,
          purchaseOrderNumber: purchaseOrderNumber.trim() || null,
          isFactoringCeded,
          factoringEntity: isFactoringCeded ? factoringEntity.trim() || "Factoring S.A." : null,
          factoringRut: isFactoringCeded ? factoringRut.trim() || null : null,
          attachmentRef: uploadedFile?.attachmentRef ?? null,
          mimeType: uploadedFile?.mimeType ?? null,
          imageHash: uploadedFile?.imageHash ?? null,
          runLiveCroma,
        }),
      });
      if (res.ok) {
        notify("Documento auditado y registrado");
      }
      setShowNewModal(false);
      setRut("");
      setSupplierName("");
      setFolio("");
      setTotalAmount("");
      setPurchaseOrderNumber("");
      setIsFactoringCeded(false);
      setFactoringEntity("");
      setFactoringRut("");
      setUploadedFile(null);
      setUploadOcrNote(null);
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteCapture(e: React.FormEvent) {
    e.preventDefault();
    if (!completingCapture) return;
    setCapError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/captures/${completingCapture.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rut: capRut,
          supplierName: capName,
          docType: capDocType,
          folio: capFolio,
          totalAmount: Number(capTotal),
          category: capCategory,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCapError(json.error || "No se pudo guardar el documento.");
        return;
      }
      setCompletingCapture(null);
      setCapRut("");
      setCapName("");
      setCapFolio("");
      setCapTotal("");
      notify("Captura WhatsApp completada y vinculada");
      triggerRefresh();
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Facturas y gastos"
        description="Cuentas por pagar, control de factoring, fondos por rendir y recepción por WhatsApp."
        action={
          <>
            {(userRole === "ADMIN" || userRole === "TREASURER") && (
              <button
                type="button"
                disabled={approvedApCount === 0}
                onClick={() =>
                  openPayrollModal(selectedIds.length > 0 ? selectedIds : undefined)
                }
                className="btn btn-secondary"
              >
                <Download size={14} />
                Exportar nómina ({selectedIds.length > 0 ? selectedIds.length : approvedApCount})
              </button>
            )}
            <button className="btn btn-dark" onClick={() => setShowNewModal(true)}>
              <ArrowUpFromLine size={15} />
              Ingresar factura
            </button>
          </>
        }
      />

      {/* Payku Wallet Contextual Bar (solo en pestaña AP o cuando hay notificación Payku) */}
      {(tab === "AP" || paykuToast) && (paykuWallet || paykuToast) && (
        <div className="payku-bar">
          <div className="payku-bar-left">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Wallet size={15} color="#2656d9" />
              <strong>Payku Wallet</strong>
            </span>
            {paykuWallet && (
              <span className="tabular-nums">
                Disponible: <strong>{formatCLP(paykuWallet.amountAvailable)}</strong>
              </span>
            )}
            {paykuToast && (
              <span style={{ color: "#1f6448", fontWeight: 550 }}>{paykuToast}</span>
            )}
          </div>
          <div className="inline-actions">
            <button
              type="button"
              onClick={handleSyncPaykuPayouts}
              disabled={paykuSyncing}
              className="btn btn-ghost"
            >
              <RefreshCw size={13} className={paykuSyncing ? "spin" : ""} />
              Sincronizar
            </button>
            {(userRole === "ADMIN" || userRole === "TREASURER") && (
              <button
                type="button"
                disabled={approvedApCount === 0}
                onClick={() =>
                  openPaykuPayoutModal(selectedIds.length > 0 ? selectedIds : undefined)
                }
                className="btn btn-primary btn-sm"
              >
                <Send size={13} />
                Pagar con Payku ({selectedIds.length > 0 ? selectedIds.length : approvedApCount})
              </button>
            )}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="tabs">
          <button
            className={"tab" + (tab === "AP" ? " active" : "")}
            onClick={() => setTab("AP")}
          >
            <FileText size={13} style={{ marginRight: 5 }} />
            Facturas proveedores ({apDocs.length})
          </button>
          <button
            className={"tab" + (tab === "FUNDS" ? " active" : "")}
            onClick={() => setTab("FUNDS")}
          >
            <FolderOpen size={13} style={{ marginRight: 5 }} />
            Fondos por rendir ({funds.length})
          </button>
          <button
            className={"tab" + (tab === "WHATSAPP" ? " active" : "")}
            onClick={() => setTab("WHATSAPP")}
          >
            <MessageSquare size={13} style={{ marginRight: 5 }} />
            Recibidos por WhatsApp ({captures.length})
          </button>
        </div>

        {/* TAB 1: Facturas Proveedores */}
        {tab === "AP" && (
          <>
            <div className="toolbar">
              <label className="search-box">
                <Search size={16} />
                <input
                  placeholder="Buscar proveedor, RUT o folio"
                  aria-label="Buscar proveedor, RUT o folio"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="inline-actions">
                <select
                  aria-label="Filtrar por estado"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">Todos los estados</option>
                  <option value="APPROVED">Aprobadas</option>
                  <option value="SCHEDULED">En nómina</option>
                  <option value="REVIEW">Por revisar</option>
                  <option value="BLOCKED">Bloqueadas</option>
                  <option value="PAID">Pagadas</option>
                  <option value="PENDING">Pendientes</option>
                  <option value="REJECTED">Rechazadas</option>
                </select>
              </div>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todas las facturas"
                        checked={allApSelected}
                        onChange={toggleSelectAll}
                      />
                    </th>
                    <th>Proveedor</th>
                    <th>Documento</th>
                    <th>Antecedentes</th>
                    <th>Estado</th>
                    <th className="num">Total CLP</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredAp.map((doc) => (
                    <tr key={doc.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar factura ${doc.folio ?? doc.id}`}
                          checked={selectedIds.includes(doc.id)}
                          onChange={() => toggleSelect(doc.id)}
                        />
                      </td>
                      <td>
                        <button
                          className="row-button"
                          onClick={() => setSelectedDoc(doc)}
                        >
                          {doc.counterparty.name}
                          <small className="tabular-nums">
                            {doc.counterparty.rut}
                          </small>
                        </button>
                      </td>
                      <td>
                        <strong className="tabular-nums">
                          {doc.docType} #{doc.folio ?? "S/N"}
                        </strong>
                        <small className="secondary-line">
                          {formatDateCL(doc.issueDate)} · {doc.category ?? "General"}
                        </small>
                        {doc.isFactoringCeded && (
                          <div className="micro-tag micro-tag-danger">
                            <ShieldAlert size={11} />
                            Ley 19.983 → {doc.factoringEntity}
                          </div>
                        )}
                        {doc.duplicateStatus !== "NONE" && (
                          <div className="micro-tag micro-tag-danger">
                            {formatDuplicateLabel(doc.duplicateStatus)}
                          </div>
                        )}
                      </td>
                      <td>
                        <RiskBadge level={doc.counterparty.cromaRiskLevel} />
                      </td>
                      <td>
                        <StatusBadge status={doc.status} />
                      </td>
                      <td className="num">
                        <strong>{formatCLP(doc.totalAmount)}</strong>
                      </td>
                      <td>
                        <button
                          className="icon-button"
                          aria-label={`Abrir documento ${doc.folio ?? ""}`}
                          onClick={() => setSelectedDoc(doc)}
                        >
                          <ChevronRight size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!filteredAp.length && (
              <p className="empty">
                Sin facturas que coincidan con estos filtros.
              </p>
            )}
          </>
        )}

        {/* TAB 2: Fondos por Rendir */}
        {tab === "FUNDS" && (
          <div className="card-padded">
            <div className="alert-row" style={{ flexWrap: "wrap" }}>
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 580 }}>
                  Fondos por rendir (Caja chica y anticipos)
                </h3>
                <p className="muted" style={{ marginTop: 3 }}>
                  Finanzas asigna un presupuesto a un responsable. Cada boleta aprobada
                  desde{" "}
                  <Link href="/rendiciones" className="text-link">
                    Portal rendiciones
                  </Link>{" "}
                  o WhatsApp descuenta automáticamente del disponible hasta cerrar el fondo.
                </p>
              </div>
              <button
                className="btn btn-dark"
                onClick={() => {
                  setFundError(null);
                  setShowNewFundModal(true);
                }}
              >
                <Plus size={15} />
                Asignar fondo
              </button>
            </div>

            <div className="two-col-grid">
              {funds.map((fund) => {
                const pct = Math.min(
                  100,
                  Math.round((fund.spentAmount / Math.max(1, fund.budgetAmount)) * 100)
                );
                const remaining = fund.budgetAmount - fund.spentAmount;
                const isClosed = fund.status === "CLOSED";
                return (
                  <article
                    key={fund.id}
                    className="panel card-padded"
                    style={{ background: isClosed ? "#f8f9fb" : "#fcfcfd" }}
                  >
                    <div className="sf-section-heading" style={{ alignItems: "flex-start" }}>
                      <div>
                        <div className="inline-actions" style={{ gap: 6 }}>
                          <span className="micro-tag-code">{fund.code}</span>
                          <StatusBadge status={isClosed ? "CLOSED" : "OPEN"} />
                        </div>
                        <h3 style={{ marginTop: 8, fontSize: 15.5, fontWeight: 580 }}>
                          {fund.name}
                        </h3>
                        <p className="muted" style={{ marginTop: 2 }}>
                          Responsable: {fund.ownerName}
                          {fund.ownerRut ? ` · ${fund.ownerRut}` : ""}
                        </p>
                        {fund.closingDate && (
                          <p className="muted tabular-nums" style={{ fontSize: 11 }}>
                            Cierre previsto: {formatDateCL(fund.closingDate)}
                          </p>
                        )}
                      </div>

                      <div className="inline-actions">
                        {fund.portalUrl && !isClosed && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboard(fund.portalUrl!);
                              if (ok) {
                                setCopiedFundId(fund.id);
                                notify("Enlace de rendiciones copiado");
                                setTimeout(() => setCopiedFundId(null), 2000);
                              } else {
                                notify("No se pudo copiar el enlace al portapapeles.");
                              }
                            }}
                            className="btn btn-secondary btn-sm"
                            title={`Copiar enlace seguro (PIN ${fund.accessPin ?? "—"})`}
                          >
                            <ExternalLink size={12} />
                            {copiedFundId === fund.id
                              ? "Link copiado"
                              : `Link${fund.accessPin ? ` · PIN ${fund.accessPin}` : ""}`}
                          </button>
                        )}
                        {userRole !== "SUBMITTER" && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleToggleFundStatus(fund)}
                            className="btn btn-secondary btn-sm"
                          >
                            {isClosed ? (
                              <>
                                <Unlock size={12} /> Reabrir
                              </>
                            ) : (
                              <>
                                <Lock size={12} /> Cerrar
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 12,
                          marginBottom: 6,
                        }}
                      >
                        <span className="muted">
                          Rendido:{" "}
                          <strong className="tabular-nums" style={{ color: "var(--ink)" }}>
                            {formatCLP(fund.spentAmount)}
                          </strong>{" "}
                          <span className="tabular-nums">/ {formatCLP(fund.budgetAmount)}</span>
                        </span>
                        <span className="muted">
                          {remaining >= 0 ? "Disponible:" : "Excedido:"}{" "}
                          <strong
                            className="tabular-nums"
                            style={{ color: remaining < 0 ? "#a44130" : "#217654" }}
                          >
                            {formatCLP(Math.abs(remaining))}
                          </strong>
                        </span>
                      </div>
                      <div className="sf-meter">
                        <div
                          style={{
                            width: `${pct}%`,
                            background: remaining < 0 ? "#b54534" : undefined,
                          }}
                        />
                      </div>
                    </div>

                    {isClosed && (
                      <div className="alert-info tabular-nums">
                        <span>
                          <strong>Liquidación final:</strong>{" "}
                          {remaining > 0
                            ? `Colaborador debe devolver ${formatCLP(remaining)} a tesorería.`
                            : remaining < 0
                            ? `Empresa debe reembolsar ${formatCLP(Math.abs(remaining))} al colaborador.`
                            : "Fondo rendido exactamente al 100% ($0 diferencia)."}
                        </span>
                      </div>
                    )}

                    <div className="stack" style={{ gap: 8 }}>
                      <div className="alert-row">
                        <span className="croma-section-label" style={{ margin: 0 }}>
                          Boletas rendidas ({fund.documents.length})
                        </span>
                        {fund.documents.length > 3 && (
                          <button
                            type="button"
                            className="text-link"
                            style={{ fontSize: 11.5 }}
                            onClick={() =>
                              setExpandedFunds((prev) => ({
                                ...prev,
                                [fund.id]: !prev[fund.id],
                              }))
                            }
                          >
                            {expandedFunds[fund.id]
                              ? "Ver menos"
                              : `Ver todas (${fund.documents.length})`}
                          </button>
                        )}
                      </div>
                      {fund.documents.length === 0 ? (
                        <p className="muted">Sin rendiciones aún.</p>
                      ) : (
                        (expandedFunds[fund.id]
                          ? fund.documents
                          : fund.documents.slice(0, 3)
                        ).map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            className="capture-row"
                            onClick={() => setSelectedDoc(d)}
                          >
                            <div>
                              <strong style={{ fontSize: 12.5 }}>
                                {d.counterparty.name}
                              </strong>{" "}
                              <span className="muted tabular-nums">
                                #{d.folio ?? "S/N"}
                              </span>
                              {d.duplicateStatus !== "NONE" && (
                                <span
                                  className="micro-tag micro-tag-danger"
                                  style={{ marginLeft: 7, marginTop: 0 }}
                                >
                                  {formatDuplicateLabel(d.duplicateStatus)}
                                </span>
                              )}
                            </div>
                            <strong className="tabular-nums">
                              {formatCLP(d.totalAmount)}
                            </strong>
                          </button>
                        ))
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: Recibidos por WhatsApp */}
        {tab === "WHATSAPP" && (
          <div className="card-padded">
            <div className="alert-row" style={{ flexWrap: "wrap" }}>
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 580 }}>
                  Documentos recibidos por WhatsApp
                </h3>
                <p className="muted" style={{ marginTop: 3 }}>
                  Cada foto o PDF enviado al número vinculado aparece aquí con su respaldo
                  original.
                </p>
              </div>
              <Link href="/settings" className="text-link">
                Configurar WhatsApp <ArrowUpRight size={13} />
              </Link>
            </div>

            {captures.length === 0 ? (
              <p className="empty">
                Aún no se han recibido documentos por WhatsApp.
              </p>
            ) : (
              <div className="stack" style={{ gap: 9 }}>
                {captures.map((c) => {
                  const linkedDoc = c.document
                    ? documents.find((d) => d.id === c.document?.id) ?? null
                    : null;
                  const ext = safeJsonParse<{
                    tipo_documento?: string | null;
                    rut_emisor?: string | null;
                    razon_social?: string | null;
                    folio?: string | number | null;
                    fecha?: string | null;
                    monto_total?: number | null;
                    categoria_sugerida?: string | null;
                    nota?: string | null;
                  }>(c.extractedFields, {});
                  const missingLabels: string[] = [];
                  if (!ext.rut_emisor) missingLabels.push("RUT");
                  if (!ext.folio) missingLabels.push("folio");
                  if (!ext.monto_total) missingLabels.push("monto");
                  const missingSummary =
                    missingLabels.length > 0
                      ? `Falta ${missingLabels.join(" y ")} por completar`
                      : "Faltan datos por completar";
                  const isImage =
                    c.attachmentRef &&
                    c.mimeType !== "application/pdf" &&
                    !c.attachmentRef.endsWith(".pdf");
                  return (
                    <div
                      key={c.id}
                      className="capture-row"
                      style={{ cursor: "default", flexWrap: "wrap" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        {isImage && c.attachmentRef ? (
                          <a
                            href={c.attachmentRef}
                            target="_blank"
                            rel="noreferrer"
                            className="receipt-thumb"
                          >
                            <img src={c.attachmentRef} alt="Comprobante" />
                          </a>
                        ) : (
                          <div className="receipt-thumb">
                            <FileText size={18} />
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ fontSize: 13, display: "block" }}>
                            {c.document
                              ? c.document.counterparty.name
                              : ext.razon_social || "Documento en revisión"}
                          </strong>
                          <span className="muted tabular-nums" style={{ fontSize: 11.5 }}>
                            {c.document
                              ? `${c.document.counterparty.rut} · #${c.document.folio ?? "S/N"}`
                              : missingSummary}{" "}
                            · {formatDateCL(c.createdAt)}
                          </span>
                        </div>
                      </div>

                      <div className="inline-actions">
                        <StatusBadge status={c.document?.status ?? c.status} />
                        {(c.document || ext.monto_total) && (
                          <strong className="tabular-nums" style={{ minWidth: 88, textAlign: "right" }}>
                            {formatCLP(c.document?.totalAmount ?? Number(ext.monto_total ?? 0))}
                          </strong>
                        )}
                        {linkedDoc ? (
                          <button
                            type="button"
                            onClick={() => setSelectedDoc(linkedDoc)}
                            className="btn btn-secondary btn-sm"
                          >
                            Detalle
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCompletingCapture(c);
                              setCapDocType(
                                ext.tipo_documento === "FACTURA" ? "FACTURA" : "BOLETA"
                              );
                              setCapRut(ext.rut_emisor ?? "");
                              setCapName(ext.razon_social ?? "");
                              setCapFolio(ext.folio ? String(ext.folio) : "");
                              setCapTotal(
                                ext.monto_total && ext.monto_total > 0
                                  ? String(Math.round(ext.monto_total))
                                  : ""
                              );
                              setCapCategory(ext.categoria_sugerida || "General");
                              setCapError(null);
                            }}
                            className="btn btn-dark btn-sm"
                          >
                            <PencilLine size={13} />
                            Completar datos
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Bottom Batch Action Bar */}
      {selectedIds.length > 0 && tab === "AP" && (
        <div className="batch-bar" ref={batchBarRef}>
          <div className="batch-bar-meta">
            <strong>{selectedIds.length}</strong> seleccionadas · Total{" "}
            <strong className="batch-total">{formatCLP(selectedTotalClp)}</strong>
          </div>
          <span className="batch-bar-sep" />
          <button
            type="button"
            onClick={() => openPaykuPayoutModal(selectedIds)}
            className="btn btn-primary btn-sm"
          >
            <Send size={13} />
            Pagar con Payku
          </button>
          <button
            type="button"
            onClick={() => openPayrollModal(selectedIds)}
            className="btn btn-light"
          >
            <Download size={13} />
            Exportar nómina
          </button>
          <button
            disabled={submitting}
            onClick={handleBatchApprove}
            className="btn btn-emerald btn-sm"
          >
            Aprobar lote
          </button>
          <button className="batch-clear" onClick={() => setSelectedIds([])}>
            Limpiar
          </button>
        </div>
      )}

      {/* Modal 1: Nueva Factura Web */}
      {showNewModal && (
        <Modal
          title="Ingresar documento de proveedor"
          subtitle="Valida RUT, duplicados, cesión a factoring (Ley 19.983) y antecedentes oficiales del proveedor."
          close={() => setShowNewModal(false)}
          wide
        >
          <form onSubmit={handleCreateDoc} className="stack">
            <div className="field-grid">
              <label className="field">
                Tipo de documento
                <select value={docType} onChange={(e) => setDocType(e.target.value)}>
                  <option value="FACTURA">Factura</option>
                  <option value="BOLETA">Boleta</option>
                  <option value="NC">Nota de Crédito</option>
                </select>
              </label>
              <label className="field">
                Fecha emisión
                <input
                  required
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>

            <div className="field-grid">
              <label className="field">
                RUT Proveedor *
                <input
                  required
                  placeholder="Ej: 76.539.813-4"
                  value={rut}
                  onChange={(e) => setRut(e.target.value)}
                  className={
                    "tabular-nums " +
                    (!rut
                      ? ""
                      : rutValidation.valid
                      ? "input-valid"
                      : "input-invalid")
                  }
                />
                {rut && (
                  <span
                    className={
                      "rut-feedback " + (rutValidation.valid ? "valid" : "invalid")
                    }
                  >
                    {rutValidation.valid ? (
                      <>
                        <CheckCircle2 size={12} /> RUT válido ({rutValidation.formatted})
                      </>
                    ) : (
                      <>
                        <AlertCircle size={12} />{" "}
                        {rutValidation.reason ?? "RUT inválido"}
                      </>
                    )}
                  </span>
                )}
              </label>
              <label className="field">
                Folio *
                <input
                  required
                  placeholder="Ej: 5120"
                  value={folio}
                  onChange={(e) => setFolio(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>

            <label className="field">
              Razón Social *
              <input
                required
                placeholder="Ej: Health Consulting Partners SpA"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
              />
            </label>

            <div className="field-grid">
              <label className="field">
                Total CLP *
                <input
                  required
                  type="number"
                  min={1}
                  placeholder="Ej: 595000"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Categoría
                <input
                  placeholder="Ej: Servicios TI"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </label>
            </div>

            <label className="field">
              N° Orden de Compra (opcional)
              <input
                placeholder="Ej: OC-2026-0412"
                value={purchaseOrderNumber}
                onChange={(e) => setPurchaseOrderNumber(e.target.value)}
                className="tabular-nums"
              />
            </label>

            <div className="field">
              <span>Adjuntar PDF o foto (lectura automática con IA)</span>
              <label
                className="ap-drop"
                style={{ minHeight: 74, padding: 14, cursor: "pointer" }}
              >
                <Upload size={18} />
                <strong style={{ fontSize: 12.5 }}>
                  {uploadingFile
                    ? "Subiendo y leyendo con IA…"
                    : uploadedFile
                    ? uploadedFile.name
                    : "Seleccionar PDF, JPG o PNG"}
                </strong>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={handleFileUpload}
                  hidden
                />
              </label>
              {uploadOcrNote && (
                <span className="rut-feedback valid" style={{ marginTop: 4 }}>
                  {uploadOcrNote}
                </span>
              )}
            </div>

            <label className="choice-line">
              <input
                type="checkbox"
                checked={isFactoringCeded}
                onChange={(e) => setIsFactoringCeded(e.target.checked)}
              />
              <span>Factura cedida a Factoring (Ley 19.983)</span>
            </label>

            {isFactoringCeded && (
              <div className="factoring-box">
                <div className="field-grid">
                  <label className="field">
                    Nombre Factoring *
                    <input
                      required
                      placeholder="Ej: Cumplo Factoring S.A."
                      value={factoringEntity}
                      onChange={(e) => setFactoringEntity(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    RUT Cesionario
                    <input
                      placeholder="Ej: 76.222.333-4"
                      value={factoringRut}
                      onChange={(e) => setFactoringRut(e.target.value)}
                      className="tabular-nums"
                    />
                  </label>
                </div>
              </div>
            )}

            <label className="choice-line">
              <input
                type="checkbox"
                checked={runLiveCroma}
                onChange={(e) => setRunLiveCroma(e.target.checked)}
              />
              <span>Revisar antecedentes oficiales del proveedor (SII, CMF y PJUD) al guardar</span>
            </label>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowNewModal(false)}
              >
                Cancelar
              </button>
              <button
                disabled={submitting || !rutValidation.valid}
                type="submit"
                className="btn btn-dark"
              >
                {submitting ? "Auditando…" : "Guardar y auditar"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal 2: Completar Captura Incompleta de WhatsApp */}
      {completingCapture && (
        <Modal
          title="Completar documento recibido por WhatsApp"
          subtitle="Revisa el comprobante y completa los datos faltantes para integrarlo a Facturas."
          close={() => setCompletingCapture(null)}
          wide
        >
          <div className="two-col-grid">
            <div className="receipt-preview-box">
              {completingCapture.attachmentRef ? (
                completingCapture.mimeType === "application/pdf" ||
                completingCapture.attachmentRef.endsWith(".pdf") ? (
                  <iframe
                    src={completingCapture.attachmentRef}
                    title="Comprobante WhatsApp"
                  />
                ) : (
                  <img
                    src={completingCapture.attachmentRef}
                    alt="Comprobante WhatsApp"
                  />
                )
              ) : (
                (() => {
                  const ext = safeJsonParse<{
                    tipo_documento?: string | null;
                    rut_emisor?: string | null;
                    razon_social?: string | null;
                    folio?: string | number | null;
                    fecha?: string | null;
                    monto_total?: number | null;
                    nota?: string | null;
                  }>(completingCapture.extractedFields, {});
                  return (
                    <div
                      className="stack"
                      style={{ width: "100%", padding: 16, gap: 10, textAlign: "left" }}
                    >
                      <div className="inline-actions" style={{ justifyContent: "space-between" }}>
                        <strong style={{ fontSize: 13 }}>Lectura automática WhatsApp</strong>
                        <span className="muted tabular-nums" style={{ fontSize: 11.5 }}>
                          {formatDateCL(completingCapture.createdAt)}
                        </span>
                      </div>
                      {ext.nota && (
                        <p className="muted" style={{ fontSize: 12, lineHeight: 1.45, margin: 0 }}>
                          {ext.nota}
                        </p>
                      )}
                      <div className="stack" style={{ gap: 6, marginTop: 4 }}>
                        <div className="alert-row" style={{ fontSize: 12 }}>
                          <span className="muted">Comercio detectado</span>
                          <strong>{ext.razon_social || "Por confirmar"}</strong>
                        </div>
                        <div className="alert-row" style={{ fontSize: 12 }}>
                          <span className="muted">Monto leído</span>
                          <strong className="tabular-nums">
                            {ext.monto_total ? formatCLP(ext.monto_total) : "Por confirmar"}
                          </strong>
                        </div>
                        <div className="alert-row" style={{ fontSize: 12 }}>
                          <span className="muted">RUT emisor</span>
                          <span style={{ color: ext.rut_emisor ? "#1f6448" : "#a44130", fontWeight: 560 }}>
                            {ext.rut_emisor || "Falta completar"}
                          </span>
                        </div>
                        <div className="alert-row" style={{ fontSize: 12 }}>
                          <span className="muted">Folio</span>
                          <span style={{ color: ext.folio ? "#1f6448" : "#a44130", fontWeight: 560 }}>
                            {ext.folio ? `#${ext.folio}` : "Falta completar"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()
              )}
            </div>

            <form onSubmit={handleCompleteCapture} className="stack">
              <div className="field-grid">
                <label className="field">
                  Tipo
                  <select
                    value={capDocType}
                    onChange={(e) => setCapDocType(e.target.value)}
                  >
                    <option value="BOLETA">Boleta</option>
                    <option value="FACTURA">Factura</option>
                  </select>
                </label>
                <label className="field">
                  Folio
                  <input
                    placeholder="Ej: 10293"
                    value={capFolio}
                    onChange={(e) => setCapFolio(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
              </div>
              <label className="field">
                RUT Emisor *
                <input
                  required
                  placeholder="Ej: 96.792.430-K"
                  value={capRut}
                  onChange={(e) => setCapRut(e.target.value)}
                  className={
                    "tabular-nums " +
                    (!capRut
                      ? ""
                      : capRutValidation.valid
                      ? "input-valid"
                      : "input-invalid")
                  }
                />
              </label>
              <label className="field">
                Razón Social *
                <input
                  required
                  placeholder="Ej: Sodimac S.A."
                  value={capName}
                  onChange={(e) => setCapName(e.target.value)}
                />
              </label>
              <div className="field-grid">
                <label className="field">
                  Total CLP *
                  <input
                    required
                    type="number"
                    min={1}
                    placeholder="Ej: 45900"
                    value={capTotal}
                    onChange={(e) => setCapTotal(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
                <label className="field">
                  Categoría
                  <input
                    value={capCategory}
                    onChange={(e) => setCapCategory(e.target.value)}
                  />
                </label>
              </div>

              {capError && <div className="alert-danger">{capError}</div>}

              <div className="form-actions">
                <button
                  type="button"
                  onClick={() => setCompletingCapture(null)}
                  className="btn btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  disabled={
                    submitting || !capRutValidation.valid || Number(capTotal) <= 0
                  }
                  type="submit"
                  className="btn btn-dark"
                >
                  {submitting ? "Guardando…" : "Guardar y vincular"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Modal 3: Exportar Nómina Bancaria con Vista Previa */}
      {showPayrollModal && (
        <Modal
          title="Exportar nómina de pago bancaria"
          subtitle="Elige la plantilla de tu banco pagador, ajusta el formato y revisa las columnas exactas antes de descargar."
          close={() => setShowPayrollModal(false)}
          wide
        >
          <div className="stack">
            <div className="four-col-grid">
              <label className="field">
                Plantilla de banco
                <select
                  value={payrollBank}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPayrollBank(next);
                    setPayrollDelimiter(
                      next === "banco_estado" || next === "bci" ? ";" : ","
                    );
                  }}
                >
                  <option value="banco_estado">BancoEstado (Pago Masivo)</option>
                  <option value="banco_chile">Banco de Chile (TEF)</option>
                  <option value="santander">Santander (Office Banking)</option>
                  <option value="bci">BCI Empresas</option>
                  <option value="custom">Personalizado</option>
                </select>
              </label>
              <label className="field">
                Cuenta de cargo
                <input
                  value={payerAccount}
                  onChange={(e) => setPayerAccount(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Separador
                <select
                  value={payrollDelimiter}
                  onChange={(e) => setPayrollDelimiter(e.target.value as ";" | ",")}
                >
                  <option value=";">Punto y coma ( ; )</option>
                  <option value=",">Coma ( , )</option>
                </select>
              </label>
              <label className="field">
                Formato RUT
                <select
                  value={payrollRutFormat}
                  onChange={(e) =>
                    setPayrollRutFormat(e.target.value as "clean" | "formatted")
                  }
                >
                  <option value="clean">Sin puntos (76539813-4)</option>
                  <option value="formatted">Con puntos (76.539.813-4)</option>
                </select>
              </label>
            </div>

            {payrollError && (
              <div className="alert-danger" role="alert">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <AlertTriangle size={15} />
                  <span>{payrollError}</span>
                </div>
              </div>
            )}

            {payrollPreview && (payrollPreview.missingBankSuppliers?.length ?? 0) > 0 && (
              <div className="alert">
                <strong>Faltan cuentas bancarias:</strong>{" "}
                {payrollPreview.missingBankSuppliers.join(", ")} aún no tienen cuenta
                registrada. Puedes completarlas en{" "}
                <Link
                  href="/suppliers"
                  className="text-link"
                  onClick={() => setShowPayrollModal(false)}
                >
                  Proveedores
                </Link>{" "}
                antes de subir el archivo al banco.
              </div>
            )}

            <div
              className="table-scroll"
              style={{
                border: "1px solid var(--line)",
                borderRadius: 9,
                maxHeight: 240,
              }}
            >
              {loadingPreview || !payrollPreview ? (
                <p className="empty">Generando vista previa del archivo…</p>
              ) : payrollPreview.count === 0 ? (
                <p className="empty">
                  No hay facturas aprobadas listas para exportar en esta nómina.
                </p>
              ) : (
                <table className="data-table" style={{ fontFamily: "ui-monospace, monospace", fontSize: 11 }}>
                  <thead>
                    <tr>
                      {payrollPreview.headers.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {payrollPreview.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} style={{ whiteSpace: "nowrap" }}>
                            {String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="form-actions" style={{ justifyContent: "space-between" }}>
              <span className="muted tabular-nums">
                {payrollPreview && (
                  <>
                    <strong>{payrollPreview.count}</strong> transferencias · Total{" "}
                    <strong style={{ color: "var(--ink)" }}>
                      {formatCLP(payrollPreview.totalAmount)}
                    </strong>{" "}
                    · <code>{payrollPreview.filename}</code>
                  </>
                )}
              </span>
              <div className="inline-actions">
                <button
                  type="button"
                  onClick={() => setShowPayrollModal(false)}
                  className="btn btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={submitting || !payrollPreview || payrollPreview.count === 0}
                  onClick={handleConfirmDownloadPayroll}
                  className="btn btn-dark"
                >
                  <Download size={14} />
                  {submitting ? "Generando…" : "Descargar CSV y marcar En nómina"}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal 4: Asignar Nuevo Fondo por Rendir */}
      {showNewFundModal && (
        <Modal
          title="Asignar fondo por rendir"
          subtitle="Define el presupuesto, código y responsable que rendirá las boletas."
          close={() => setShowNewFundModal(false)}
        >
          <form onSubmit={handleCreateFund} className="stack">
            <label className="field">
              Nombre del fondo *
              <input
                required
                placeholder="Ej: Caja Chica Obra Valparaíso"
                value={fundName}
                onChange={(e) => setFundName(e.target.value)}
              />
            </label>
            <div className="field-grid">
              <label className="field">
                Código / Etiqueta *
                <input
                  required
                  placeholder="Ej: #ObraValpo"
                  value={fundCode}
                  onChange={(e) => setFundCode(e.target.value)}
                />
              </label>
              <label className="field">
                Presupuesto (CLP) *
                <input
                  required
                  type="number"
                  min={1}
                  placeholder="Ej: 500000"
                  value={fundBudget}
                  onChange={(e) => setFundBudget(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>
            <div className="field-grid">
              <label className="field">
                Responsable *
                <input
                  required
                  placeholder="Ej: Rodrigo Soto (Terreno)"
                  value={fundOwner}
                  onChange={(e) => setFundOwner(e.target.value)}
                />
              </label>
              <label className="field">
                RUT Responsable (opcional)
                <input
                  placeholder="Ej: 19.944.403-4"
                  value={fundOwnerRut}
                  onChange={(e) => setFundOwnerRut(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>
            <label className="field">
              Fecha límite de rendición (opcional)
              <input
                type="date"
                value={fundClosingDate}
                onChange={(e) => setFundClosingDate(e.target.value)}
                className="tabular-nums"
              />
            </label>
            {fundError && <div className="alert-danger">{fundError}</div>}
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setShowNewFundModal(false)}
                className="btn btn-secondary"
              >
                Cancelar
              </button>
              <button disabled={submitting} type="submit" className="btn btn-dark">
                {submitting ? "Guardando…" : "Crear y asignar fondo"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal 5: Dispersión Directa vía Payku Wallet */}
      {showPaykuPayoutModal && (
        <Modal
          title="Dispersión directa vía Payku Wallet"
          subtitle="Transfiere directamente a los proveedores (o entidad de factoring cedida) y concilia automáticamente."
          close={() => setShowPaykuPayoutModal(false)}
          wide
        >
          <div className="stack">
            {paykuWallet && (
              <div className="alert-info">
                <span>
                  Saldo disponible en Wallet Payku
                  {paykuWallet.walletId ? ` (${paykuWallet.walletId})` : ""}
                </span>
                <strong className="tabular-nums">
                  {formatCLP(paykuWallet.amountAvailable)}
                </strong>
              </div>
            )}

            {paykuTargetIds.length === 0 ? (
              <div className="alert">
                No hay facturas aprobadas elegibles en esta selección (deben estar en estado
                Aprobada o En nómina y sin duplicados).
              </div>
            ) : (
              <>
                <div
                  className="table-scroll"
                  style={{ border: "1px solid var(--line)", borderRadius: 9 }}
                >
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Proveedor / Beneficiario</th>
                        <th>Folio</th>
                        <th className="num">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {documents
                        .filter((d) => paykuTargetIds.includes(d.id))
                        .map((d) => (
                          <tr key={d.id}>
                            <td>
                              <strong>
                                {d.isFactoringCeded && d.factoringEntity
                                  ? `${d.factoringEntity} (Factoring)`
                                  : d.counterparty.name}
                              </strong>
                              <small className="secondary-line tabular-nums">
                                {d.isFactoringCeded && d.factoringRut
                                  ? d.factoringRut
                                  : d.counterparty.rut}
                              </small>
                            </td>
                            <td className="tabular-nums">#{d.folio ?? "S/N"}</td>
                            <td className="num">
                              <strong>{formatCLP(d.totalAmount)}</strong>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {paykuPayoutResults && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="croma-section-label" style={{ margin: 0 }}>
                  Resultado de dispersión Payku
                </span>
                {paykuPayoutResults.map((r) => (
                  <div
                    key={r.documentId}
                    className={r.ok ? "alert-success alert-row" : "alert-danger alert-row"}
                    style={{ display: "flex" }}
                  >
                    <div>
                      <strong>
                        #{r.folio ?? "S/N"} — {r.beneficiary}
                      </strong>
                      <div style={{ fontSize: 11, opacity: 0.85 }}>
                        {r.ok
                          ? `Comprobante: ${r.paykuId} · Orden: ${r.orderId}`
                          : r.error}
                      </div>
                    </div>
                    <strong>
                      {r.ok ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <CheckCircle2 size={14} /> Enviado
                        </span>
                      ) : (
                        "Error"
                      )}
                    </strong>
                  </div>
                ))}
              </div>
            )}

            <div className="form-actions" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                onClick={handleSyncPaykuPayouts}
                disabled={paykuSyncing}
                className="btn btn-secondary"
              >
                <RefreshCw size={14} className={paykuSyncing ? "spin" : ""} />
                Verificar estado
              </button>
              <div className="inline-actions">
                <button
                  type="button"
                  onClick={() => setShowPaykuPayoutModal(false)}
                  className="btn btn-secondary"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={paykuExecuting || paykuTargetIds.length === 0}
                  onClick={handleExecutePaykuPayout}
                  className="btn btn-primary"
                >
                  <Send size={14} />
                  {paykuExecuting
                    ? "Dispersando…"
                    : `Ejecutar ${paykuTargetIds.length} pago(s) vía Payku`}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {(() => {
        const drawerList =
          selectedDoc?.direction === "EXPENSE"
            ? documents.filter((d) => d.direction === "EXPENSE")
            : apDocs;
        const currentIdx = selectedDoc
          ? drawerList.findIndex((d) => d.id === selectedDoc.id)
          : -1;
        return (
          <DocumentDetailDrawer
            doc={selectedDoc}
            onClose={() => setSelectedDoc(null)}
            onUpdated={() => {
              triggerRefresh();
              void load();
            }}
            ocThresholdClp={ocThresholdClp}
            hasPrev={currentIdx > 0}
            hasNext={currentIdx >= 0 && currentIdx < drawerList.length - 1}
            onPrev={
              currentIdx > 0
                ? () => setSelectedDoc(drawerList[currentIdx - 1])
                : undefined
            }
            onNext={
              currentIdx >= 0 && currentIdx < drawerList.length - 1
                ? () => setSelectedDoc(drawerList[currentIdx + 1])
                : undefined
            }
            positionLabel={
              currentIdx >= 0 ? `${currentIdx + 1} de ${drawerList.length}` : undefined
            }
          />
        );
      })()}
    </>
  );
}
