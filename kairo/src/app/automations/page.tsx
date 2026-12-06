"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Play,
  Loader2,
  Clock,
  CheckCircle2,
  SlidersHorizontal,
  ArrowRight,
  Sparkles,
  History,
  LayoutGrid,
  X,
} from "lucide-react";
import {
  AutomationShortcutDTO,
  SHORTCUT_TEMPLATES,
  ShortcutTemplate,
  summarizeTrigger,
} from "@/lib/automation-shortcuts";
import { PageHeading, StatusBadge } from "@/components/KairoUi";
import {
  MacSwitch,
  SHORTCUT_COLOR_STYLES,
  ShortcutGlyph,
} from "@/components/automations/ShortcutVisuals";
import { ShortcutEditor } from "@/components/automations/ShortcutEditor";

interface RecentRunItem {
  id: string;
  type: string;
  status: string;
  createdBy: string | null;
  createdAt: string;
  completedAt: string | null;
  result: {
    ruleName?: string;
    summary?: string;
    sentCount?: number;
    fundsReminded?: number;
    flaggedSuppliers?: number;
    matchedCount?: number;
  } | null;
}

type ActiveTab = "shortcuts" | "gallery" | "history";

function createBlankShortcut(): AutomationShortcutDTO {
  return {
    id: `draft-${Date.now()}`,
    name: "Nuevo atajo financiero",
    description: "",
    icon: "zap",
    color: "blue",
    enabled: true,
    triggerType: "AR_INVOICE_DUE",
    triggerConfig: { timing: "PRE_DUE_3D" },
    conditions: [{ id: "cond-init-1", type: "EXCLUDE_NETTING", config: {} }],
    actions: [
      {
        id: "act-init-1",
        type: "SEND_COLLECTION_REMINDER",
        config: { channel: "WHATSAPP", tone: "FORMAL" },
      },
    ],
    runCount: 0,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunSummary: null,
    createdBy: null,
    updatedAt: new Date().toISOString(),
  };
}

function formatRelativeDate(iso: string | null) {
  if (!iso) return "Sin ejecuciones";
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "Hace un momento";
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Hace ${diffH} h`;
  return d.toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AutomationsContent() {
  const searchParams = useSearchParams();
  const [rules, setRules] = useState<AutomationShortcutDTO[]>([]);
  const [recentRuns, setRecentRuns] = useState<RecentRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ActiveTab>("shortcuts");

  const [editing, setEditing] = useState<{
    shortcut: AutomationShortcutDTO;
    isNew: boolean;
  } | null>(null);

  const [runningId, setRunningId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/automations/rules", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setRules(data.rules ?? []);
      setRecentRuns(data.recentRuns ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get("action") === "new") {
      setEditing({ shortcut: createBlankShortcut(), isNew: true });
    }
  }, [searchParams]);

  async function toggleEnabled(rule: AutomationShortcutDTO, next: boolean) {
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: next } : r)));
    const res = await fetch(`/api/automations/rules/${rule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    });
    if (!res.ok) {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !next } : r)));
      setToast({ kind: "error", text: "No se pudo cambiar el estado del atajo." });
    }
  }

  async function quickRun(rule: AutomationShortcutDTO) {
    setRunningId(rule.id);
    setToast(null);
    try {
      const res = await fetch(`/api/automations/rules/${rule.id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ kind: "error", text: data.error || "No se pudo ejecutar el atajo." });
      } else {
        setToast({
          kind: "ok",
          text: `${rule.name}: ${data.result?.summary ?? "Ejecutado correctamente."}`,
        });
        await loadData();
      }
    } finally {
      setRunningId(null);
    }
  }

  function openFromTemplate(tpl: ShortcutTemplate) {
    setEditing({
      isNew: true,
      shortcut: {
        id: `draft-${tpl.key}-${Date.now()}`,
        name: tpl.name,
        description: tpl.description,
        icon: tpl.icon,
        color: tpl.color,
        enabled: true,
        triggerType: tpl.triggerType,
        triggerConfig: { ...tpl.triggerConfig },
        conditions: tpl.conditions.map((c) => ({ ...c, config: { ...c.config } })),
        actions: tpl.actions.map((a) => ({ ...a, config: { ...a.config } })),
        runCount: 0,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunSummary: null,
        createdBy: null,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  if (editing) {
    return (
      <ShortcutEditor
        shortcut={editing.shortcut}
        isNew={editing.isNew}
        onBack={() => {
          setEditing(null);
          void loadData();
        }}
        onSaved={(saved) => {
          setRules((prev) => {
            const exists = prev.some((r) => r.id === saved.id);
            return exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
          });
          setEditing({ shortcut: saved, isNew: false });
        }}
        onDeleted={(id) => {
          setRules((prev) => prev.filter((r) => r.id !== id));
          setEditing(null);
          setToast({ kind: "ok", text: "Atajo eliminado." });
        }}
      />
    );
  }

  const activeCount = rules.filter((r) => r.enabled).length;
  const totalRuns = rules.reduce((acc, r) => acc + r.runCount, 0);

  return (
    <div className="auto-page">
      <PageHeading
        title="Automatizaciones"
        description="Reglas automáticas de tipo Cuando pasa X → Si cumple Y → Entonces hacer Z para cobranza, rendiciones y control preventivo."
        action={
          <button
            type="button"
            onClick={() => setEditing({ shortcut: createBlankShortcut(), isNew: true })}
            className="btn btn-dark"
          >
            <Plus size={15} />
            Nuevo atajo
          </button>
        }
      />

      {/* Segmented Navigation + Compact Stats */}
      <div className="auto-subbar">
        <div className="segmented" role="tablist" aria-label="Secciones de automatizaciones">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "shortcuts"}
            onClick={() => setTab("shortcuts")}
            className={tab === "shortcuts" ? "active" : ""}
          >
            <LayoutGrid size={13} />
            <span>Mis atajos</span>
            <span className="muted tabular-nums">({rules.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "gallery"}
            onClick={() => setTab("gallery")}
            className={tab === "gallery" ? "active" : ""}
          >
            <Sparkles size={13} />
            <span>Plantillas</span>
            <span className="muted tabular-nums">({SHORTCUT_TEMPLATES.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            onClick={() => setTab("history")}
            className={tab === "history" ? "active" : ""}
          >
            <History size={13} />
            <span>Historial</span>
            <span className="muted tabular-nums">({recentRuns.length})</span>
          </button>
        </div>

        <div className="auto-stats-inline">
          <span className="auto-stat-item">
            <i className="auto-dot-live" />
            <strong>{activeCount}</strong> activos
          </span>
          <span className="auto-stat-item">
            <Clock size={13} />
            <strong>{totalRuns}</strong> ejecuciones
          </span>
        </div>
      </div>

      {toast && (
        <div
          className={(toast.kind === "ok" ? "alert-success" : "alert-danger") + " alert-row"}
          role="status"
          style={{ display: "flex" }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <CheckCircle2 size={15} />
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="icon-button"
            aria-label="Cerrar aviso"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* TAB 1: MIS ATAJOS */}
      {tab === "shortcuts" && (
        <>
          {loading ? (
            <div className="auto-grid">
              {[1, 2, 3].map((k) => (
                <div key={k} className="panel card-padded" style={{ minHeight: 184 }}>
                  <div className="skeleton-bar" style={{ width: 38, height: 38, borderRadius: 10 }} />
                  <div className="skeleton-bar" style={{ width: "68%" }} />
                  <div className="skeleton-bar" style={{ width: "90%", height: 10 }} />
                </div>
              ))}
            </div>
          ) : rules.length === 0 ? (
            <div className="panel empty" style={{ padding: "44px 24px" }}>
              <span className="auto-ghost-icon">
                <SlidersHorizontal size={18} />
              </span>
              <strong style={{ color: "var(--ink)", fontSize: 14 }}>
                Aún no tienes atajos configurados
              </strong>
              <p className="muted" style={{ maxWidth: 420 }}>
                Crea tu primera regla desde cero o usa una plantilla lista para cobrar
                con Payku, vigilar riesgo de proveedores o recordar cierres de fondos.
              </p>
              <div className="inline-actions" style={{ justifyContent: "center", marginTop: 4 }}>
                <button
                  type="button"
                  onClick={() => setEditing({ shortcut: createBlankShortcut(), isNew: true })}
                  className="btn btn-dark btn-sm"
                >
                  <Plus size={14} />
                  Crear atajo
                </button>
                <button
                  type="button"
                  onClick={() => setTab("gallery")}
                  className="btn btn-secondary btn-sm"
                >
                  Ver plantillas
                </button>
              </div>
            </div>
          ) : (
            <div className="auto-grid">
              {rules.map((rule) => {
                const style = SHORTCUT_COLOR_STYLES[rule.color] ?? SHORTCUT_COLOR_STYLES.blue;
                const isRunning = runningId === rule.id;
                return (
                  <div
                    key={rule.id}
                    onClick={() => setEditing({ shortcut: rule, isNew: false })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setEditing({ shortcut: rule, isNew: false });
                      }
                    }}
                    className={"auto-card" + (!rule.enabled ? " is-paused" : "")}
                  >
                    <div className="auto-card-body">
                      <div className="auto-card-top">
                        <span className={`auto-squircle ${style.tone}`}>
                          <ShortcutGlyph icon={rule.icon} size={18} />
                        </span>

                        <div className="auto-card-controls">
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={(e) => {
                              e.stopPropagation();
                              void quickRun(rule);
                            }}
                            title="Ejecutar atajo ahora"
                            aria-label={`Ejecutar ${rule.name}`}
                            className="auto-play-btn"
                          >
                            {isRunning ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <Play size={13} />
                            )}
                          </button>
                          <MacSwitch
                            checked={rule.enabled}
                            onChange={(next) => toggleEnabled(rule, next)}
                            label={`Activar ${rule.name}`}
                          />
                        </div>
                      </div>

                      <div>
                        <h3 className="auto-card-title">{rule.name}</h3>
                        <p className="auto-card-desc">
                          {summarizeTrigger(rule.triggerType, rule.triggerConfig)}
                        </p>
                      </div>

                      <div className="auto-pills-row">
                        <span className={`auto-chip ${style.soft}`}>1 disparador</span>
                        {rule.conditions.length > 0 && (
                          <span className="auto-chip">
                            {rule.conditions.length}{" "}
                            {rule.conditions.length === 1 ? "filtro" : "filtros"}
                          </span>
                        )}
                        <span className="auto-chip">
                          {rule.actions.length}{" "}
                          {rule.actions.length === 1 ? "acción" : "acciones"}
                        </span>
                      </div>
                    </div>

                    <div className="auto-card-foot">
                      <span className="tabular-nums">
                        {rule.lastRunAt ? formatRelativeDate(rule.lastRunAt) : "Listo para ejecutar"}
                      </span>
                      <span className="auto-card-link">
                        Editar flujo
                        <ArrowRight size={13} />
                      </span>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => setEditing({ shortcut: createBlankShortcut(), isNew: true })}
                className="auto-ghost-card"
              >
                <span className="auto-ghost-icon">
                  <Plus size={18} />
                </span>
                <strong style={{ fontSize: 12.5, color: "var(--ink)" }}>
                  Crear nuevo atajo
                </strong>
                <span className="muted" style={{ maxWidth: 210, fontSize: 11.5 }}>
                  Combina disparadores, condiciones y acciones en segundos
                </span>
              </button>
            </div>
          )}
        </>
      )}

      {/* TAB 2: PLANTILLAS */}
      {tab === "gallery" && (
        <div className="auto-grid">
          {SHORTCUT_TEMPLATES.map((tpl) => {
            const style = SHORTCUT_COLOR_STYLES[tpl.color] ?? SHORTCUT_COLOR_STYLES.blue;
            return (
              <article key={tpl.key} className="auto-card auto-card-static">
                <div className="auto-card-body">
                  <div className="auto-card-top">
                    <span className={`auto-squircle auto-squircle-md ${style.tone}`}>
                      <ShortcutGlyph icon={tpl.icon} size={17} />
                    </span>
                    <span className="plain-pill tabular-nums">
                      {tpl.conditions.length} filtros · {tpl.actions.length} acciones
                    </span>
                  </div>

                  <div>
                    <h3 className="auto-card-title">{tpl.name}</h3>
                    <p className="auto-card-desc">{tpl.description}</p>
                  </div>

                  <div className="auto-template-flow">
                    <strong>Disparador:</strong>{" "}
                    {summarizeTrigger(tpl.triggerType, tpl.triggerConfig)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openFromTemplate(tpl)}
                  className="btn btn-dark btn-sm"
                  style={{ width: "100%" }}
                >
                  <Plus size={14} />
                  Usar plantilla
                </button>
              </article>
            );
          })}
        </div>
      )}

      {/* TAB 3: HISTORIAL */}
      {tab === "history" && (
        <div className="panel" style={{ overflow: "hidden" }}>
          {recentRuns.length === 0 ? (
            <p className="empty">
              Todavía no se han ejecutado atajos. Presiona el botón ▶ en cualquiera de tus
              atajos para ver el resultado aquí.
            </p>
          ) : (
            <div>
              {recentRuns.map((run) => (
                <div key={run.id} className="auto-history-row">
                  <div className="stack" style={{ gap: 3, minWidth: 0 }}>
                    <div className="inline-actions" style={{ gap: 8 }}>
                      <strong>
                        {run.result?.ruleName ?? run.type.replace(/^SHORTCUT:/, "")}
                      </strong>
                      <StatusBadge status={run.status === "COMPLETED" ? "APPROVED" : run.status} />
                    </div>
                    <p className="muted">
                      {run.result?.summary ??
                        (run.result?.sentCount !== undefined
                          ? `${run.result.sentCount} recordatorio(s) de cobranza gestionados.`
                          : "Ejecución completada.")}
                    </p>
                  </div>
                  <div className="auto-history-meta">
                    <div>{formatRelativeDate(run.createdAt)}</div>
                    <div>{run.createdBy ?? "Sistema"}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AutomationsPage() {
  return (
    <Suspense fallback={<div className="empty">Cargando automatizaciones…</div>}>
      <AutomationsContent />
    </Suspense>
  );
}
