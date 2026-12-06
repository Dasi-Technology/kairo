"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { TeamManagementPanel } from "@/components/TeamManagementPanel";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Save,
  Shield,
  ShieldCheck,
  Smartphone,
  Zap,
} from "lucide-react";
import { useKairo } from "@/components/KairoContext";
import { PageHeading } from "@/components/KairoUi";

interface WhatsAppLogEntry {
  time: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
}

interface WhatsAppSessionData {
  status: "DISCONNECTED" | "DISCONNECT_REQUESTED" | "QR_READY" | "CONNECTED";
  phoneNumber: string | null;
  accountName: string | null;
  qrDataUrl: string | null;
  logs: WhatsAppLogEntry[];
  updatedAt: string;
}

type SettingsTab = "company" | "whatsapp" | "team";

export default function SettingsPage() {
  const { notify, triggerRefresh, user } = useKairo();

  const [tab, setTab] = useState<SettingsTab>("company");
  const [session, setSession] = useState<WhatsAppSessionData | null>(null);
  const [busy, setBusy] = useState(false);

  const [legalName, setLegalName] = useState("Constructora Andes SpA");
  const [rut, setRut] = useState("76.842.190-0");
  const [activeUserName, setActiveUserName] = useState("Luis Francisco Barra");
  const [defaultPayrollBank, setDefaultPayrollBank] = useState("banco_estado");
  const [payerAccountNumber, setPayerAccountNumber] = useState("00-76842190-01");
  const [payrollDelimiter, setPayrollDelimiter] = useState(";");
  const [payrollRutFormat, setPayrollRutFormat] = useState("clean");
  const [initialCashBalance, setInitialCashBalance] = useState("24850000");
  const [ocThresholdClp, setOcThresholdClp] = useState("2500000");
  const [foodPolicyLimitClp, setFoodPolicyLimitClp] = useState("35000");
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const userRole = user?.role ?? null;

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.settings) {
        setLegalName(data.settings.legalName);
        setRut(data.settings.rut);
        setActiveUserName(data.settings.activeUserName);
        setDefaultPayrollBank(data.settings.defaultPayrollBank);
        setPayerAccountNumber(data.settings.payerAccountNumber ?? "00-76842190-01");
        setPayrollDelimiter(data.settings.payrollDelimiter ?? ";");
        setPayrollRutFormat(data.settings.payrollRutFormat ?? "clean");
        setInitialCashBalance(String(data.settings.initialCashBalance ?? 24850000));
        setOcThresholdClp(String(data.settings.ocThresholdClp));
        setFoodPolicyLimitClp(String(data.settings.foodPolicyLimitClp));
      }
    } catch {
      // ignore
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/session", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.session) setSession(data.session);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadSettings();
    void loadSession();
    const timer = setInterval(() => void loadSession(), 2500);
    return () => clearInterval(timer);
  }, [loadSession, loadSettings]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSavedNotice(null);
    setSettingsError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legalName,
          rut,
          activeUserName,
          defaultPayrollBank,
          payerAccountNumber,
          payrollDelimiter,
          payrollRutFormat,
          initialCashBalance: Number(initialCashBalance),
          ocThresholdClp: Number(ocThresholdClp),
          foodPolicyLimitClp: Number(foodPolicyLimitClp),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setSavedNotice("Configuración guardada.");
        notify("Configuración de empresa guardada");
        triggerRefresh();
      } else {
        setSettingsError(
          json.error || "No tienes permisos para guardar la configuración."
        );
      }
    } catch {
      setSettingsError("Error de conexión al guardar la configuración.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    try {
      const res = await fetch("/api/whatsapp/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DISCONNECT" }),
      });
      const data = await res.json();
      if (data.session) setSession(data.session);
      notify("Desvinculación de WhatsApp solicitada");
      triggerRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLogs() {
    await fetch("/api/whatsapp/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CLEAR_LOGS" }),
    });
    await loadSession();
  }

  const isConnected = session?.status === "CONNECTED";
  const isReadOnlySettings = userRole !== null && userRole !== "ADMIN";

  return (
    <div className="settings-clean">
      <PageHeading
        title="Configuración"
        description="Datos de la empresa, políticas de aprobación, integración WhatsApp y control de accesos."
        action={
          <Link href="/automations" className="btn btn-secondary">
            <Zap size={14} />
            Automatizaciones
          </Link>
        }
      />

      {/* Navegación por pestañas para evitar sobrecarga vertical */}
      <div className="auto-subbar">
        <div className="segmented" role="tablist" aria-label="Secciones de configuración">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "company"}
            onClick={() => setTab("company")}
            className={tab === "company" ? "active" : ""}
          >
            <Building2 size={13} />
            Empresa y políticas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "whatsapp"}
            onClick={() => setTab("whatsapp")}
            className={tab === "whatsapp" ? "active" : ""}
          >
            <MessageSquare size={13} />
            WhatsApp
            <span
              className="mini-dot"
              style={{ background: isConnected ? "#28805c" : "#c28b45", marginLeft: 2 }}
            />
          </button>
          {userRole === "ADMIN" && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "team"}
              onClick={() => setTab("team")}
              className={tab === "team" ? "active" : ""}
            >
              <Shield size={13} />
              Equipo y roles
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: Perfil de Empresa y Políticas */}
      {tab === "company" && (
        <form onSubmit={handleSaveSettings} className="panel card-padded">
          <div
            className="alert-row"
            style={{
              flexWrap: "wrap",
              paddingBottom: 14,
              borderBottom: "1px solid var(--line)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span className="company-icon" style={{ width: 34, height: 34 }}>
                <Building2 size={17} />
              </span>
              <div>
                <h2>Cuenta de empresa y políticas</h2>
                <p className="muted">
                  Parámetros usados en nóminas bancarias, conciliación y motor de reglas.
                </p>
              </div>
            </div>
            {savedNotice && (
              <span className="plain-pill success-pill">
                <CheckCircle2 size={13} /> {savedNotice}
              </span>
            )}
            {settingsError && (
              <span className="plain-pill badge-BLOCKED">{settingsError}</span>
            )}
          </div>

          <fieldset
            disabled={isReadOnlySettings}
            className="stack"
            style={{ border: 0, padding: 0, margin: 0 }}
          >
            <div className="three-col-grid">
              <label className="field">
                Razón social
                <input
                  required
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                />
              </label>
              <label className="field">
                RUT empresa
                <input
                  required
                  value={rut}
                  onChange={(e) => setRut(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Usuario responsable
                <input
                  required
                  value={activeUserName}
                  onChange={(e) => setActiveUserName(e.target.value)}
                />
              </label>
            </div>

            <div
              className="stack"
              style={{ paddingTop: 14, borderTop: "1px solid var(--line)" }}
            >
              <div
                className="croma-section-label"
                style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}
              >
                <ShieldCheck size={14} />
                Tesorería, nómina bancaria y límites de política
              </div>
              <div className="three-col-grid">
                <label className="field">
                  Banco pagador (plantilla)
                  <select
                    value={defaultPayrollBank}
                    onChange={(e) => setDefaultPayrollBank(e.target.value)}
                  >
                    <option value="banco_estado">BancoEstado (Pago Masivo)</option>
                    <option value="banco_chile">Banco de Chile (TEF Masiva)</option>
                    <option value="santander">Banco Santander (Office Banking)</option>
                    <option value="bci">BCI Empresas</option>
                    <option value="custom">Personalizado</option>
                  </select>
                </label>
                <label className="field">
                  Cuenta de cargo empresa
                  <input
                    value={payerAccountNumber}
                    onChange={(e) => setPayerAccountNumber(e.target.value)}
                    placeholder="Ej: 00-76842190-01"
                    className="tabular-nums"
                  />
                </label>
                <label className="field">
                  Saldo inicial de caja (CLP)
                  <input
                    type="number"
                    value={initialCashBalance}
                    onChange={(e) => setInitialCashBalance(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
                <label className="field">
                  Separador CSV nómina
                  <select
                    value={payrollDelimiter}
                    onChange={(e) => setPayrollDelimiter(e.target.value)}
                  >
                    <option value=";">Punto y coma ( ; )</option>
                    <option value=",">Coma ( , )</option>
                  </select>
                </label>
                <label className="field">
                  Formato RUT en nómina
                  <select
                    value={payrollRutFormat}
                    onChange={(e) => setPayrollRutFormat(e.target.value)}
                  >
                    <option value="clean">Sin puntos (76539813-4)</option>
                    <option value="formatted">Con puntos (76.539.813-4)</option>
                  </select>
                </label>
                <label className="field">
                  Umbral Orden de Compra (CLP)
                  <input
                    type="number"
                    min={0}
                    value={ocThresholdClp}
                    onChange={(e) => setOcThresholdClp(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
                <label className="field">
                  Tope gasto alimentación (CLP)
                  <input
                    type="number"
                    min={0}
                    value={foodPolicyLimitClp}
                    onChange={(e) => setFoodPolicyLimitClp(e.target.value)}
                    className="tabular-nums"
                  />
                </label>
              </div>
            </div>
          </fieldset>

          <div className="form-actions">
            {userRole && userRole !== "ADMIN" ? (
              <div
                className="alert"
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Lock size={14} />
                Solo el Administrador puede modificar la configuración de la empresa.
              </div>
            ) : (
              <button disabled={savingSettings} type="submit" className="btn btn-dark">
                <Save size={14} />
                {savingSettings ? "Guardando…" : "Guardar cambios"}
              </button>
            )}
          </div>
        </form>
      )}

      {/* TAB 2: Conexión Real de WhatsApp */}
      {tab === "whatsapp" && (
        <section className="panel card-padded">
          <div
            className="alert-row"
            style={{
              flexWrap: "wrap",
              paddingBottom: 14,
              borderBottom: "1px solid var(--line)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="metric-icon mint"
                style={{ width: 34, height: 34, borderRadius: 8 }}
              >
                <MessageSquare size={17} />
              </span>
              <div>
                <h2>WhatsApp para boletas y facturas</h2>
                <p className="muted">
                  Vincula tu número para reenviar fotos o PDFs directo a tu bandeja.
                </p>
              </div>
            </div>

            <span className={"badge " + (isConnected ? "badge-APPROVED" : "badge-REVIEW")}>
              <i />
              {isConnected ? "Sesión iniciada" : "Sin vincular"}
            </span>
          </div>

          {isConnected ? (
            <div className="alert-row" style={{ flexWrap: "wrap" }}>
              <div className="stack" style={{ gap: 4 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <CheckCircle2 size={17} color="#217654" />
                  <strong>{session?.accountName ?? "WhatsApp conectado"}</strong>
                </div>
                <p className="muted tabular-nums">
                  Número vinculado: {session?.phoneNumber ?? "—"} · Acepta fotos
                  (JPG/PNG/WebP) y PDFs hasta 10 MB.
                </p>
              </div>

              <button
                disabled={busy}
                onClick={handleDisconnect}
                className="btn btn-danger"
              >
                <LogOut size={14} />
                Desvincular WhatsApp
              </button>
            </div>
          ) : (
            <div className="qr-grid">
              <div className="qr-stage">
                {session?.qrDataUrl ? (
                  <img
                    src={session.qrDataUrl}
                    alt="Código QR de WhatsApp"
                  />
                ) : session?.status === "DISCONNECTED" ? (
                  <div className="qr-placeholder">
                    <MessageSquare size={24} />
                    <strong style={{ color: "var(--ink)" }}>
                      Canal de WhatsApp sin vincular
                    </strong>
                    <span>
                      Cuando el servicio de mensajería esté disponible, aquí aparecerá el
                      código QR para enlazar tu número.
                    </span>
                  </div>
                ) : (
                  <div className="qr-placeholder">
                    <Loader2 size={24} className="spin" />
                    <strong style={{ color: "var(--ink)" }}>
                      Generando código QR…
                    </strong>
                    <span>Preparando conexión segura con WhatsApp.</span>
                  </div>
                )}
              </div>

              <div className="stack" style={{ gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Smartphone size={17} color="#575b64" />
                  <h3>Cómo vincular tu WhatsApp</h3>
                </div>
                <ol className="guide" style={{ marginBottom: 4 }}>
                  <li>
                    Abre <b>WhatsApp</b> en tu teléfono.
                  </li>
                  <li>
                    Ve a <b>Configuración → Dispositivos vinculados</b>.
                  </li>
                  <li>
                    Toca <b>Vincular un dispositivo</b> y escanea este código QR.
                  </li>
                </ol>
                <p className="muted">
                  El código QR se renueva automáticamente cada ~20 segundos y esta pantalla
                  cambiará a <strong>Sesión iniciada</strong> apenas escanees.
                </p>
              </div>
            </div>
          )}

          <div
            className="stack"
            style={{ gap: 8, paddingTop: 14, borderTop: "1px solid var(--line)" }}
          >
            <div className="alert-row">
              <span className="croma-section-label" style={{ margin: 0 }}>
                Actividad del canal ({session?.logs?.length ?? 0})
              </span>
              {(session?.logs?.length ?? 0) > 0 && (
                <button className="text-link" onClick={handleClearLogs}>
                  Limpiar
                </button>
              )}
            </div>

            <div className="log-console">
              {!(session?.logs?.length) ? (
                <div className="log-line">
                  <span className="muted">Sin eventos registrados todavía.</span>
                </div>
              ) : (
                session.logs.map((entry, idx) => (
                  <div className="log-line" key={`${entry.time}-${idx}`}>
                    <span className="muted tabular-nums" style={{ flex: "none" }}>
                      {entry.time}
                    </span>
                    <span className={`log-dot ${entry.level}`} />
                    <span
                      style={{
                        color:
                          entry.level === "error"
                            ? "#9b3727"
                            : entry.level === "warn"
                            ? "#8d611f"
                            : "var(--ink)",
                      }}
                    >
                      {entry.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: Equipo y Roles */}
      {tab === "team" && userRole === "ADMIN" && <TeamManagementPanel />}
    </div>
  );
}
