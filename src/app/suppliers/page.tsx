"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import gsap from "gsap";
import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  Info,
  Landmark,
  Network,
  RefreshCw,
  Save,
  Scale,
  Search,
  ShieldCheck,
  User,
} from "lucide-react";
import { formatCLP, formatDateCL, safeJsonParse } from "@/lib/format";
import { validateRutMod11 } from "@/lib/deterministic";
import { useKairo } from "@/components/KairoContext";
import { PageHeading, RiskBadge, StatusBadge } from "@/components/KairoUi";
import type {
  CromaAuditReport,
  CorporateGraphResult,
  CromaEntityTier,
  CromaRiskFactor,
} from "@/lib/croma";

interface BankAccountData {
  bank: string;
  accountType: string;
  accountNumber: string;
}

interface SupplierDocumentItem {
  id: string;
  direction: string;
  docType: string;
  folio: string | null;
  issueDate: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  status: string;
  isFactoringCeded: boolean;
  factoringEntity: string | null;
}

interface SupplierItem {
  id: string;
  rut: string;
  name: string;
  isSupplier: boolean;
  isCustomer: boolean;
  bankAccountInfo: string | null;
  cromaRiskLevel: string | null;
  cromaReportJson: string | null;
  corporateGraphJson: string | null;
  documents: SupplierDocumentItem[];
}

type RiskFilter = "ALL" | "HIGH" | "MEDIUM" | "LOW" | "NO_BANK";

const CHILEAN_BANKS = [
  "Banco de Chile",
  "BancoEstado",
  "Banco Santander",
  "BCI",
  "Banco Itaú",
  "Scotiabank",
  "Banco BICE",
  "Banco Security",
  "Banco Falabella",
  "Banco Consorcio",
];

const ACCOUNT_TYPES = [
  "Cuenta Corriente",
  "Cuenta Vista / RUT",
  "Cuenta Emprendedor",
  "Cuenta de Ahorro",
];

const TIER_LABELS: Record<CromaEntityTier, string> = {
  REGULATED_LARGE: "Gran Empresa / Regulada",
  ESTABLISHED: "Empresa Consolidada",
  PYME: "PYME",
  NEW_OR_MICRO: "Reciente / Microempresa",
};

function hasBankAccount(bankAccountInfo: string | null): boolean {
  const parsed = safeJsonParse<Partial<BankAccountData> | null>(bankAccountInfo, null);
  return Boolean(parsed?.bank?.trim() && parsed?.accountNumber?.trim());
}

function FactorIcon({ impact }: { impact: CromaRiskFactor["impact"] }) {
  if (impact === "POSITIVE") {
    return <ShieldCheck size={15} color="#28805c" style={{ marginTop: 1 }} />;
  }
  if (impact === "CRITICAL") {
    return <AlertOctagon size={15} color="#b54534" style={{ marginTop: 1 }} />;
  }
  if (impact === "WARNING") {
    return <AlertTriangle size={15} color="#aa6923" style={{ marginTop: 1 }} />;
  }
  return <Info size={15} color="#858a93" style={{ marginTop: 1 }} />;
}

export default function SuppliersPage() {
  const { refreshKey, triggerRefresh, notify, openDocument } = useKairo();

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("ALL");
  const [detailTab, setDetailTab] = useState<"risk" | "commercial" | "graph">("risk");

  const [newRut, setNewRut] = useState("");
  const [auditingNew, setAuditingNew] = useState(false);
  const [reAuditingId, setReAuditingId] = useState<string | null>(null);
  const [loadingGraphForId, setLoadingGraphForId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [bankName, setBankName] = useState("");
  const [accountType, setAccountType] = useState("Cuenta Corriente");
  const [accountNumber, setAccountNumber] = useState("");
  const [savingBank, setSavingBank] = useState(false);
  const [bankSavedMsg, setBankSavedMsg] = useState<string | null>(null);

  const graphRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/suppliers", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const list: SupplierItem[] = data.suppliers ?? [];
    setSuppliers(list);
    const paramId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("id")
        : null;
    setSelectedId((prev) => {
      if (prev && list.some((s) => s.id === prev)) return prev;
      if (paramId && list.some((s) => s.id === paramId)) return paramId;
      return list[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (riskFilter === "NO_BANK" && hasBankAccount(s.bankAccountInfo)) return false;
      if (
        (riskFilter === "HIGH" || riskFilter === "MEDIUM" || riskFilter === "LOW") &&
        s.cromaRiskLevel !== riskFilter
      ) {
        return false;
      }
      if (!q) return true;
      const rutClean = s.rut.replace(/[^0-9kK]/g, "").toLowerCase();
      const qClean = q.replace(/[^0-9kK]/g, "");
      return (
        s.name.toLowerCase().includes(q) ||
        s.rut.toLowerCase().includes(q) ||
        (qClean.length >= 3 && rutClean.includes(qClean))
      );
    });
  }, [suppliers, searchQuery, riskFilter]);

  const selected =
    filteredSuppliers.find((s) => s.id === selectedId) ??
    suppliers.find((s) => s.id === selectedId) ??
    filteredSuppliers[0] ??
    null;

  const report = selected
    ? safeJsonParse<CromaAuditReport | null>(selected.cromaReportJson, null)
    : null;
  const rawGraph = selected
    ? safeJsonParse<CorporateGraphResult | null>(selected.corporateGraphJson, null)
    : null;

  const graph = useMemo(() => {
    if (!rawGraph || !selected) return null;
    const rootRutClean = selected.rut.replace(/[^0-9kK]/g, "").toUpperCase();
    const rootNameNorm = selected.name.trim().toLowerCase();
    return {
      ...rawGraph,
      nodes: rawGraph.nodes.filter((n) => {
        if (n.depth === 0) return true;
        const nRut = (n.rut ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
        if (nRut && nRut === rootRutClean) return false;
        if (n.name.trim().toLowerCase() === rootNameNorm) return false;
        return true;
      }),
    };
  }, [rawGraph, selected]);

  useEffect(() => {
    if (!graph || !graphRef.current) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from(".sf-network-node", {
          x: -8,
          opacity: 0,
          duration: 0.28,
          stagger: 0.04,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }, graphRef);
      return () => ctx.revert();
    });
    return () => media.revert();
  }, [graph?.generatedAt, selected?.id]);

  const docStats = useMemo(() => {
    const docs = selected?.documents ?? [];
    const totalBilled = docs.reduce((acc, d) => acc + d.totalAmount, 0);
    const totalPaid = docs.reduce(
      (acc, d) => acc + (d.status === "PAID" ? d.totalAmount : d.paidAmount ?? 0),
      0
    );
    const openBalance = docs.reduce((acc, d) => {
      if (d.status === "PAID" || d.status === "BLOCKED") return acc;
      return acc + Math.max(0, d.totalAmount - (d.paidAmount ?? 0));
    }, 0);
    const factoringCount = docs.filter((d) => d.isFactoringCeded).length;
    return { totalBilled, totalPaid, openBalance, factoringCount, count: docs.length };
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    const parsed = safeJsonParse<Partial<BankAccountData> | null>(
      selected.bankAccountInfo,
      null
    );
    setBankName(parsed?.bank ?? "");
    setAccountType(parsed?.accountType ?? "Cuenta Corriente");
    setAccountNumber(parsed?.accountNumber ?? "");
    setBankSavedMsg(null);
  }, [selected?.id, selected?.bankAccountInfo]);

  const reAuditing = Boolean(selected && reAuditingId === selected.id);
  const loadingGraph = Boolean(selected && loadingGraphForId === selected.id);
  const newRutCheck = newRut.trim()
    ? validateRutMod11(newRut)
    : { valid: false, formatted: "" };

  async function handleAuditNewRut(e: React.FormEvent) {
    e.preventDefault();
    if (!newRut.trim()) return;
    setAuditingNew(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rut: newRut.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "No se pudo auditar el RUT.");
        return;
      }
      setNewRut("");
      setRiskFilter("ALL");
      setSearchQuery("");
      notify(`RUT ${json.supplier?.rut ?? ""} verificado con antecedentes oficiales`);
      triggerRefresh();
      await load();
      if (json.supplier?.id) setSelectedId(json.supplier.id);
    } finally {
      setAuditingNew(false);
    }
  }

  async function handleReAudit() {
    if (!selected) return;
    const targetId = selected.id;
    setReAuditingId(targetId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/suppliers/${targetId}/audit`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json.error || "No se pudo actualizar los datos del proveedor.");
      } else {
        if (json.warning) {
          setErrorMsg(json.warning);
        } else {
          notify(`Antecedentes de ${selected.name} actualizados`);
        }
        triggerRefresh();
      }
      await load();
    } finally {
      setReAuditingId((prev) => (prev === targetId ? null : prev));
    }
  }

  async function handleExploreGraph(forceRefresh = false) {
    if (!selected) return;
    const targetId = selected.id;
    setLoadingGraphForId(targetId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/suppliers/${targetId}/graph`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceRefresh }),
      });
      if (!res.ok) {
        setErrorMsg("No se pudo consultar la malla societaria en este momento.");
      } else {
        notify("Malla societaria actualizada");
      }
      await load();
    } catch {
      setErrorMsg("Error de conexión al consultar socios y empresas.");
    } finally {
      setLoadingGraphForId((prev) => (prev === targetId ? null : prev));
    }
  }

  async function handleSaveBankInfo(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingBank(true);
    setBankSavedMsg(null);
    try {
      const res = await fetch(`/api/suppliers/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankAccountInfo: {
            bank: bankName.trim(),
            accountType,
            accountNumber: accountNumber.trim(),
          },
        }),
      });
      if (res.ok) {
        setBankSavedMsg("Cuenta bancaria guardada para nóminas de pago.");
        notify("Cuenta bancaria del proveedor actualizada");
        await load();
      }
    } finally {
      setSavingBank(false);
    }
  }

  const filterCounts = useMemo(() => {
    return {
      ALL: suppliers.length,
      HIGH: suppliers.filter((s) => s.cromaRiskLevel === "HIGH").length,
      MEDIUM: suppliers.filter((s) => s.cromaRiskLevel === "MEDIUM").length,
      LOW: suppliers.filter((s) => s.cromaRiskLevel === "LOW").length,
      NO_BANK: suppliers.filter((s) => !hasBankAccount(s.bankAccountInfo)).length,
    };
  }, [suppliers]);

  return (
    <section className="sf-page">
      <PageHeading
        title="Proveedores"
        description="Evaluación de riesgo oficial (SII, CMF, PJUD y escala), malla societaria de socios y cuentas bancarias para nómina."
        action={
          <form onSubmit={handleAuditNewRut} className="inline-actions">
            <label className="search-box" style={{ minWidth: 235 }}>
              <Search size={15} />
              <input
                type="text"
                placeholder="Consultar RUT (ej. 76.539.813-4)"
                value={newRut}
                onChange={(e) => {
                  setNewRut(e.target.value);
                  setErrorMsg(null);
                }}
                className="tabular-nums"
              />
            </label>
            <button
              disabled={auditingNew || !newRut.trim()}
              type="submit"
              className="btn btn-dark"
            >
              {auditingNew ? "Consultando…" : "Consultar RUT"}
            </button>
          </form>
        }
      />

      {newRut && !newRutCheck.valid && (
        <div className="rut-feedback invalid" style={{ marginBottom: 12 }}>
          <AlertCircle size={13} /> {newRutCheck.reason ?? "RUT inválido"}
        </div>
      )}

      {errorMsg && (
        <div className="alert-danger" style={{ marginBottom: 14 }}>
          {errorMsg}
        </div>
      )}

      <div className="sup-split">
        {/* Left column: Directory */}
        <div className="panel" style={{ overflow: "hidden" }}>
          <div className="recon-left-head">
            <label className="search-box">
              <Search size={14} />
              <input
                placeholder="Filtrar por nombre o RUT…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
            <select
              aria-label="Filtrar proveedores por riesgo"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
              style={{ fontSize: 12, padding: "7px 10px" }}
            >
              <option value="ALL">Todos los proveedores ({filterCounts.ALL})</option>
              <option value="HIGH">Riesgo alto ({filterCounts.HIGH})</option>
              <option value="MEDIUM">Riesgo medio ({filterCounts.MEDIUM})</option>
              <option value="LOW">Riesgo bajo ({filterCounts.LOW})</option>
              <option value="NO_BANK">Sin cuenta bancaria ({filterCounts.NO_BANK})</option>
            </select>
          </div>

          <div style={{ maxHeight: 640, overflowY: "auto" }}>
            {filteredSuppliers.map((s) => {
              const active = selected?.id === s.id;
              const totalVolume = s.documents.reduce((a, d) => a + d.totalAmount, 0);
              const missingBank = !hasBankAccount(s.bankAccountInfo);
              return (
                <button
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className={"sup-list-item" + (active ? " active" : "")}
                >
                  <div className="sup-list-top">
                    <strong>{s.name}</strong>
                    <RiskBadge level={s.cromaRiskLevel} />
                  </div>
                  <div className="sup-list-sub">
                    <span className="inline-actions" style={{ gap: 6 }}>
                      <span>{s.rut}</span>
                      {missingBank && (
                        <span
                          className="plain-pill badge-REVIEW"
                          style={{ padding: "1px 6px", fontSize: 10 }}
                        >
                          Sin cuenta
                        </span>
                      )}
                    </span>
                    <span>{formatCLP(totalVolume)}</span>
                  </div>
                </button>
              );
            })}
            {!filteredSuppliers.length && (
              <p className="empty">No hay proveedores que coincidan con el filtro.</p>
            )}
          </div>
        </div>

        {/* Right column: Full Croma Audit + Docs + Bank Account + Corporate Graph */}
        <div className="panel sup-detail">
          {!selected ? (
            <div className="empty">Selecciona un proveedor para ver su ficha.</div>
          ) : (
            <>
              <div className="sup-detail-head">
                <div>
                  <div className="inline-actions" style={{ marginBottom: 4 }}>
                    <h2>{selected.name}</h2>
                    <RiskBadge level={selected.cromaRiskLevel} />
                    {typeof report?.riskScore === "number" && (
                      <span className="plain-pill tabular-nums">
                        Score {report.riskScore}/100
                      </span>
                    )}
                    {selected.isCustomer && (
                      <span className="plain-pill badge-SCHEDULED">
                        También cliente (Netting)
                      </span>
                    )}
                  </div>
                  <p className="muted tabular-nums">
                    RUT {selected.rut}
                    {report?.entityTier ? ` · ${TIER_LABELS[report.entityTier]}` : ""}
                    {report?.siiProfile?.commune
                      ? ` · ${report.siiProfile.commune}`
                      : ""}
                  </p>
                </div>

                <div className="inline-actions">
                  <button
                    disabled={reAuditing}
                    onClick={handleReAudit}
                    className="btn btn-secondary btn-sm"
                  >
                    <RefreshCw size={13} className={reAuditing ? "spin" : ""} />
                    {reAuditing ? "Actualizando…" : "Actualizar antecedentes"}
                  </button>
                  <button
                    disabled={loadingGraph}
                    onClick={() => {
                      setDetailTab("graph");
                      if (!graph) void handleExploreGraph(false);
                    }}
                    className="btn btn-primary btn-sm"
                  >
                    <Network size={13} />
                    {loadingGraph ? "Buscando socios…" : "Malla societaria"}
                  </button>
                </div>
              </div>

              {/* Pestañas progresivas de la ficha del proveedor */}
              <div className="sup-detail-tabs">
                <button
                  type="button"
                  onClick={() => setDetailTab("risk")}
                  className={"tab" + (detailTab === "risk" ? " active" : "")}
                >
                  <ShieldCheck size={13} style={{ marginRight: 5 }} />
                  Riesgo y SII
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab("commercial")}
                  className={"tab" + (detailTab === "commercial" ? " active" : "")}
                >
                  <Landmark size={13} style={{ marginRight: 5 }} />
                  Documentos y cuenta ({docStats.count})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab("graph")}
                  className={"tab" + (detailTab === "graph" ? " active" : "")}
                >
                  <Network size={13} style={{ marginRight: 5 }} />
                  Malla societaria {graph ? `(${graph.nodes.length})` : ""}
                </button>
              </div>

              {/* TAB 1: RIESGO Y SII */}
              {detailTab === "risk" && (
                <>
                  {/* Risk Summary + Explainable Risk Factors */}
                  {report ? (
                    <div className="stack" style={{ gap: 12 }}>
                      <p style={{ fontSize: 13.5, lineHeight: 1.6, color: "#363a44" }}>
                        {report.riskSummary}
                      </p>

                      {report.riskFactors && report.riskFactors.length > 0 && (
                        <div>
                          <div className="croma-section-label">Cómo se evaluó el riesgo</div>
                          <div className="risk-factors-box">
                            {report.riskFactors.map((factor, idx) => (
                              <div key={idx} className="risk-factor-row">
                                <FactorIcon impact={factor.impact} />
                                <div>
                                  <strong>{factor.label}</strong>
                                  <span className="muted"> — {factor.detail}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="muted">
                      Haz clic en <strong>Actualizar antecedentes</strong> para consultar registros oficiales (SII, CMF y PJUD).
                    </p>
                  )}

              {/* 5 Official Counters */}
              {report && (
                <div className="croma-counters">
                  <div>
                    <strong
                      className={
                        report.cmfSanctions.total > 0 && report.riskLevel !== "LOW"
                          ? "danger"
                          : ""
                      }
                    >
                      {report.cmfSanctions.total}
                    </strong>
                    <small>CMF</small>
                  </div>
                  <div>
                    <strong
                      className={
                        report.pjud.laborCollectionTotal > 0 && report.riskLevel !== "LOW"
                          ? "warn"
                          : ""
                      }
                    >
                      {report.pjud.laborCollectionTotal}
                    </strong>
                    <small>Cob. Laboral</small>
                  </div>
                  <div>
                    <strong>{report.pjud.civilTotal}</strong>
                    <small>Civil</small>
                  </div>
                  <div>
                    <strong>{report.pjud.laborTotal}</strong>
                    <small>Laboral</small>
                  </div>
                  <div>
                    <strong>{report.pjud.ttaTotal}</strong>
                    <small>TTA</small>
                  </div>
                </div>
              )}

              {/* SII Profile & Activities */}
              {report && (
                <div className="croma-sii-grid">
                  <div className="stack" style={{ gap: 6 }}>
                    <div className="croma-section-label">Perfil SII</div>
                    <div>
                      <span className="muted">Constitución: </span>
                      <strong>{report.siiProfile.constitutionDate ?? "—"}</strong>
                    </div>
                    <div>
                      <span className="muted">Capital: </span>
                      <strong className="tabular-nums">
                        {report.siiProfile.capital ?? "—"}
                      </strong>
                    </div>
                    {report.siiProfile.stateSalesSummary && (
                      <p className="muted">{report.siiProfile.stateSalesSummary}</p>
                    )}
                    {report.siiProfile.sources && report.siiProfile.sources.length > 0 && (
                      <div className="inline-actions" style={{ gap: 10 }}>
                        {report.siiProfile.sources.slice(0, 2).map((src, i) => (
                          <a
                            key={i}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link"
                          >
                            Fuente SII <ExternalLink size={12} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="stack" style={{ gap: 6 }}>
                    <div className="croma-section-label">Giros registrados</div>
                    {report.siiProfile.activities.length ? (
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 16,
                          display: "grid",
                          gap: 5,
                          color: "#4c515c",
                        }}
                      >
                        {report.siiProfile.activities.slice(0, 4).map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">Sin giros registrados aún.</p>
                    )}
                  </div>
                </div>
              )}

              {/* CMF Sanctions */}
              {report && report.cmfSanctions.items.length > 0 && (
                <div className="sf-audit-block">
                  <div className="croma-section-label">
                    Sanciones CMF ({report.cmfSanctions.total})
                  </div>
                  <div className="stack" style={{ gap: 8 }}>
                    {report.cmfSanctions.items.slice(0, 5).map((item) => (
                      <div className="sanction-row" key={item.id}>
                        <span>
                          <strong>Res. {item.resolutionNumber ?? item.id}</strong> (
                          {item.issuedAt ?? "—"}) — {item.subject}
                        </span>
                        {(item.documentUrl || item.sourceUrl) && (
                          <a
                            href={item.documentUrl || item.sourceUrl || "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link"
                            style={{ flex: "none" }}
                          >
                            PDF <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* PJUD Samples */}
              {report && report.pjud.samples && report.pjud.samples.length > 0 && (
                <div className="sf-audit-block">
                  <div
                    className="croma-section-label"
                    style={{ display: "flex", alignItems: "center", gap: 6 }}
                  >
                    <Scale size={13} />
                    Muestra de causas PJUD
                  </div>
                  <div className="stack" style={{ gap: 7 }}>
                    {report.pjud.samples.slice(0, 4).map((sample, idx) => (
                      <div key={idx} className="sanction-row">
                        <span>
                          <strong>{sample.caseNumber ?? "Causa"}</strong>
                          {sample.court ? ` · ${sample.court}` : ""}
                          {sample.caseTitle ? ` — ${sample.caseTitle}` : ""}
                        </span>
                        {sample.rulingDate && (
                          <span className="muted tabular-nums" style={{ flex: "none" }}>
                            {sample.rulingDate}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
                </>
              )}

              {/* TAB 2: DOCUMENTOS Y CUENTA BANCARIA */}
              {detailTab === "commercial" && (
                <>
              {/* Commercial Documents History */}
              <div className="stack" style={{ gap: 12 }}>
                <div className="alert-row" style={{ flexWrap: "wrap" }}>
                  <div
                    className="croma-section-label"
                    style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}
                  >
                    <FileText size={13} />
                    Documentos y relación comercial ({docStats.count})
                  </div>
                  <div className="inline-actions tabular-nums" style={{ fontSize: 12 }}>
                    <span className="muted">
                      Por pagar:{" "}
                      <strong style={{ color: "var(--ink)" }}>
                        {formatCLP(docStats.openBalance)}
                      </strong>
                    </span>
                    <span className="muted">
                      Pagado:{" "}
                      <strong style={{ color: "#217654" }}>
                        {formatCLP(docStats.totalPaid)}
                      </strong>
                    </span>
                    {docStats.factoringCount > 0 && (
                      <span className="micro-tag micro-tag-danger" style={{ marginTop: 0 }}>
                        {docStats.factoringCount} en Factoring
                      </span>
                    )}
                  </div>
                </div>

                {selected.documents.length === 0 ? (
                  <p className="muted">
                    Aún no hay facturas ni boletas registradas para este proveedor.
                  </p>
                ) : (
                  <div className="stack" style={{ gap: 7 }}>
                    {selected.documents.slice(0, 6).map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        className="capture-row"
                        onClick={() => openDocument(doc.id)}
                      >
                        <div className="inline-actions" style={{ gap: 8 }}>
                          <strong className="tabular-nums" style={{ fontSize: 12.5 }}>
                            {doc.docType} #{doc.folio ?? "S/N"}
                          </strong>
                          <span className="muted tabular-nums" style={{ fontSize: 11.5 }}>
                            {formatDateCL(doc.issueDate)}
                          </span>
                          {doc.isFactoringCeded && (
                            <span
                              className="micro-tag micro-tag-danger"
                              style={{ marginTop: 0 }}
                            >
                              Cedida{doc.factoringEntity ? ` · ${doc.factoringEntity}` : ""}
                            </span>
                          )}
                        </div>
                        <div className="inline-actions">
                          <strong className="tabular-nums">
                            {formatCLP(doc.totalAmount)}
                          </strong>
                          <StatusBadge status={doc.status} />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Bank Account Form */}
              <form onSubmit={handleSaveBankInfo} className="sf-audit-block">
                <div className="sf-section-heading">
                  <div className="sf-icon-heading">
                    <Landmark size={16} />
                    <h3>Cuenta bancaria para nómina</h3>
                  </div>
                  {bankSavedMsg && (
                    <span
                      className="sf-verified"
                      style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}
                    >
                      <CheckCircle2 size={14} /> {bankSavedMsg}
                    </span>
                  )}
                </div>

                <div className="three-col-grid">
                  <label className="field">
                    Banco
                    <select
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                    >
                      <option value="">Seleccionar banco…</option>
                      {CHILEAN_BANKS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                      {bankName && !CHILEAN_BANKS.includes(bankName) && (
                        <option value={bankName}>{bankName}</option>
                      )}
                    </select>
                  </label>
                  <label className="field">
                    Tipo de cuenta
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value)}
                    >
                      {ACCOUNT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Número de cuenta
                    <input
                      type="text"
                      placeholder="Ej: 00-76539813-40"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      className="tabular-nums"
                    />
                  </label>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    disabled={savingBank || !bankName || !accountNumber.trim()}
                    type="submit"
                    className="btn btn-dark btn-sm"
                  >
                    <Save size={13} />
                    {savingBank ? "Guardando…" : "Guardar cuenta"}
                  </button>
                </div>
              </form>
                </>
              )}

              {/* TAB 3: MALLA SOCIETARIA */}
              {detailTab === "graph" && (
                <>
                  {!graph ? (
                    <div className="empty" style={{ padding: "28px 16px" }}>
                      <Network size={24} color="#2656d9" />
                      <strong style={{ color: "var(--ink)" }}>
                        Explorar socios y empresas relacionadas
                      </strong>
                      <p className="muted" style={{ maxWidth: 380 }}>
                        Explora socios y empresas relacionadas en 2 niveles para detectar
                        conflictos de interés o sociedades vinculadas.
                      </p>
                      <button
                        type="button"
                        disabled={loadingGraph}
                        onClick={() => void handleExploreGraph(false)}
                        className="btn btn-dark btn-sm"
                      >
                        <Network size={13} />
                        {loadingGraph ? "Consultando…" : "Cargar malla societaria"}
                      </button>
                    </div>
                  ) : (
                <div className="stack" style={{ gap: 14 }} ref={graphRef}>
                  <div className="sf-section-heading">
                    <div>
                      <div
                        className="croma-section-label"
                        style={{ color: "var(--blue)", marginBottom: 2 }}
                      >
                        Malla societaria · Socios y empresas relacionadas
                      </div>
                      <p className="muted">
                        {graph.nodes.length} entidades y socios identificados
                      </p>
                    </div>
                    <button
                      disabled={loadingGraph}
                      onClick={() => handleExploreGraph(true)}
                      className="text-link"
                    >
                      Refrescar
                    </button>
                  </div>

                  <div className="sf-network">
                    <div className="sf-network-node">
                      <Building2 size={17} color="#2656d9" />
                      <div>
                        <small>Proveedor consultado · {graph.rootRut}</small>
                        <strong>{graph.rootName}</strong>
                      </div>
                    </div>

                    {graph.nodes.filter((n) => n.depth === 1).length === 0 ? (
                      <p className="muted" style={{ marginTop: 8 }}>
                        No se encontraron socios públicos publicados para este RUT.
                      </p>
                    ) : (
                      <ul>
                        {graph.nodes
                          .filter((n) => n.depth === 1)
                          .map((node) => {
                            const children = graph.edges
                              .filter((e) => e.from === node.id)
                              .map((e) =>
                                graph.nodes.find((n) => n.id === e.to && n.depth === 2)
                              )
                              .filter(Boolean);
                            return (
                              <li key={node.id}>
                                <div className="sf-network-node">
                                  {node.type === "partner_company" ? (
                                    <Building2 size={16} color="#2656d9" />
                                  ) : (
                                    <User size={16} color="#666a73" />
                                  )}
                                  <div style={{ flex: 1 }}>
                                    <small>
                                      {node.type === "partner_company"
                                        ? "Empresa socia"
                                        : "Socio persona natural"}
                                      {node.rut ? ` · ${node.rut}` : ""}
                                      {node.siiSummary ? ` · ${node.siiSummary}` : ""}
                                    </small>
                                    <strong>{node.name}</strong>
                                  </div>
                                  {node.riskLevel && node.riskLevel !== "UNKNOWN" && (
                                    <RiskBadge level={node.riskLevel} />
                                  )}
                                </div>
                                {children.length > 0 && (
                                  <ul>
                                    {children.map(
                                      (child) =>
                                        child && (
                                          <li key={child.id}>
                                            <div className="sf-network-node">
                                              <Building2 size={15} />
                                              <div>
                                                <small>
                                                  Empresa relacionada (Nivel 2)
                                                  {child.rut ? ` · ${child.rut}` : ""}
                                                </small>
                                                <strong>{child.name}</strong>
                                              </div>
                                            </div>
                                          </li>
                                        )
                                    )}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                      </ul>
                    )}
                  </div>
                </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
