"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
  ExternalLink,
  PauseCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { formatCLP, formatDateCL } from "@/lib/format";
import { copyToClipboard } from "@/lib/clipboard";
import { validateRutMod11 } from "@/lib/deterministic";
import { useKairo } from "@/components/KairoContext";
import { Modal, PageHeading, StatusBadge } from "@/components/KairoUi";

interface ArItem {
  id: string;
  folio: string | null;
  issueDate: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  daysOverdue: number;
  agingBucket: string;
  promisedPayDate: string | null;
  lastReminderAt: string | null;
  reminderCount: number;
  collectionNotes: string | null;
  counterparty: {
    id: string;
    name: string;
    rut: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
  };
  paykuPayments?: Array<{
    id: string;
    kind: string;
    orderId: string;
    paykuId: string | null;
    paymentUrl: string | null;
    amount: number;
    status: string;
    paidAt?: string | null;
    createdAt: string;
  }>;
}

interface ArSummary {
  totalReceivable: number;
  overdueTotal: number;
  promisedTotal: number;
  collectedTotal: number;
  dsoDays: number;
  aging: {
    current: number;
    days1to30: number;
    days31to60: number;
    days60plus: number;
  };
  items: ArItem[];
}

export default function ReceivablesPage() {
  const { refreshKey, triggerRefresh, notify } = useKairo();

  const [summary, setSummary] = useState<ArSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "OVERDUE" | "PAID">("OPEN");

  // Modales
  const [showCreate, setShowCreate] = useState(false);
  const [newRut, setNewRut] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newFolio, setNewFolio] = useState("");
  const [newTotal, setNewTotal] = useState("");
  const [newDueDate, setNewDueDate] = useState(() => {
    const d = new Date(Date.now() + 30 * 86400000);
    return d.toISOString().slice(0, 10);
  });

  const [reminderPreview, setReminderPreview] = useState<{
    customer: string;
    message: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const [promiseDoc, setPromiseDoc] = useState<ArItem | null>(null);
  const [promiseDate, setPromiseDate] = useState("");
  const [promiseNote, setPromiseNote] = useState("");

  const [payDoc, setPayDoc] = useState<ArItem | null>(null);
  const [payAmount, setPayAmount] = useState("");

  // Payku Checkout state
  const [paykuLoadingId, setPaykuLoadingId] = useState<string | null>(null);
  const [syncingPayku, setSyncingPayku] = useState(false);
  const [paykuModal, setPaykuModal] = useState<{
    customer: string;
    folio: string;
    amount: number;
    paymentId: string;
    orderId: string;
    paymentUrl: string;
    reminderMessage: string;
  } | null>(null);
  const [copiedPaykuUrl, setCopiedPaykuUrl] = useState(false);

  // Smart Dunning
  const [dunningPlan, setDunningPlan] = useState<{
    eligibleCount: number;
    eligibleAmount: number;
    pausedCount: number;
    pausedByNettingCount: number;
    pausedByPromiseCount: number;
    candidates: Array<{
      documentId: string;
      folio: string | null;
      customerName: string;
      remainingAmount: number;
      daysOverdue: number;
      eligible: boolean;
      stageLabel: string;
      pauseReason: string | null;
      pauseExplanation: string | null;
      existingPaykuUrl: string | null;
    }>;
  } | null>(null);
  const [autoGeneratePayku, setAutoGeneratePayku] = useState(true);
  const [showDunningDetail, setShowDunningDetail] = useState(false);
  const [runningDunning, setRunningDunning] = useState(false);
  const [dunningResult, setDunningResult] = useState<{
    summary: {
      sentCount: number;
      pausedCount: number;
      pausedByNettingCount: number;
      totalAmountTargeted: number;
      paykuLinksCreated: number;
    };
    dispatched: Array<{
      documentId: string;
      folio: string | null;
      customerName: string;
      amount: number;
      stageLabel: string;
      paykuUrl: string | null;
      message: string;
    }>;
  } | null>(null);
  const [copiedDunningId, setCopiedDunningId] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [res, autoRes] = await Promise.all([
        fetch("/api/receivables", { cache: "no-store" }),
        fetch("/api/automations", { cache: "no-store" }).catch(() => null),
      ]);
      if (res.ok) {
        const data = await res.json();
        setSummary(data.summary);
      }
      if (autoRes && autoRes.ok) {
        const autoData = await autoRes.json();
        if (autoData.dunningPlan) setDunningPlan(autoData.dunningPlan);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "new") {
      setShowCreate(true);
    }
    const returnedOrder = params.get("payku_order");
    if (returnedOrder) {
      fetch("/api/payku/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: returnedOrder }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.settled > 0) {
            notify("¡Pago Payku confirmado! Factura conciliada y contabilizada automáticamente.");
          } else {
            notify("Volviste desde Payku. Estado verificado.");
          }
          window.history.replaceState({}, "", "/receivables");
          triggerRefresh();
          void loadData();
        })
        .catch(() => void loadData());
    } else {
      void loadData();
    }
  }, [loadData, refreshKey, notify, triggerRefresh]);

  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from(".ar-kpi-cell", {
          y: 6,
          opacity: 0.4,
          duration: 0.3,
          stagger: 0.04,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }, rootRef);
      return () => ctx.revert();
    });
    return () => media.revert();
  }, []);

  async function handleRunSmartDunning() {
    setRunningDunning(true);
    try {
      const res = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RUN_SMART_DUNNING",
          generatePaykuLinks: autoGeneratePayku,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "No se pudo ejecutar la cobranza automática.");
        return;
      }
      setDunningResult({ summary: data.summary, dispatched: data.dispatched ?? [] });
      notify(
        `Cobranza automática ejecutada: ${data.summary.sentCount} gestión(es) enviada(s) y ${data.summary.pausedCount} pausada(s).`
      );
      triggerRefresh();
      await loadData();
    } finally {
      setRunningDunning(false);
    }
  }

  async function handleGeneratePaykuLink(doc: ArItem) {
    setPaykuLoadingId(doc.id);
    try {
      const res = await fetch("/api/payku/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: doc.id,
          amount: doc.remainingAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "No se pudo generar el link de pago Payku.");
        return;
      }
      setPaykuModal({
        customer: doc.counterparty.name,
        folio: doc.folio ?? "S/N",
        amount: doc.remainingAmount,
        paymentId: data.payment.id,
        orderId: data.payment.orderId,
        paymentUrl: data.paymentUrl,
        reminderMessage: data.reminderMessage,
      });
      setCopiedPaykuUrl(false);
      notify("Link de cobro Payku generado.");
      void loadData();
    } finally {
      setPaykuLoadingId(null);
    }
  }

  async function handleSyncPayku(paymentId?: string) {
    setSyncingPayku(true);
    try {
      const res = await fetch("/api/payku/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paymentId ? { paymentId } : {}),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "No se pudo sincronizar con Payku.");
        return;
      }
      if (data.settled > 0) {
        notify(
          `¡${data.settled} pago(s) Payku confirmado(s), conciliado(s) y contabilizado(s)!`
        );
        setPaykuModal(null);
      } else if (data.checked === 0) {
        notify("No hay cobros Payku pendientes por verificar.");
      } else {
        notify(`Verificados ${data.checked} cobro(s) en Payku: aún pendientes de pago.`);
      }
      triggerRefresh();
      void loadData();
    } finally {
      setSyncingPayku(false);
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CREATE_INVOICE",
        rut: newRut,
        customerName: newName,
        contactEmail: newEmail,
        folio: newFolio,
        totalAmount: Number(newTotal),
        dueDate: newDueDate,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error creando factura");
      return;
    }
    setShowCreate(false);
    setNewRut("");
    setNewName("");
    setNewEmail("");
    setNewFolio("");
    setNewTotal("");
    notify("Factura de venta registrada.");
    triggerRefresh();
    void loadData();
  }

  async function handleSendReminder(doc: ArItem) {
    const res = await fetch("/api/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SEND_REMINDER", documentId: doc.id }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "No se pudo generar recordatorio.");
      return;
    }
    setReminderPreview({ customer: doc.counterparty.name, message: data.message });
    setCopied(false);
    void loadData();
  }

  async function handleSavePromise(e: React.FormEvent) {
    e.preventDefault();
    if (!promiseDoc) return;
    const res = await fetch("/api/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "PROMISE_TO_PAY",
        documentId: promiseDoc.id,
        promisedPayDate: promiseDate,
        notes: promiseNote,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error guardando promesa.");
      return;
    }
    setPromiseDoc(null);
    setPromiseDate("");
    setPromiseNote("");
    notify("Promesa de pago registrada.");
    triggerRefresh();
    void loadData();
  }

  async function handleRegisterPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payDoc) return;
    const res = await fetch("/api/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "REGISTER_PAYMENT",
        documentId: payDoc.id,
        amount: Number(payAmount),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error registrando pago.");
      return;
    }
    setPayDoc(null);
    setPayAmount("");
    notify("Pago registrado y saldo actualizado.");
    triggerRefresh();
    void loadData();
  }

  const filteredItems = (summary?.items ?? []).filter((item) => {
    if (filter === "OPEN") return item.remainingAmount > 0;
    if (filter === "OVERDUE") return item.remainingAmount > 0 && item.daysOverdue > 0;
    if (filter === "PAID") return item.remainingAmount === 0;
    return true;
  });

  const agingTotal = Math.max(1, summary?.totalReceivable ?? 1);
  const newRutCheck = newRut.trim()
    ? validateRutMod11(newRut)
    : { valid: false, formatted: "" };

  return (
    <div ref={rootRef}>
      <PageHeading
        title="Cuentas por cobrar"
        description="Antigüedad de cartera, días de cobro (DSO), cobranza inteligente con links de pago, promesas y seguimiento de clientes."
        action={
          <>
            <button
              onClick={() => handleSyncPayku()}
              disabled={syncingPayku}
              className="btn btn-secondary"
            >
              <RefreshCw size={14} className={syncingPayku ? "spin" : ""} />
              Verificar Payku
            </button>
            <button className="btn btn-dark" onClick={() => setShowCreate(true)}>
              <Plus size={15} />
              Nueva factura de venta
            </button>
          </>
        }
      />

      {/* Resumen unificado: KPIs + Distribución de vencimientos (Aging) */}
      <div className="panel ar-overview-panel">
        <div className="ar-kpi-row">
          <div className="ar-kpi-cell">
            <small>Por cobrar abierto</small>
            <strong>{formatCLP(summary?.totalReceivable ?? 0)}</strong>
          </div>
          <div className="ar-kpi-cell">
            <small>Cartera vencida</small>
            <strong style={{ color: "#a44130" }}>
              {formatCLP(summary?.overdueTotal ?? 0)}
            </strong>
          </div>
          <div className="ar-kpi-cell">
            <small>Con promesa de pago</small>
            <strong>{formatCLP(summary?.promisedTotal ?? 0)}</strong>
          </div>
          <div className="ar-kpi-cell">
            <small>DSO estimado</small>
            <strong>{summary?.dsoDays ?? 0} días</strong>
          </div>
        </div>

        {summary && (
          <div className="ar-aging-row">
            <span className="ar-aging-label">Antigüedad</span>
            <div className="ar-aging-bands">
              {[
                { name: "Al día", value: summary.aging.current, color: "#39a27a" },
                { name: "1–30 d", value: summary.aging.days1to30, color: "#d49b3c" },
                { name: "31–60 d", value: summary.aging.days31to60, color: "#cf7836" },
                { name: "60+ d", value: summary.aging.days60plus, color: "#b54534" },
              ].map((b) => (
                <div key={b.name} className="ar-aging-band">
                  <div className="ar-aging-band-top">
                    <span>{b.name}</span>
                    <strong>{formatCLP(b.value)}</strong>
                  </div>
                  <div className="ar-aging-track">
                    <i
                      style={{
                        width: `${Math.min(100, Math.round((b.value / agingTotal) * 100))}%`,
                        background: b.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Cobranza Automática Inteligente (Barra compacta + detalle desplegable) */}
      {dunningPlan && (
        <section className="panel dunning-strip">
          <div className="dunning-strip-head">
            <div className="inline-actions" style={{ gap: 10 }}>
              <span
                className="metric-icon cobalt"
                style={{ width: 28, height: 28, borderRadius: 7 }}
              >
                <Zap size={14} />
              </span>
              <strong style={{ fontSize: 13 }}>Cobranza inteligente</strong>
              <span className="plain-pill badge-SCHEDULED tabular-nums">
                {dunningPlan.eligibleCount} lista(s) · {formatCLP(dunningPlan.eligibleAmount)}
              </span>
              {dunningPlan.pausedCount > 0 && (
                <span className="plain-pill success-pill">
                  <ShieldCheck size={12} />
                  {dunningPlan.pausedCount} pausada(s) por promesa/netting
                </span>
              )}
              {dunningPlan.candidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDunningDetail((v) => !v)}
                  className="text-link"
                  style={{ fontSize: 11.5 }}
                >
                  {showDunningDetail
                    ? "Ocultar detalle"
                    : `Ver detalle (${dunningPlan.candidates.length})`}
                </button>
              )}
            </div>

            <div className="inline-actions">
              <label className="choice-line" style={{ cursor: "pointer", fontSize: 11.5 }}>
                <input
                  type="checkbox"
                  checked={autoGeneratePayku}
                  onChange={(e) => setAutoGeneratePayku(e.target.checked)}
                />
                <span>Link Payku</span>
              </label>
              <button
                onClick={handleRunSmartDunning}
                disabled={runningDunning || dunningPlan.eligibleCount === 0}
                className="btn btn-primary btn-sm"
              >
                <Zap size={13} />
                {runningDunning
                  ? "Ejecutando…"
                  : `Ejecutar cobranza (${dunningPlan.eligibleCount})`}
              </button>
            </div>
          </div>

          {showDunningDetail && dunningPlan.candidates.length > 0 && (
            <div className="dunning-strip-drawer">
              <div className="two-col-grid">
                {dunningPlan.candidates.map((c) => (
                  <div
                    key={c.documentId}
                    className={"dunning-candidate" + (c.eligible ? " eligible" : "")}
                  >
                    <div className="inline-actions" style={{ gap: 6 }}>
                      <strong>{c.customerName}</strong>
                      <span className="muted tabular-nums" style={{ fontSize: 11 }}>
                        #{c.folio ?? "S/N"} · {formatCLP(c.remainingAmount)}
                      </span>
                    </div>
                    {c.eligible ? (
                      <span style={{ fontSize: 11.5, color: "#244db8" }}>
                        Etapa: <strong>{c.stageLabel}</strong>
                        {c.existingPaykuUrl
                          ? " · Reutiliza link Payku activo"
                          : " · Generará link Payku"}
                      </span>
                    ) : (
                      <span
                        className="muted"
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 5,
                          fontSize: 11.5,
                        }}
                      >
                        <PauseCircle size={13} color="#aa6923" style={{ marginTop: 2 }} />
                        <span>{c.pauseExplanation}</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tabla de Facturas de Clientes */}
      <div className="panel">
        <div className="tabs">
          {(
            [
              { id: "OPEN", label: "Por cobrar" },
              { id: "OVERDUE", label: "Vencidas" },
              { id: "PAID", label: "Cobradas" },
              { id: "ALL", label: "Todas" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={"tab" + (filter === t.id ? " active" : "")}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Folio</th>
                <th>Vencimiento</th>
                <th className="num">Saldo abierto</th>
                <th>Estado / Seguimiento</th>
                <th className="num">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="empty">
                    Cargando cartera…
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty">
                    No hay facturas en esta vista.
                  </td>
                </tr>
              ) : (
                filteredItems.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <strong>{doc.counterparty.name}</strong>
                      <small className="secondary-line tabular-nums">
                        {doc.counterparty.rut}
                      </small>
                    </td>
                    <td className="tabular-nums">#{doc.folio ?? "S/N"}</td>
                    <td className="tabular-nums">
                      <div>{doc.dueDate ? formatDateCL(doc.dueDate) : "—"}</div>
                      {doc.remainingAmount > 0 && doc.daysOverdue > 0 && (
                        <small style={{ color: "#a44130", fontWeight: 560 }}>
                          +{doc.daysOverdue} días vencida
                        </small>
                      )}
                    </td>
                    <td className="num">
                      <strong>{formatCLP(doc.remainingAmount)}</strong>
                      {doc.paidAmount > 0 && doc.remainingAmount > 0 && (
                        <small className="secondary-line">
                          Total {formatCLP(doc.totalAmount)}
                        </small>
                      )}
                    </td>
                    <td>
                      {doc.remainingAmount === 0 ? (
                        <div className="stack" style={{ gap: 4 }}>
                          <StatusBadge status="PAID" />
                          {doc.paykuPayments?.some((p) => p.status === "SUCCESS") && (
                            <small style={{ color: "var(--blue)", fontWeight: 550 }}>
                              Vía Payku
                            </small>
                          )}
                        </div>
                      ) : doc.status === "PROMISED_TO_PAY" ? (
                        <div>
                          <span className="badge badge-PROMISED_TO_PAY">
                            <i />
                            Promesa {doc.promisedPayDate ? formatDateCL(doc.promisedPayDate) : ""}
                          </span>
                          {doc.collectionNotes && (
                            <small className="secondary-line">{doc.collectionNotes}</small>
                          )}
                        </div>
                      ) : (
                        <div className="stack" style={{ gap: 4 }}>
                          <span className="muted" style={{ fontSize: 11.5 }}>
                            {doc.reminderCount > 0
                              ? `${doc.reminderCount} recordatorio(s) enviado(s)`
                              : "Sin gestiones aún"}
                          </span>
                          {doc.paykuPayments?.[0]?.status === "PENDING" &&
                            doc.paykuPayments[0].paymentUrl && (
                              <div className="inline-actions" style={{ gap: 6 }}>
                                <a
                                  href={doc.paykuPayments[0].paymentUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-link"
                                  style={{ fontSize: 11 }}
                                >
                                  <ExternalLink size={11} /> Link Payku activo
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleSyncPayku(doc.paykuPayments?.[0]?.id)}
                                  className="ai-btn"
                                >
                                  Verificar
                                </button>
                              </div>
                            )}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      {doc.remainingAmount > 0 && (
                        <div className="receivables-actions">
                          <button
                            onClick={() => handleGeneratePaykuLink(doc)}
                            disabled={paykuLoadingId === doc.id}
                            className="btn btn-ghost"
                            title="Generar link de pago online con Payku"
                          >
                            <CreditCard size={13} color="#2656d9" />
                            {paykuLoadingId === doc.id ? "…" : "Payku"}
                          </button>
                          <button
                            onClick={() => handleSendReminder(doc)}
                            className="btn btn-ghost"
                            title="Generar recordatorio"
                          >
                            <Send size={13} />
                            Recordar
                          </button>
                          <button
                            onClick={() => {
                              setPromiseDoc(doc);
                              setPromiseDate(
                                new Date(Date.now() + 7 * 86400000)
                                  .toISOString()
                                  .slice(0, 10)
                              );
                              setPromiseNote(doc.collectionNotes || "");
                            }}
                            className="btn btn-ghost"
                          >
                            <CalendarClock size={13} />
                            Promesa
                          </button>
                          <button
                            onClick={() => {
                              setPayDoc(doc);
                              setPayAmount(String(doc.remainingAmount));
                            }}
                            className="btn btn-dark btn-sm"
                          >
                            <DollarSign size={12} />
                            Cobrar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Resultado de Cobranza Automática */}
      {dunningResult && (
        <Modal
          title="Cobranza automática ejecutada"
          subtitle={`${dunningResult.summary.sentCount} gestión(es) por ${formatCLP(
            dunningResult.summary.totalAmountTargeted
          )} · ${dunningResult.summary.paykuLinksCreated} link(s) Payku nuevos · ${
            dunningResult.summary.pausedCount
          } pausada(s).`}
          close={() => setDunningResult(null)}
          wide
        >
          <div className="stack">
            {dunningResult.dispatched.map((d) => (
              <div key={d.documentId} className="trace-card" style={{ gap: 10 }}>
                <div className="trace-card-top">
                  <div>
                    <strong>{d.customerName}</strong>{" "}
                    <span className="muted tabular-nums">
                      #{d.folio ?? "S/N"} · {formatCLP(d.amount)}
                    </span>
                  </div>
                  <span className="plain-pill badge-SCHEDULED">{d.stageLabel}</span>
                </div>
                <pre className="pre-message">{d.message}</pre>
                <div className="inline-actions" style={{ justifyContent: "flex-end" }}>
                  {d.paykuUrl && (
                    <a
                      href={d.paykuUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <ExternalLink size={12} /> Abrir link Payku
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(d.message);
                      if (ok) {
                        setCopiedDunningId(d.documentId);
                        setTimeout(() => setCopiedDunningId(null), 2000);
                      } else {
                        notify("No se pudo copiar el mensaje al portapapeles.");
                      }
                    }}
                    className="btn btn-dark btn-sm"
                  >
                    {copiedDunningId === d.documentId ? (
                      <>
                        <Check size={12} /> Copiado
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Copiar mensaje
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Modal 2: Link de Cobro Payku */}
      {paykuModal && (
        <Modal
          title={`Link de cobro Payku — ${paykuModal.customer}`}
          subtitle={`Factura #${paykuModal.folio} · ${formatCLP(paykuModal.amount)} · Orden ${paykuModal.orderId}`}
          close={() => setPaykuModal(null)}
          wide
        >
          <div className="stack">
            <div className="factoring-box">
              <span className="croma-section-label" style={{ color: "#244db8", margin: 0 }}>
                URL de pasarela (Webpay / Transferencia / Mach)
              </span>
              <div className="inline-actions" style={{ width: "100%" }}>
                <input
                  readOnly
                  value={paykuModal.paymentUrl}
                  style={{ flex: 1, minWidth: 200, fontSize: 12 }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(paykuModal.paymentUrl);
                    if (ok) {
                      setCopiedPaykuUrl(true);
                    } else {
                      notify("No se pudo copiar el enlace al portapapeles.");
                    }
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  {copiedPaykuUrl ? <Check size={13} /> : <Copy size={13} />}
                  {copiedPaykuUrl ? "Copiado" : "Copiar"}
                </button>
              </div>
              <small style={{ color: "#244db8" }}>
                Tu cliente puede pagar con Webpay, transferencia bancaria o billeteras digitales.
                Al confirmarse, Kairo concilia y contabiliza la factura automáticamente.
              </small>
            </div>

            <div className="field">
              <span>Mensaje de cobranza con link incluido</span>
              <pre className="pre-message">{paykuModal.reminderMessage}</pre>
            </div>

            <div className="form-actions" style={{ justifyContent: "space-between" }}>
              <button
                type="button"
                onClick={() => handleSyncPayku(paykuModal.paymentId)}
                disabled={syncingPayku}
                className="btn btn-secondary"
              >
                <RefreshCw size={14} className={syncingPayku ? "spin" : ""} />
                Verificar pago en Payku
              </button>
              <div className="inline-actions">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(paykuModal.reminderMessage);
                    notify(
                      ok
                        ? "Mensaje con link copiado."
                        : "No se pudo copiar el mensaje al portapapeles."
                    );
                  }}
                  className="btn btn-secondary"
                >
                  <Copy size={14} /> Copiar mensaje
                </button>
                <a
                  href={paykuModal.paymentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary"
                >
                  <ExternalLink size={14} /> Abrir pasarela Payku
                </a>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal 3: Recordatorio generado */}
      {reminderPreview && (
        <Modal
          title={`Recordatorio para ${reminderPreview.customer}`}
          subtitle="Copia y envía este mensaje por correo o WhatsApp."
          close={() => setReminderPreview(null)}
        >
          <div className="stack">
            <pre className="pre-message">{reminderPreview.message}</pre>
            <div className="form-actions">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(reminderPreview.message);
                  if (ok) {
                    setCopied(true);
                  } else {
                    notify("No se pudo copiar el mensaje al portapapeles.");
                  }
                }}
                className="btn btn-dark"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copiado" : "Copiar mensaje"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal 4: Nueva Factura de Venta */}
      {showCreate && (
        <Modal
          title="Nueva factura de venta"
          subtitle="Registra una cuenta por cobrar para activar seguimiento de vencimientos y cobranza inteligente."
          close={() => setShowCreate(false)}
        >
          <form onSubmit={handleCreateInvoice} className="stack">
            <label className="field">
              RUT Cliente *
              <input
                required
                placeholder="Ej. 76.198.420-6"
                value={newRut}
                onChange={(e) => setNewRut(e.target.value)}
                className={
                  "tabular-nums " +
                  (!newRut ? "" : newRutCheck.valid ? "input-valid" : "input-invalid")
                }
              />
              {newRut && !newRutCheck.valid && (
                <span className="rut-feedback invalid">
                  <AlertCircle size={12} /> {newRutCheck.reason ?? "RUT inválido"}
                </span>
              )}
            </label>
            <label className="field">
              Razón social cliente *
              <input
                required
                placeholder="Nombre o razón social"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
            <label className="field">
              Correo cobranza (opcional)
              <input
                type="email"
                placeholder="cobranzas@cliente.cl"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </label>
            <div className="field-grid">
              <label className="field">
                Folio *
                <input
                  required
                  placeholder="Ej. 1042"
                  value={newFolio}
                  onChange={(e) => setNewFolio(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="field">
                Total CLP *
                <input
                  required
                  type="number"
                  min={1}
                  placeholder="Ej. 1250000"
                  value={newTotal}
                  onChange={(e) => setNewTotal(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>
            <label className="field">
              Fecha de vencimiento *
              <input
                required
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="btn btn-secondary"
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-dark">
                Guardar factura
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal 5: Promesa de Pago */}
      {promiseDoc && (
        <Modal
          title={`Promesa de pago — #${promiseDoc.folio ?? "S/N"}`}
          subtitle={`${promiseDoc.counterparty.name} · ${formatCLP(promiseDoc.remainingAmount)}`}
          close={() => setPromiseDoc(null)}
        >
          <form onSubmit={handleSavePromise} className="stack">
            <label className="field">
              Fecha comprometida *
              <input
                required
                type="date"
                value={promiseDate}
                onChange={(e) => setPromiseDate(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="field">
              Nota de compromiso
              <textarea
                rows={2}
                placeholder="Ej. Cliente confirmó transferencia para el viernes"
                value={promiseNote}
                onChange={(e) => setPromiseNote(e.target.value)}
              />
            </label>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setPromiseDoc(null)}
                className="btn btn-secondary"
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                Guardar promesa
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal 6: Registrar Pago / Abono */}
      {payDoc && (
        <Modal
          title={`Registrar cobro — #${payDoc.folio ?? "S/N"}`}
          subtitle={`${payDoc.counterparty.name} · Saldo abierto: ${formatCLP(payDoc.remainingAmount)}`}
          close={() => setPayDoc(null)}
        >
          <form onSubmit={handleRegisterPayment} className="stack">
            <label className="field">
              Monto recibido (CLP) *
              <input
                required
                type="number"
                min={1}
                max={payDoc.remainingAmount}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setPayDoc(null)}
                className="btn btn-secondary"
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-emerald">
                Confirmar abono
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
