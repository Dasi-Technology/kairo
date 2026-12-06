"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  BookOpen,
  CheckCircle2,
  Download,
  Layers,
  Plus,
  RefreshCw,
  Shield,
} from "lucide-react";
import {
  formatAccountTypeLabel,
  formatAuditActionLabel,
  formatCLP,
  formatDateCL,
  formatRoleLabel,
} from "@/lib/format";
import { useKairo } from "@/components/KairoContext";
import { PageHeading } from "@/components/KairoUi";

interface AccountItem {
  id: string;
  code: string;
  name: string;
  type: string;
  categoryMap: string | null;
}

interface CostCenterItem {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

interface JournalEntryItem {
  id: string;
  entryNumber: number;
  date: string;
  gloss: string;
  sourceType: string;
  status: string;
  exportedFormat: string | null;
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
  lines: Array<{
    id: string;
    description: string;
    counterpartyRut: string | null;
    debit: number;
    credit: number;
    account: { code: string; name: string };
    costCenter: { code: string; name: string } | null;
  }>;
}

interface AuditLogItem {
  id: string;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

export default function AccountingPage() {
  const { refreshKey, notify } = useKairo();

  const [tab, setTab] = useState<"entries" | "accounts" | "cost_centers" | "audit">(
    "entries"
  );
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenterItem[]>([]);
  const [entries, setEntries] = useState<JournalEntryItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [summary, setSummary] = useState({
    entriesCount: 0,
    pendingDocsCount: 0,
    totalDebit: 0,
    totalCredit: 0,
    allBalanced: true,
  });
  const [busy, setBusy] = useState(false);

  // Forms
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState("EXPENSE");
  const [accCat, setAccCat] = useState("");

  const [ccCode, setCcCode] = useState("");
  const [ccName, setCcName] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);

  const loadAll = useCallback(async () => {
    const [accRes, auditRes] = await Promise.all([
      fetch("/api/accounting", { cache: "no-store" }),
      fetch("/api/audit?limit=80", { cache: "no-store" }),
    ]);
    if (accRes.ok) {
      const d = await accRes.json();
      setAccounts(d.accounts ?? []);
      setCostCenters(d.costCenters ?? []);
      setEntries(d.entries ?? []);
      if (d.summary) setSummary(d.summary);
    }
    if (auditRes.ok) {
      const a = await auditRes.json();
      setAuditLogs(a.logs ?? []);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshKey]);

  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from(".acc-summary-strip", {
          y: 6,
          opacity: 0.4,
          duration: 0.28,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }, rootRef);
      return () => ctx.revert();
    });
    return () => media.revert();
  }, []);

  async function handleGenerateEntries() {
    setBusy(true);
    try {
      const res = await fetch("/api/accounting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "GENERATE_ENTRIES" }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Error centralizando documentos.");
        return;
      }
      notify(
        `Centralización completa: ${data.created} nuevo(s) asiento(s) generado(s).`
      );
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleExportErp(
    format: "NUBOX" | "SOFTLAND" | "DEFONTANA" | "STANDARD_CSV"
  ) {
    setBusy(true);
    try {
      const res = await fetch("/api/accounting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "EXPORT_ERP", format }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify(err.error || "Error exportando asientos.");
        return;
      }
      const blob = await res.blob();
      const filename =
        res.headers.get("X-Export-Filename") || `kairo-${format.toLowerCase()}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exportado en formato ${format} (${filename}).`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CREATE_ACCOUNT",
        code: accCode,
        name: accName,
        type: accType,
        categoryMap: accCat || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      notify(d.error || "No se pudo crear cuenta.");
      return;
    }
    setAccCode("");
    setAccName("");
    setAccCat("");
    notify("Cuenta agregada al plan contable.");
    await loadAll();
  }

  async function handleCreateCostCenter(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CREATE_COST_CENTER",
        code: ccCode,
        name: ccName,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      notify(d.error || "No se pudo crear centro de costo.");
      return;
    }
    setCcCode("");
    setCcName("");
    notify("Centro de costo creado.");
    await loadAll();
  }

  return (
    <div ref={rootRef}>
      <PageHeading
        title="Contabilidad y puente ERP"
        description="Plan de cuentas chileno, centros de costo, centralización automática y exportación a Nubox, Softland y Defontana."
        action={
          <button
            disabled={busy}
            onClick={handleGenerateEntries}
            className="btn btn-dark"
          >
            <RefreshCw size={14} className={busy ? "spin" : ""} />
            Centralizar documentos{" "}
            {summary.pendingDocsCount > 0 ? `(${summary.pendingDocsCount})` : ""}
          </button>
        }
      />

      {/* Franja compacta: Balance contable + Exportación ERP */}
      <div className="panel acc-summary-strip">
        <div className="acc-summary-left">
          <span>
            Asientos: <strong className="tabular-nums">{summary.entriesCount}</strong>
          </span>
          {summary.allBalanced && (
            <span className="plain-pill success-pill">
              <CheckCircle2 size={12} /> Partida doble cuadrada
            </span>
          )}
          <span className="muted tabular-nums">
            Debe: <strong style={{ color: "var(--ink)" }}>{formatCLP(summary.totalDebit)}</strong> ·{" "}
            Haber: <strong style={{ color: "var(--ink)" }}>{formatCLP(summary.totalCredit)}</strong>
          </span>
        </div>

        <div className="inline-actions">
          <span className="muted" style={{ fontSize: 11.5, marginRight: 2 }}>
            Exportar ERP:
          </span>
          {(
            [
              { id: "NUBOX", label: "Nubox" },
              { id: "SOFTLAND", label: "Softland" },
              { id: "DEFONTANA", label: "Defontana" },
              { id: "STANDARD_CSV", label: "CSV Estándar" },
            ] as const
          ).map((erp) => (
            <button
              key={erp.id}
              disabled={busy}
              onClick={() => handleExportErp(erp.id)}
              className="btn btn-secondary btn-sm"
            >
              <Download size={12} color="#2656d9" />
              {erp.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Tabs Panel */}
      <div className="panel" style={{ overflow: "hidden" }}>
        <div className="tabs">
          {(
            [
              { id: "entries", label: "Asientos contables", icon: BookOpen },
              { id: "accounts", label: "Plan de cuentas", icon: Layers },
              { id: "cost_centers", label: "Centros de costo", icon: Layers },
              { id: "audit", label: "Registro de auditoría", icon: Shield },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={"tab" + (tab === t.id ? " active" : "")}
              >
                <Icon size={13} style={{ marginRight: 5 }} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab: Asientos */}
        {tab === "entries" && (
          <div className="card-padded">
            {entries.length === 0 ? (
              <p className="empty">
                No hay asientos todavía. Haz clic en <strong>Centralizar documentos</strong>.
              </p>
            ) : (
              entries.map((e) => (
                <article key={e.id} className="panel journal-card">
                  <div className="journal-head">
                    <div className="inline-actions" style={{ gap: 8 }}>
                      <strong className="tabular-nums">Asiento #{e.entryNumber}</strong>
                      <span className="muted">·</span>
                      <span>{e.gloss}</span>
                    </div>
                    <div className="inline-actions" style={{ gap: 8 }}>
                      <span className="muted tabular-nums">{formatDateCL(e.date)}</span>
                      {e.exportedFormat && (
                        <span className="plain-pill badge-SCHEDULED">
                          Exportado {e.exportedFormat}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Cuenta</th>
                          <th>Descripción</th>
                          <th>CC / RUT</th>
                          <th className="num">Debe</th>
                          <th className="num">Haber</th>
                        </tr>
                      </thead>
                      <tbody>
                        {e.lines.map((l) => (
                          <tr key={l.id}>
                            <td className="tabular-nums">
                              <strong>
                                {l.account.code} — {l.account.name}
                              </strong>
                            </td>
                            <td>{l.description}</td>
                            <td className="muted tabular-nums">
                              {l.costCenter?.code ? `${l.costCenter.code} · ` : ""}
                              {l.counterpartyRut ?? "—"}
                            </td>
                            <td className="num">
                              {l.debit > 0 ? formatCLP(l.debit) : "—"}
                            </td>
                            <td className="num">
                              {l.credit > 0 ? formatCLP(l.credit) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))
            )}
          </div>
        )}

        {/* Tab: Plan de Cuentas */}
        {tab === "accounts" && (
          <div className="card-padded">
            <form onSubmit={handleCreateAccount} className="five-col-grid">
              <label className="field">
                Código
                <input
                  required
                  placeholder="Ej. 510301"
                  value={accCode}
                  onChange={(e) => setAccCode(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Nombre cuenta
                <input
                  required
                  placeholder="Nombre cuenta"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                />
              </label>
              <label className="field">
                Tipo
                <select value={accType} onChange={(e) => setAccType(e.target.value)}>
                  <option value="EXPENSE">Gasto</option>
                  <option value="ASSET">Activo</option>
                  <option value="LIABILITY">Pasivo</option>
                  <option value="INCOME">Ingreso</option>
                  <option value="EQUITY">Patrimonio</option>
                </select>
              </label>
              <label className="field">
                Categoría (opc.)
                <input
                  placeholder="Categoría mapeada"
                  value={accCat}
                  onChange={(e) => setAccCat(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-dark">
                <Plus size={14} /> Agregar
              </button>
            </form>

            <div
              className="table-scroll"
              style={{ border: "1px solid var(--line)", borderRadius: 9 }}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Cuenta</th>
                    <th>Tipo</th>
                    <th>Categoría automática</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <span className="micro-tag-code">{a.code}</span>
                      </td>
                      <td>
                        <strong>{a.name}</strong>
                      </td>
                      <td className="muted">{formatAccountTypeLabel(a.type)}</td>
                      <td className="muted">{a.categoryMap ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab: Centros de Costo */}
        {tab === "cost_centers" && (
          <div className="card-padded">
            <form
              onSubmit={handleCreateCostCenter}
              className="three-col-grid"
              style={{ alignItems: "end" }}
            >
              <label className="field">
                Código
                <input
                  required
                  placeholder="Ej. CC-OBRA-2"
                  value={ccCode}
                  onChange={(e) => setCcCode(e.target.value)}
                />
              </label>
              <label className="field">
                Nombre del centro de costo
                <input
                  required
                  placeholder="Ej. Obra Puerto Varas"
                  value={ccName}
                  onChange={(e) => setCcName(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-dark">
                <Plus size={14} /> Crear centro de costo
              </button>
            </form>

            <div className="three-col-grid">
              {costCenters.map((cc) => (
                <div key={cc.id} className="panel card-padded" style={{ gap: 6 }}>
                  <div>
                    <span className="micro-tag-code">{cc.code}</span>
                  </div>
                  <strong style={{ fontSize: 14 }}>{cc.name}</strong>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab: Audit Log */}
        {tab === "audit" && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Usuario / Rol</th>
                  <th>Acción</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="muted tabular-nums" style={{ whiteSpace: "nowrap" }}>
                      {new Date(log.createdAt).toLocaleString("es-CL")}
                    </td>
                    <td>
                      <strong>{log.userName}</strong>{" "}
                      <span className={`role-pill role-${log.userRole}`}>
                        {formatRoleLabel(log.userRole)}
                      </span>
                    </td>
                    <td>
                      <span className="plain-pill">{formatAuditActionLabel(log.action)}</span>
                    </td>
                    <td className="muted">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
