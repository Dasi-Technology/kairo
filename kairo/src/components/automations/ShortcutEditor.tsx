"use client";

import React, { useState, useMemo } from "react";
import {
  ArrowLeft,
  Play,
  FlaskConical,
  Save,
  Trash2,
  Plus,
  ChevronUp,
  ChevronDown,
  X,
  Search,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Loader2,
  SlidersHorizontal,
  GitBranch,
  Zap,
} from "lucide-react";
import {
  ACTION_CATALOG,
  AP_STATUS_OPTIONS,
  ActionBlock,
  ActionType,
  AutomationShortcutDTO,
  CHANNEL_OPTIONS,
  CONDITION_CATALOG,
  CROMA_LEVEL_OPTIONS,
  ConditionBlock,
  ConditionType,
  PAYKU_METHOD_OPTIONS,
  ROLE_OPTIONS,
  RunExecutionResult,
  ShortcutColor,
  ShortcutIcon,
  StepExecutionTrace,
  TARGET_STATUS_OPTIONS,
  TONE_OPTIONS,
  TRIGGER_CATALOG,
  TRIGGER_TIMING_OPTIONS,
  TriggerType,
} from "@/lib/automation-shortcuts";
import { formatCLP } from "@/lib/format";
import {
  InlineNumberPill,
  InlineSelectPill,
  InlineTextPill,
  InlineTogglePill,
  MacSwitch,
  SHORTCUT_COLORS,
  SHORTCUT_COLOR_STYLES,
  SHORTCUT_ICONS,
  ShortcutGlyph,
} from "./ShortcutVisuals";

interface ShortcutEditorProps {
  shortcut: AutomationShortcutDTO;
  isNew?: boolean;
  onBack: () => void;
  onSaved: (saved: AutomationShortcutDTO) => void;
  onDeleted: (id: string) => void;
}

type LibraryTab = "actions" | "conditions" | "triggers";

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function StepTraceTray({ trace }: { trace?: StepExecutionTrace }) {
  if (!trace) return null;

  const pillClass =
    trace.status === "EXECUTED" || trace.status === "MATCHED"
      ? "success-pill"
      : trace.status === "FILTERED"
      ? "badge-REVIEW"
      : "";

  return (
    <div className="auto-trace-tray">
      <div className="auto-trace-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 540 }}>
          {trace.status === "EMPTY" || trace.status === "SKIPPED" ? (
            <AlertTriangle size={14} color="#858a93" />
          ) : (
            <CheckCircle2 size={14} color="#217654" />
          )}
          <span>{trace.summary}</span>
        </span>
        <span className={`plain-pill tabular-nums ${pillClass}`}>
          {trace.kind === "CONDITION"
            ? `${trace.countBefore} → ${trace.countAfter}`
            : `${trace.countAfter} elem.`}
        </span>
      </div>

      {trace.items && trace.items.length > 0 && (
        <div className="auto-trace-list">
          {trace.items.map((item) => (
            <div key={`${trace.stepId}-${item.id}`} className="auto-trace-item">
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: "block", fontSize: 12 }}>{item.label}</strong>
                <span className="muted" style={{ fontSize: 11 }}>
                  {item.detail}
                </span>
              </div>
              <div className="inline-actions" style={{ flex: "none" }}>
                {typeof item.amount === "number" && (
                  <strong className="tabular-nums">{formatCLP(item.amount)}</strong>
                )}
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-link"
                    style={{ fontSize: 11.5 }}
                  >
                    Abrir <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ShortcutEditor({
  shortcut,
  isNew = false,
  onBack,
  onSaved,
  onDeleted,
}: ShortcutEditorProps) {
  const [name, setName] = useState(shortcut.name);
  const [description, setDescription] = useState(shortcut.description ?? "");
  const [icon, setIcon] = useState<ShortcutIcon>(shortcut.icon);
  const [color, setColor] = useState<ShortcutColor>(shortcut.color);
  const [enabled, setEnabled] = useState(shortcut.enabled);
  const [triggerType, setTriggerType] = useState<TriggerType>(shortcut.triggerType);
  const [triggerConfig, setTriggerConfig] = useState<Record<string, string | number | boolean>>(
    shortcut.triggerConfig
  );
  const [conditions, setConditions] = useState<ConditionBlock[]>(shortcut.conditions);
  const [actions, setActions] = useState<ActionBlock[]>(shortcut.actions);

  const [persistedId, setPersistedId] = useState<string | null>(isNew ? null : shortcut.id);
  const [dirty, setDirty] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [runningMode, setRunningMode] = useState<"real" | "dry" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("actions");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [runResult, setRunResult] = useState<RunExecutionResult | null>(null);

  const accent = SHORTCUT_COLOR_STYLES[color] ?? SHORTCUT_COLOR_STYLES.blue;

  const traceByStepId = useMemo(() => {
    const map = new Map<string, StepExecutionTrace>();
    if (runResult) {
      for (const s of runResult.steps) {
        map.set(s.stepId, s);
      }
    }
    return map;
  }, [runResult]);

  function markDirty() {
    setDirty(true);
    setFeedback(null);
  }

  async function saveRule(): Promise<AutomationShortcutDTO | null> {
    const cleanName = name.trim();
    if (!cleanName) {
      setFeedback({ kind: "error", text: "Ponle un nombre a tu atajo antes de guardar." });
      return null;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name: cleanName,
        description: description.trim() || null,
        icon,
        color,
        enabled,
        triggerType,
        triggerConfig,
        conditions,
        actions,
      };

      const res = persistedId
        ? await fetch(`/api/automations/rules/${persistedId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/automations/rules", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.rule) {
        setFeedback({ kind: "error", text: data.error || "No se pudo guardar el atajo." });
        return null;
      }

      setPersistedId(data.rule.id);
      setDirty(false);
      onSaved(data.rule);
      setFeedback({ kind: "ok", text: "Atajo guardado correctamente." });
      return data.rule as AutomationShortcutDTO;
    } catch {
      setFeedback({ kind: "error", text: "Error de conexión al guardar." });
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleRun(dryRun: boolean) {
    let targetId = persistedId;
    if (!targetId || dirty) {
      const saved = await saveRule();
      if (!saved) return;
      targetId = saved.id;
    }

    setRunningMode(dryRun ? "dry" : "real");
    setFeedback(null);
    try {
      const res = await fetch(`/api/automations/rules/${targetId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.result) {
        setFeedback({ kind: "error", text: data.error || "No se pudo ejecutar el atajo." });
        return;
      }
      setRunResult(data.result);
      setFeedback({
        kind: "ok",
        text: dryRun
          ? `Vista previa completada: ${data.result.summary}`
          : `Ejecución completada: ${data.result.summary}`,
      });
    } catch {
      setFeedback({ kind: "error", text: "Error de conexión al ejecutar el atajo." });
    } finally {
      setRunningMode(null);
    }
  }

  async function handleDelete() {
    if (!persistedId) {
      onBack();
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/automations/rules/${persistedId}`, { method: "DELETE" });
      if (res.ok) {
        onDeleted(persistedId);
      } else {
        setFeedback({ kind: "error", text: "No se pudo eliminar el atajo." });
      }
    } finally {
      setDeleting(false);
    }
  }

  function selectTrigger(nextType: TriggerType) {
    const def = TRIGGER_CATALOG.find((t) => t.type === nextType);
    setTriggerType(nextType);
    setTriggerConfig({ ...(def?.defaultConfig ?? {}) });
    setRunResult(null);
    markDirty();
  }

  function addCondition(type: ConditionType) {
    const def = CONDITION_CATALOG.find((c) => c.type === type);
    setConditions((prev) => [
      ...prev,
      { id: uid("cond"), type, config: { ...(def?.defaultConfig ?? {}) } },
    ]);
    markDirty();
  }

  function updateConditionConfig(id: string, key: string, val: string | number | boolean) {
    setConditions((prev) =>
      prev.map((c) => (c.id === id ? { ...c, config: { ...c.config, [key]: val } } : c))
    );
    markDirty();
  }

  function removeCondition(id: string) {
    setConditions((prev) => prev.filter((c) => c.id !== id));
    markDirty();
  }

  function moveCondition(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= conditions.length) return;
    setConditions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    markDirty();
  }

  function addAction(type: ActionType) {
    const def = ACTION_CATALOG.find((a) => a.type === type);
    setActions((prev) => [
      ...prev,
      { id: uid("act"), type, config: { ...(def?.defaultConfig ?? {}) } },
    ]);
    markDirty();
  }

  function updateActionConfig(id: string, key: string, val: string | number | boolean) {
    setActions((prev) =>
      prev.map((a) => (a.id === id ? { ...a, config: { ...a.config, [key]: val } } : a))
    );
    markDirty();
  }

  function removeAction(id: string) {
    setActions((prev) => prev.filter((a) => a.id !== id));
    markDirty();
  }

  function moveAction(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= actions.length) return;
    setActions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    markDirty();
  }

  const triggerDef = TRIGGER_CATALOG.find((t) => t.type === triggerType) ?? TRIGGER_CATALOG[0];

  const q = search.trim().toLowerCase();
  const filteredActions = ACTION_CATALOG.filter(
    (item) =>
      !q ||
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );
  const filteredConditions = CONDITION_CATALOG.filter(
    (item) =>
      !q ||
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );
  const filteredTriggers = TRIGGER_CATALOG.filter(
    (item) =>
      !q ||
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );

  function renderTriggerSentence() {
    switch (triggerType) {
      case "AR_INVOICE_DUE":
        return (
          <p className="auto-step-sentence">
            Cuando una <strong>factura por cobrar</strong> esté
            <InlineSelectPill
              value={String(triggerConfig.timing ?? "PRE_DUE_3D")}
              options={TRIGGER_TIMING_OPTIONS}
              color="blue"
              onChange={(v) => {
                setTriggerConfig({ ...triggerConfig, timing: v });
                markDirty();
              }}
            />
          </p>
        );
      case "AP_INVOICE_RECEIVED":
        return (
          <p className="auto-step-sentence">
            Cuando exista una <strong>factura de proveedor</strong> en estado
            <InlineSelectPill
              value={String(triggerConfig.status ?? "PENDING")}
              options={AP_STATUS_OPTIONS}
              color="amber"
              onChange={(v) => {
                setTriggerConfig({ ...triggerConfig, status: v });
                markDirty();
              }}
            />
          </p>
        );
      case "FUND_CLOSING_SOON":
        return (
          <p className="auto-step-sentence">
            Cuando un <strong>fondo por rendir abierto</strong> cierre en menos de
            <InlineNumberPill
              value={Number(triggerConfig.windowDays ?? 15)}
              min={1}
              suffix="días"
              color="emerald"
              onChange={(v) => {
                setTriggerConfig({ ...triggerConfig, windowDays: v });
                markDirty();
              }}
            />
            y tenga saldo pendiente
          </p>
        );
      case "PRE_PAYROLL_CHECK":
        return (
          <p className="auto-step-sentence">
            Antes de liberar <strong>nómina bancaria</strong>, revisar proveedores con evaluación de riesgo mayor a
            <InlineNumberPill
              value={Number(triggerConfig.staleDays ?? 7)}
              min={1}
              suffix="días"
              color="rose"
              onChange={(v) => {
                setTriggerConfig({ ...triggerConfig, staleDays: v });
                markDirty();
              }}
            />
          </p>
        );
      case "BANK_UNMATCHED":
        return (
          <p className="auto-step-sentence">
            Cuando existan <strong>movimientos bancarios sin conciliar</strong> con más de
            <InlineNumberPill
              value={Number(triggerConfig.olderThanDays ?? 3)}
              min={1}
              suffix="días"
              color="cyan"
              onChange={(v) => {
                setTriggerConfig({ ...triggerConfig, olderThanDays: v });
                markDirty();
              }}
            />
            de antigüedad
          </p>
        );
    }
  }

  function renderConditionSentence(cond: ConditionBlock) {
    switch (cond.type) {
      case "EXCLUDE_NETTING":
        return (
          <p className="auto-step-sentence">
            Si el cliente <strong>NO tiene cruce de saldos (Netting)</strong> activo con cuentas por pagar
          </p>
        );
      case "EXCLUDE_PROMISED":
        return (
          <p className="auto-step-sentence">
            Si el cliente <strong>NO tiene una promesa de pago vigente</strong>
          </p>
        );
      case "COOLDOWN_HOURS":
        return (
          <p className="auto-step-sentence">
            Si no se ha enviado recordatorio en las últimas
            <InlineNumberPill
              value={Number(cond.config.hours ?? 24)}
              min={1}
              suffix="horas"
              color="slate"
              onChange={(v) => updateConditionConfig(cond.id, "hours", v)}
            />
          </p>
        );
      case "MIN_AMOUNT":
        return (
          <p className="auto-step-sentence">
            Si el monto es mayor o igual a
            <InlineNumberPill
              value={Number(cond.config.amount ?? 500000)}
              min={0}
              step={10000}
              prefix="$"
              wide
              color="amber"
              onChange={(v) => updateConditionConfig(cond.id, "amount", v)}
            />
            CLP
          </p>
        );
      case "MAX_AMOUNT":
        return (
          <p className="auto-step-sentence">
            Si el monto es menor o igual a
            <InlineNumberPill
              value={Number(cond.config.amount ?? 150000)}
              min={0}
              step={10000}
              prefix="$"
              wide
              color="emerald"
              onChange={(v) => updateConditionConfig(cond.id, "amount", v)}
            />
            CLP
          </p>
        );
      case "HAS_NO_PO":
        return (
          <p className="auto-step-sentence">
            Si la factura <strong>NO tiene Orden de Compra (OC)</strong> registrada
          </p>
        );
      case "CROMA_RISK_IS":
        return (
          <p className="auto-step-sentence">
            Si el nivel de riesgo del proveedor es
            <InlineSelectPill
              value={String(cond.config.level ?? "HIGH")}
              options={CROMA_LEVEL_OPTIONS}
              color="rose"
              onChange={(v) => updateConditionConfig(cond.id, "level", v)}
            />
          </p>
        );
    }
  }

  function renderActionSentence(act: ActionBlock) {
    switch (act.type) {
      case "GENERATE_PAYKU_LINK":
        return (
          <p className="auto-step-sentence">
            Generar <strong>link de cobro Payku</strong> habilitando
            <InlineSelectPill
              value={Number(act.config.paymentMethod ?? 99)}
              options={PAYKU_METHOD_OPTIONS}
              color="emerald"
              onChange={(v) => updateActionConfig(act.id, "paymentMethod", Number(v))}
            />
          </p>
        );
      case "SEND_COLLECTION_REMINDER":
        return (
          <p className="auto-step-sentence">
            Enviar <strong>recordatorio de cobranza</strong> por
            <InlineSelectPill
              value={String(act.config.channel ?? "WHATSAPP")}
              options={CHANNEL_OPTIONS}
              color="blue"
              onChange={(v) => updateActionConfig(act.id, "channel", v)}
            />
            con tono
            <InlineSelectPill
              value={String(act.config.tone ?? "FORMAL")}
              options={TONE_OPTIONS}
              color="slate"
              onChange={(v) => updateActionConfig(act.id, "tone", v)}
            />
          </p>
        );
      case "SEND_FUND_PORTAL_REMINDER":
        return (
          <p className="auto-step-sentence">
            Enviar enlace seguro al <strong>Portal de Rendiciones</strong> por
            <InlineSelectPill
              value={String(act.config.channel ?? "WHATSAPP")}
              options={CHANNEL_OPTIONS.slice(0, 2)}
              color="emerald"
              onChange={(v) => updateActionConfig(act.id, "channel", v)}
            />
          </p>
        );
      case "FLAG_OR_BLOCK_DOCUMENT":
        return (
          <p className="auto-step-sentence">
            Cambiar estado del documento a
            <InlineSelectPill
              value={String(act.config.targetStatus ?? "REVIEW")}
              options={TARGET_STATUS_OPTIONS}
              color="amber"
              onChange={(v) => updateActionConfig(act.id, "targetStatus", v)}
            />
            y registrar en auditoría
          </p>
        );
      case "RUN_CROMA_VERIFICATION":
        return (
          <p className="auto-step-sentence">
            Verificar antecedentes oficiales (SII, CMF y PJUD) y
            <InlineTogglePill
              checked={Boolean(act.config.blockHighRisk)}
              trueLabel="bloquear pagos de riesgo alto"
              falseLabel="solo alertar sin bloquear"
              color="rose"
              onChange={(v) => updateActionConfig(act.id, "blockHighRisk", v)}
            />
          </p>
        );
      case "CREATE_AUDIT_ALERT":
        return (
          <p className="auto-step-sentence">
            Notificar a
            <InlineSelectPill
              value={String(act.config.targetRole ?? "TREASURER")}
              options={ROLE_OPTIONS}
              color="slate"
              onChange={(v) => updateActionConfig(act.id, "targetRole", v)}
            />
            con el mensaje
            <InlineTextPill
              value={String(act.config.note ?? "")}
              placeholder="Ej: Revisar facturas retenidas"
              color="slate"
              onChange={(v) => updateActionConfig(act.id, "note", v)}
            />
          </p>
        );
    }
  }

  return (
    <div className="auto-page">
      {/* Studio Toolbar */}
      <div className="panel auto-editor-bar">
        <div className="auto-editor-left">
          <button
            type="button"
            onClick={onBack}
            className="btn btn-secondary btn-sm"
          >
            <ArrowLeft size={14} />
            Atajos
          </button>

          <i className="divider" />

          <div className="auto-picker-wrap">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              title="Cambiar ícono y color del atajo"
              aria-label="Cambiar apariencia del atajo"
              className={`auto-squircle auto-squircle-md ${accent.tone}`}
            >
              <ShortcutGlyph icon={icon} size={16} />
            </button>

            {pickerOpen && (
              <div className="auto-picker-popover">
                <div className="alert-row">
                  <span className="croma-section-label" style={{ margin: 0 }}>
                    Apariencia
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="auto-mini-icon-btn"
                    aria-label="Cerrar selector"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="auto-color-swatches">
                  {SHORTCUT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setColor(c);
                        markDirty();
                      }}
                      title={SHORTCUT_COLOR_STYLES[c].label}
                      aria-label={SHORTCUT_COLOR_STYLES[c].label}
                      className={
                        `auto-swatch ${SHORTCUT_COLOR_STYLES[c].tone}` +
                        (color === c ? " is-selected" : "")
                      }
                    />
                  ))}
                </div>

                <div className="auto-icon-grid">
                  {SHORTCUT_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => {
                        setIcon(ic);
                        markDirty();
                      }}
                      className={
                        "auto-icon-choice" + (icon === ic ? " is-selected" : "")
                      }
                    >
                      <ShortcutGlyph icon={ic} size={15} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="auto-editor-titles">
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                markDirty();
              }}
              placeholder="Nombre del atajo…"
              aria-label="Nombre del atajo"
              className="auto-title-input"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                markDirty();
              }}
              placeholder="Descripción breve (opcional)…"
              aria-label="Descripción del atajo"
              className="auto-desc-input"
            />
          </div>
        </div>

        <div className="auto-editor-actions">
          <div className="auto-status-box">
            <span>{enabled ? "Activo" : "Pausado"}</span>
            <MacSwitch
              checked={enabled}
              onChange={(next) => {
                setEnabled(next);
                markDirty();
              }}
            />
          </div>

          <button
            type="button"
            disabled={runningMode !== null || saving}
            onClick={() => void handleRun(true)}
            title="Previsualizar qué registros coinciden sin aplicar cambios"
            className="btn btn-secondary btn-sm"
          >
            {runningMode === "dry" ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <FlaskConical size={13} />
            )}
            Vista previa
          </button>

          <button
            type="button"
            disabled={runningMode !== null || saving}
            onClick={() => void handleRun(false)}
            className="btn btn-emerald btn-sm"
          >
            {runningMode === "real" ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Play size={13} />
            )}
            Ejecutar
          </button>

          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void saveRule()}
            className="btn btn-dark btn-sm"
          >
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            Guardar
          </button>

          {persistedId && (
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              title="Eliminar atajo"
              aria-label="Eliminar atajo"
              className="auto-mini-icon-btn is-danger"
              style={{ width: 30, height: 30 }}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={(feedback.kind === "ok" ? "alert-success" : "alert-danger") + " alert-row"}
          role="status"
          style={{ display: "flex" }}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="icon-button"
            aria-label="Cerrar mensaje"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Split-Pane Studio: Flow Canvas (Left) + Block Inspector (Right) */}
      <div className="auto-studio">
        <div className="auto-canvas">
          <div className="auto-flow-stack">
            {/* BLOCK 1: CUANDO */}
            <div className="auto-step-card">
              <div className="auto-step-head">
                <div className="auto-step-head-left">
                  <span
                    className={`auto-squircle auto-squircle-sm ${
                      SHORTCUT_COLOR_STYLES[triggerDef.color].tone
                    }`}
                  >
                    <ShortcutGlyph icon={triggerDef.icon} size={14} />
                  </span>
                  <span className="auto-step-tag">Cuando</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {triggerDef.category}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLibraryTab("triggers")}
                  className="text-link"
                  style={{ fontSize: 11.5 }}
                >
                  Cambiar disparador
                </button>
              </div>

              {renderTriggerSentence()}
              <StepTraceTray trace={traceByStepId.get("trigger")} />
            </div>

            {/* Connector */}
            <div className="auto-connector">
              <div className="auto-connector-line" />
              <span className="auto-connector-pill">Si cumple</span>
              <div className="auto-connector-line" />
            </div>

            {/* BLOCK 2: CONDICIONES */}
            {conditions.length === 0 ? (
              <button
                type="button"
                onClick={() => setLibraryTab("conditions")}
                className="auto-empty-slot"
              >
                <SlidersHorizontal size={14} />
                <span>Sin filtros extra · Clic para agregar condición &ldquo;Si…&rdquo;</span>
              </button>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {conditions.map((cond, idx) => {
                  const def = CONDITION_CATALOG.find((c) => c.type === cond.type);
                  const cStyle = SHORTCUT_COLOR_STYLES[def?.color ?? "slate"];
                  return (
                    <div key={cond.id} className="auto-step-card">
                      <div className="auto-step-head">
                        <div className="auto-step-head-left">
                          <span className={`auto-squircle auto-squircle-sm ${cStyle.soft}`}>
                            <ShortcutGlyph icon={def?.icon ?? "zap"} size={14} />
                          </span>
                          <span className="auto-step-tag is-soft">
                            {idx === 0 ? "Si" : "Y si"}
                          </span>
                          <span className="muted" style={{ fontSize: 12 }}>
                            {def?.shortLabel ?? cond.type}
                          </span>
                        </div>

                        <div className="auto-step-controls">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveCondition(idx, -1)}
                            className="auto-mini-icon-btn"
                            title="Subir"
                            aria-label="Subir condición"
                          >
                            <ChevronUp size={14} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === conditions.length - 1}
                            onClick={() => moveCondition(idx, 1)}
                            className="auto-mini-icon-btn"
                            title="Bajar"
                            aria-label="Bajar condición"
                          >
                            <ChevronDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCondition(cond.id)}
                            className="auto-mini-icon-btn is-danger"
                            title="Quitar condición"
                            aria-label="Quitar condición"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>

                      {renderConditionSentence(cond)}
                      <StepTraceTray trace={traceByStepId.get(cond.id)} />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Connector */}
            <div className="auto-connector">
              <div className="auto-connector-line" />
              <span className="auto-connector-pill is-dark">Entonces hacer</span>
              <div className="auto-connector-line" />
            </div>

            {/* BLOCK 3: ACCIONES */}
            {actions.length === 0 ? (
              <button
                type="button"
                onClick={() => setLibraryTab("actions")}
                className="auto-empty-slot is-accent"
              >
                <Plus size={15} />
                <span>Agrega al menos una acción desde el panel derecho</span>
              </button>
            ) : (
              <div>
                {actions.map((act, idx) => {
                  const def = ACTION_CATALOG.find((a) => a.type === act.type);
                  const aStyle = SHORTCUT_COLOR_STYLES[def?.color ?? "blue"];
                  return (
                    <React.Fragment key={act.id}>
                      {idx > 0 && (
                        <div className="auto-connector" style={{ padding: 0 }}>
                          <div className="auto-connector-line" />
                        </div>
                      )}
                      <div className="auto-step-card">
                        <div className="auto-step-head">
                          <div className="auto-step-head-left">
                            <span className={`auto-squircle auto-squircle-sm ${aStyle.tone}`}>
                              <ShortcutGlyph icon={def?.icon ?? "zap"} size={14} />
                            </span>
                            <span className="muted tabular-nums" style={{ fontSize: 11.5 }}>
                              Paso {idx + 1}
                            </span>
                            <strong style={{ fontSize: 12.5 }}>
                              {def?.shortLabel ?? act.type}
                            </strong>
                          </div>

                          <div className="auto-step-controls">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveAction(idx, -1)}
                              className="auto-mini-icon-btn"
                              title="Subir paso"
                              aria-label="Subir acción"
                            >
                              <ChevronUp size={14} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === actions.length - 1}
                              onClick={() => moveAction(idx, 1)}
                              className="auto-mini-icon-btn"
                              title="Bajar paso"
                              aria-label="Bajar acción"
                            >
                              <ChevronDown size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeAction(act.id)}
                              className="auto-mini-icon-btn is-danger"
                              title="Quitar acción"
                              aria-label="Quitar acción"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>

                        {renderActionSentence(act)}
                        <StepTraceTray trace={traceByStepId.get(act.id)} />
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            <p className="muted" style={{ textAlign: "center", marginTop: 14, fontSize: 11.5 }}>
              Haz clic en cualquier bloque del catálogo derecho para sumarlo al flujo.
            </p>
          </div>
        </div>

        {/* RIGHT: Inspector & Catalog */}
        <aside className="panel auto-inspector">
          <div className="auto-inspector-head">
            <label className="search-box">
              <Search size={14} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar bloques…"
              />
            </label>

            <div className="segmented" style={{ width: "100%" }}>
              <button
                type="button"
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => setLibraryTab("actions")}
                className={libraryTab === "actions" ? "active" : ""}
              >
                <Zap size={12} />
                Acciones
              </button>
              <button
                type="button"
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => setLibraryTab("conditions")}
                className={libraryTab === "conditions" ? "active" : ""}
              >
                <GitBranch size={12} />
                Filtros
              </button>
              <button
                type="button"
                style={{ flex: 1, justifyContent: "center" }}
                onClick={() => setLibraryTab("triggers")}
                className={libraryTab === "triggers" ? "active" : ""}
              >
                Cuando
              </button>
            </div>
          </div>

          <div className="auto-inspector-list">
            {libraryTab === "actions" &&
              filteredActions.map((item) => {
                const compatible =
                  !item.compatibleTriggers || item.compatibleTriggers.includes(triggerType);
                const style = SHORTCUT_COLOR_STYLES[item.color];
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addAction(item.type)}
                    className={"auto-block-btn" + (!compatible ? " is-dimmed" : "")}
                  >
                    <span className={`auto-squircle auto-squircle-sm ${style.tone}`}>
                      <ShortcutGlyph icon={item.icon} size={14} />
                    </span>
                    <span className="auto-block-btn-main">
                      <span className="auto-block-btn-title">
                        <span>{item.shortLabel}</span>
                        <Plus size={13} />
                      </span>
                      <span className="auto-block-btn-desc">{item.description}</span>
                    </span>
                  </button>
                );
              })}

            {libraryTab === "conditions" &&
              filteredConditions.map((item) => {
                const compatible =
                  !item.compatibleTriggers || item.compatibleTriggers.includes(triggerType);
                const style = SHORTCUT_COLOR_STYLES[item.color];
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addCondition(item.type)}
                    className={"auto-block-btn" + (!compatible ? " is-dimmed" : "")}
                  >
                    <span className={`auto-squircle auto-squircle-sm ${style.soft}`}>
                      <ShortcutGlyph icon={item.icon} size={14} />
                    </span>
                    <span className="auto-block-btn-main">
                      <span className="auto-block-btn-title">
                        <span>{item.shortLabel}</span>
                        <Plus size={13} />
                      </span>
                      <span className="auto-block-btn-desc">{item.description}</span>
                    </span>
                  </button>
                );
              })}

            {libraryTab === "triggers" &&
              filteredTriggers.map((item) => {
                const active = item.type === triggerType;
                const style = SHORTCUT_COLOR_STYLES[item.color];
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => selectTrigger(item.type)}
                    className={"auto-block-btn" + (active ? " is-active" : "")}
                  >
                    <span className={`auto-squircle auto-squircle-sm ${style.tone}`}>
                      <ShortcutGlyph icon={item.icon} size={14} />
                    </span>
                    <span className="auto-block-btn-main">
                      <span className="auto-block-btn-title">
                        <span>{item.shortLabel}</span>
                      </span>
                      <span className="auto-block-btn-desc">{item.description}</span>
                    </span>
                  </button>
                );
              })}
          </div>
        </aside>
      </div>
    </div>
  );
}
