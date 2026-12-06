"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import { Flip } from "gsap/Flip";
gsap.registerPlugin(Flip);
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpFromLine,
  ArrowUpRight,
  Bot,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Layers2,
  LockKeyhole,
  MessageSquare,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Wallet,
  X,
} from "lucide-react";
import { formatCLP, formatDateCL, formatDuplicateLabel } from "@/lib/format";
import { useKairo } from "@/components/KairoContext";
import { Modal, PageHeading, StatusBadge } from "@/components/KairoUi";
import type { DrawerDocument } from "@/components/DocumentDetailDrawer";

interface InboxTrace {
  id: string;
  documentId: string;
  agentName: string;
  decision: string;
  summary: string;
  createdAt: string;
  document?: {
    id?: string;
    folio: string | null;
    counterparty: { name: string };
  };
}

interface RecentBankTx {
  id: string;
  date: string;
  description: string;
  amount: number;
  status: string;
}

interface InboxData {
  kpis: {
    availableCash: number;
    approvedApTotal: number;
    openApCount?: number;
    blockedRiskTotal: number;
    blockedCount?: number;
    autoReconcileRate: number;
    totalTransactions: number;
    matchedTransactions: number;
    pendingExceptionsCount: number;
    incompleteCapturesCount: number;
    processedCount: number;
    nettingSavings: number;
    ocThresholdClp?: number;
  };
  exceptions: DrawerDocument[];
  traces: InboxTrace[];
  netting: Array<{
    counterpartyName: string;
    cashSaved: number;
  }>;
  recentTransactions?: RecentBankTx[];
}

function traceVisual(t: InboxTrace) {
  if (t.decision === "BLOCK" || t.decision === "WARN") {
    return { kind: "review" as const, Icon: ShieldAlert };
  }
  if (t.decision === "LEARNED") {
    return { kind: "match" as const, Icon: CheckCheck };
  }
  if (t.agentName === "AUDITOR") {
    return { kind: "payment" as const, Icon: CheckCircle2 };
  }
  return { kind: "document" as const, Icon: FileText };
}

function traceTitle(t: InboxTrace) {
  if (t.agentName === "AUDITOR") return "Verificación de proveedor";
  if (t.agentName === "REVIEWER") return "Revisión de documento";
  return "Regla y seguimiento";
}

function ActivityList({
  items,
  onOpenDoc,
}: {
  items: InboxTrace[];
  onOpenDoc: (id: string) => void;
}) {
  if (!items.length) {
    return <p className="empty">Sin actividad registrada aún.</p>;
  }
  return (
    <ul className="activity-list">
      {items.map((event) => {
        const { kind, Icon } = traceVisual(event);
        const time = new Date(event.createdAt);
        const label = time.toLocaleTimeString("es-CL", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "America/Santiago",
        });
        const party = event.document?.counterparty?.name;
        const folio = event.document?.folio;
        const content = (
          <>
            <span className={"timeline-icon " + kind}>
              <Icon size={15} strokeWidth={1.65} />
            </span>
            <span className="activity-text">
              <strong>{traceTitle(event)}</strong>
              <span>{event.summary}</span>
              <time dateTime={event.createdAt}>
                {party ? `${party}${folio ? ` · #${folio}` : ""} · ` : ""}
                {time.toLocaleDateString("es-CL", {
                  day: "numeric",
                  month: "short",
                  timeZone: "America/Santiago",
                })}{" "}
                · {label}
              </time>
            </span>
          </>
        );
        return (
          <li key={event.id}>
            {event.documentId ? (
              <button onClick={() => onOpenDoc(event.documentId)}>{content}</button>
            ) : (
              <div>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const MASK_DOTS = Array.from({ length: 8 }, (_, i) => i);

function BalanceCard({
  cash,
  onOpenMovements,
}: {
  cash: number | null;
  onOpenMovements: () => void;
}) {
  const [visible, setVisible] = useState(true);
  const card = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLElement>(null);
  const realRef = useRef<HTMLSpanElement>(null);
  const maskRef = useRef<HTMLSpanElement>(null);
  const toggleTlRef = useRef<gsap.core.Timeline | null>(null);
  const transitionMetaRef = useRef<{
    animate: boolean;
    prevWidth: number | null;
    wasMidFlight: boolean;
  }>({ animate: false, prevWidth: null, wasMidFlight: false });

  useEffect(() => {
    try {
      setVisible(localStorage.getItem("kairo.importe-oculto") !== "1");
    } catch {
      // ignore storage errors
    }
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      if (!card.current) return;
      const photo = card.current.querySelector(".balance-photo");
      gsap.fromTo(
        photo,
        { scale: 1.055 },
        {
          scale: 1,
          duration: 1.2,
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    });
    return () => {
      media.revert();
      toggleTlRef.current?.kill();
      toggleTlRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const meta = transitionMetaRef.current;
    if (!meta.animate) return;
    meta.animate = false;

    const slot = slotRef.current;
    const real = realRef.current;
    const mask = maskRef.current;
    if (!slot || !real || !mask) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const dots = Array.from(mask.querySelectorAll<HTMLElement>(".balance-dot"));
    const prevWidth = meta.prevWidth;
    const wasMidFlight = meta.wasMidFlight;

    // Measure natural width of the new active state before animating from prevWidth
    slot.style.width = "";
    const nextWidth = slot.getBoundingClientRect().width;

    const tl = gsap.timeline({
      onComplete: () => {
        gsap.set([slot, real, mask, ...dots], { clearProps: "all" });
        toggleTlRef.current = null;
      },
    });
    toggleTlRef.current = tl;

    if (prevWidth !== null && Math.abs(prevWidth - nextWidth) > 0.5) {
      tl.fromTo(
        slot,
        { width: prevWidth },
        {
          width: nextWidth,
          duration: 0.38,
          ease: "power3.inOut",
        },
        0.02
      );
    }

    if (visible) {
      // Reveal: masked dots sweep gently away while the real balance blooms into sharp focus
      tl.set(real, { visibility: "visible" }, 0);
      tl.set(mask, { visibility: "visible", opacity: 1 }, 0);

      if (!wasMidFlight) {
        tl.set(
          real,
          {
            opacity: 0,
            y: -5,
            scale: 0.985,
            filter: "blur(12px)",
          },
          0
        );
        tl.set(
          dots,
          {
            opacity: 1,
            y: 0,
            scale: 1,
            filter: "blur(0px)",
          },
          0
        );
      }

      tl.to(
        dots,
        {
          opacity: 0,
          y: 4,
          scale: 0.65,
          filter: "blur(5px)",
          duration: 0.22,
          stagger: { each: 0.012, from: "end" },
          ease: "power2.in",
        },
        0
      );

      tl.to(
        real,
        {
          opacity: 1,
          y: 0,
          scale: 1,
          filter: "blur(0px)",
          duration: 0.36,
          ease: "power3.out",
        },
        wasMidFlight ? 0 : 0.08
      );
    } else {
      // Hide: real balance dissolves smoothly into mist while masked dots ripple in
      tl.set(real, { visibility: "visible" }, 0);
      tl.set(mask, { visibility: "visible", opacity: 1 }, 0);

      if (!wasMidFlight) {
        tl.set(
          real,
          {
            opacity: 1,
            y: 0,
            scale: 1,
            filter: "blur(0px)",
          },
          0
        );
        tl.set(
          dots,
          {
            opacity: 0,
            y: -4,
            scale: 0.65,
            filter: "blur(5px)",
          },
          0
        );
      }

      tl.to(
        real,
        {
          opacity: 0,
          y: 5,
          scale: 0.985,
          filter: "blur(12px)",
          duration: 0.28,
          ease: "power2.inOut",
        },
        0
      );

      tl.to(
        dots,
        {
          opacity: 1,
          y: 0,
          scale: 1,
          filter: "blur(0px)",
          duration: 0.3,
          stagger: 0.018,
          ease: "power3.out",
        },
        wasMidFlight ? 0 : 0.09
      );
    }
  }, [visible]);

  function toggle() {
    const next = !visible;
    const isMidFlight = Boolean(toggleTlRef.current?.isActive());
    const prevWidth = slotRef.current
      ? slotRef.current.getBoundingClientRect().width
      : null;

    if (toggleTlRef.current) {
      toggleTlRef.current.kill();
      toggleTlRef.current = null;
    }

    transitionMetaRef.current = {
      animate: cash !== null,
      prevWidth,
      wasMidFlight: isMidFlight,
    };

    setVisible(next);
    try {
      localStorage.setItem("kairo.importe-oculto", next ? "0" : "1");
    } catch {
      // ignore
    }
  }

  return (
    <section className="balance" ref={card} aria-label="Resumen de caja">
      <div className="balance-photo" />
      <div className="balance-shade" />
      <div className="balance-inner">
        <div className="balance-label">
          <span className="wallet-tile">
            <Wallet size={18} />
          </span>
          Caja disponible
          <button
            onClick={toggle}
            className="eye-button"
            data-hidden={!visible}
            aria-label={visible ? "Ocultar saldo" : "Mostrar saldo"}
            aria-pressed={!visible}
            title={visible ? "Ocultar saldo" : "Mostrar saldo"}
          >
            <span className="eye-icon-stack" aria-hidden="true">
              <Eye
                size={15}
                className={`eye-icon ${visible ? "is-active" : "is-inactive-out"}`}
              />
              <EyeOff
                size={15}
                className={`eye-icon ${!visible ? "is-active" : "is-inactive-in"}`}
              />
            </span>
          </button>
        </div>
        <div className="balance-value">
          {cash === null ? (
            <strong>—</strong>
          ) : (
            <strong className="balance-slot" ref={slotRef}>
              <span
                ref={realRef}
                className={`balance-layer balance-real ${visible ? "is-flow" : "is-overlay"}`}
                data-hidden={!visible}
                aria-hidden={!visible}
              >
                {formatCLP(cash)}
              </span>
              <span
                ref={maskRef}
                className={`balance-layer balance-mask ${!visible ? "is-flow" : "is-overlay"}`}
                data-hidden={visible}
                aria-hidden={visible}
              >
                &#8203;
                {MASK_DOTS.map((i) => (
                  <span key={i} className="balance-dot" aria-hidden="true" />
                ))}
                <span className="sr-only">Saldo oculto</span>
              </span>
            </strong>
          )}
          <span
            className="balance-currency"
            data-muted={cash !== null && !visible}
          >
            CLP
          </span>
        </div>
        <div className="balance-bottom">
          <span className="wallet-status">
            <i />
            Cuenta Corriente · En vivo
          </span>
          <button className="glass-link" onClick={onOpenMovements}>
            Ver movimientos <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </section>
  );
}

function AttentionPanel({
  docs,
  loading,
  actingId,
  userRole,
  ocThresholdClp,
  onOpenDoc,
  onQuickApprove,
  onQuickDiscard,
}: {
  docs: DrawerDocument[];
  loading: boolean;
  actingId: string | null;
  userRole: string | null;
  ocThresholdClp: number;
  onOpenDoc: (doc: DrawerDocument) => void;
  onQuickApprove: (doc: DrawerDocument) => void;
  onQuickDiscard: (doc: DrawerDocument) => void;
}) {
  const [tab, setTab] = useState<"Todas" | "Bloqueos" | "Por revisar">("Todas");
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const previous = useRef<Flip.FlipState | null>(null);

  function capturePositions() {
    if (
      listRef.current &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      previous.current = Flip.getState(
        listRef.current.querySelectorAll(".inbox-row-wrap")
      );
    }
  }

  useLayoutEffect(() => {
    if (!previous.current || !listRef.current) return;
    const timeline = Flip.from(previous.current, {
      targets: listRef.current.querySelectorAll(".inbox-row-wrap"),
      duration: 0.35,
      ease: "power3.out",
      onEnter: (items) =>
        gsap.fromTo(
          items,
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, duration: 0.22, clearProps: "transform,opacity" }
        ),
    });
    previous.current = null;
    return () => {
      timeline.progress(1).kill();
    };
  }, [tab, showAll]);

  const isBlock = (d: DrawerDocument) =>
    d.status === "BLOCKED" || d.isFactoringCeded || d.duplicateStatus !== "NONE";

  const filtered = docs.filter(
    (d) => tab === "Todas" || (tab === "Bloqueos" ? isBlock(d) : !isBlock(d))
  );

  const ordered = [...filtered].sort(
    (a, b) => Number(isBlock(b)) - Number(isBlock(a))
  );

  const visibleRows = showAll ? ordered : ordered.slice(0, 5);
  const roleCanApprove = userRole === "ADMIN" || userRole === "APPROVER";

  return (
    <section className="panel attention">
      <div className="panel-title">
        <div className="title-group">
          <span className="section-mark" />
          <h2>Bandeja de atención</h2>
          <span className="count">{docs.length}</span>
        </div>
        <Link href="/payables" className="text-link">
          Ver todas <ArrowRight size={13} />
        </Link>
      </div>

      <div
        className="inbox-filters"
        role="group"
        aria-label="Filtrar pendientes"
      >
        {(["Todas", "Bloqueos", "Por revisar"] as const).map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            className={tab === t ? "selected" : ""}
            onClick={() => {
              capturePositions();
              setTab(t);
              setShowAll(false);
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="inbox-list" ref={listRef}>
        {loading && docs.length === 0 ? (
          <div style={{ padding: "18px 20px", display: "grid", gap: 14 }}>
            {[1, 2, 3].map((i) => (
              <div key={i} className="stack" style={{ gap: 6 }}>
                <div className="skeleton-bar" style={{ width: "45%" }} />
                <div className="skeleton-bar" style={{ width: "70%", height: 9 }} />
              </div>
            ))}
          </div>
        ) : (
          visibleRows.map((d) => {
            const blocked = isBlock(d);
            const Icon = blocked ? ShieldAlert : ScanLine;
            const headline = d.isFactoringCeded
              ? `Cedida a ${d.factoringEntity ?? "Factoring"} (Ley 19.983)`
              : d.duplicateStatus !== "NONE"
              ? `${formatDuplicateLabel(d.duplicateStatus)} detectado`
              : d.notes || d.traces?.[0]?.summary || "Requiere visto bueno";

            const missingRequiredOc =
              d.direction === "AP" &&
              d.totalAmount >= ocThresholdClp &&
              !d.purchaseOrderNumber;

            const canQuickApprove =
              roleCanApprove &&
              !d.isFactoringCeded &&
              d.duplicateStatus === "NONE" &&
              !missingRequiredOc &&
              d.counterparty.cromaRiskLevel !== "HIGH";

            const canQuickDiscard = roleCanApprove && d.duplicateStatus !== "NONE";

            return (
              <div className="inbox-row-wrap" data-flip-id={d.id} key={d.id}>
                <button className="inbox-row" onClick={() => onOpenDoc(d)}>
                  <span className={"issue-icon " + (blocked ? "amber" : "blue")}>
                    <Icon size={19} strokeWidth={1.65} />
                  </span>
                  <span className="row-main">
                    <strong>{headline}</strong>
                    <small>
                      {d.counterparty.name} <span>·</span> #{d.folio ?? "S/N"}{" "}
                      <span>·</span> {formatDateCL(d.issueDate)}
                    </small>
                  </span>
                  <span className="row-amount">{formatCLP(d.totalAmount)}</span>
                  <ChevronRight size={15} className="row-chevron" />
                </button>
                {canQuickDiscard && (
                  <button
                    type="button"
                    disabled={actingId === d.id}
                    onClick={() => onQuickDiscard(d)}
                    className="btn btn-danger btn-sm inbox-quick-btn"
                  >
                    {actingId === d.id ? "…" : "Descartar"}
                  </button>
                )}
                {canQuickApprove && (
                  <button
                    type="button"
                    disabled={actingId === d.id}
                    onClick={() => onQuickApprove(d)}
                    className="btn btn-dark btn-sm inbox-quick-btn"
                  >
                    {actingId === d.id ? "…" : "Aprobar"}
                  </button>
                )}
              </div>
            );
          })
        )}

        {!loading && ordered.length === 0 && (
          <div className="empty">
            <FileCheck2 />
            Sin pendientes en este filtro. Todo validado al día.
          </div>
        )}
      </div>

      {ordered.length > 5 && (
        <button
          className="panel-foot"
          onClick={() => {
            capturePositions();
            setShowAll(!showAll);
          }}
        >
          {showAll ? "Ver menos" : `Ver los ${ordered.length} pendientes`}{" "}
          <ArrowRight size={14} />
        </button>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { refreshKey, triggerRefresh, notify, openDocument, user } = useKairo();

  const [data, setData] = useState<InboxData | null>(null);
  const [loading, setLoading] = useState(true);
  const [overlay, setOverlay] = useState<"wallet" | "activity" | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/inbox", { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from(".metric", {
          y: 8,
          opacity: 0.3,
          duration: 0.4,
          stagger: 0.055,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }, rootRef);
      return () => ctx.revert();
    });
    return () => motion.revert();
  }, []);

  async function quickApprove(doc: DrawerDocument) {
    setActingId(doc.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "APPROVED",
          duplicateStatus: "NONE",
          auditReason: "Aprobado en 1 clic desde Vista General",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.error || "No se pudo aprobar el documento.");
        return;
      }
      notify(`${doc.counterparty.name} #${doc.folio ?? "S/N"} aprobada`);
      triggerRefresh();
      await load();
    } catch {
      setActionError("Error de conexión al aprobar el documento.");
    } finally {
      setActingId(null);
    }
  }

  async function quickDiscardDuplicate(doc: DrawerDocument) {
    setActingId(doc.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "REJECTED",
          auditReason: "Duplicado descartado en 1 clic desde Pendientes",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.error || "No se pudo descartar el duplicado.");
        return;
      }
      notify(`Duplicado #${doc.folio ?? "S/N"} descartado`);
      triggerRefresh();
      await load();
    } catch {
      setActionError("Error de conexión al descartar el duplicado.");
    } finally {
      setActingId(null);
    }
  }

  const kpis = data?.kpis;
  const rate = kpis?.autoReconcileRate ?? 0;
  const firstBlocked = data?.exceptions.find(
    (d) => d.status === "BLOCKED" || d.duplicateStatus !== "NONE"
  );

  return (
    <div className="dashboard" ref={rootRef}>
      <PageHeading
        title="Panel de tesorería"
        description={
          kpis
            ? `${kpis.processedCount} documentos revisados automáticamente · ${kpis.pendingExceptionsCount} requieren tu visto bueno.`
            : "Tu caja, tus pagos y las decisiones pendientes de hoy."
        }
        action={
          <>
            <button
              className="btn btn-secondary"
              onClick={() => setOverlay("activity")}
            >
              <Bot size={15} />
              Historial ({data?.traces.length ?? 0})
            </button>
            <button
              className="icon-button"
              onClick={() => void load()}
              aria-label="Actualizar panel"
              title="Actualizar"
            >
              <RefreshCw size={16} className={loading ? "spin" : ""} />
            </button>
            <Link href="/payables?new=1" className="btn btn-dark">
              <ArrowUpFromLine size={16} />
              Subir documento
            </Link>
          </>
        }
      />

      <BalanceCard
        cash={kpis ? kpis.availableCash : null}
        onOpenMovements={() => setOverlay("wallet")}
      />

      <div className="metric-grid">
        <button className="metric" onClick={() => router.push("/payables")}>
          <span className="metric-top">
            <span className="metric-icon cobalt">
              <Layers2 size={16} />
            </span>
            Cuentas por pagar
            <ArrowUpRight size={14} className="metric-arrow" />
          </span>
          <strong className="tabular-nums">
            {kpis ? formatCLP(kpis.approvedApTotal) : "—"}
          </strong>
          <small>
            <b className="mini-dot cobalt" />
            {kpis
              ? `${kpis.openApCount ?? 0} abiertas · aprobadas para nómina`
              : "Cargando…"}
          </small>
        </button>

        <button
          className="metric"
          onClick={() => {
            if (user?.role !== "SUBMITTER") router.push("/reconciliation");
          }}
        >
          <span className="metric-top">
            <span className="metric-icon mint">
              <CheckCheck size={17} />
            </span>
            Conciliación bancaria
            <ArrowUpRight size={14} className="metric-arrow" />
          </span>
          <strong className="tabular-nums">
            {rate}
            <em>%</em>
          </strong>
          <small>
            <b className="mini-dot mint" />
            {kpis
              ? `${kpis.matchedTransactions} de ${kpis.totalTransactions} movimientos`
              : "Cargando…"}
          </small>
          <span
            className="mini-progress"
            style={{ "--rate": `${rate}%` } as CSSProperties}
          />
        </button>

        <button
          className="metric"
          onClick={() =>
            firstBlocked
              ? openDocument(firstBlocked)
              : router.push("/payables")
          }
        >
          <span className="metric-top">
            <span className="metric-icon sand">
              <LockKeyhole size={15} />
            </span>
            Bloqueado por riesgo
            <ArrowUpRight size={14} className="metric-arrow" />
          </span>
          <strong className="tabular-nums">
            {kpis ? formatCLP(kpis.blockedRiskTotal) : "—"}
          </strong>
          <small>
            <b className="mini-dot sand" />
            {kpis && kpis.nettingSavings > 0
              ? `Cruce disponible: ${formatCLP(kpis.nettingSavings)}`
              : kpis
              ? `${kpis.blockedCount ?? 0} con alertas de factoring o duplicado`
              : "Cargando…"}
          </small>
        </button>
      </div>

      {/* Oportunidad de Netting / Cruce de saldos */}
      {data && data.netting.length > 0 && (
        <div className="netting-banner">
          <div className="netting-banner-text">
            <span>
              <strong>Ahorro en transferencias:</strong>{" "}
              {data.netting[0].counterpartyName} es cliente y proveedor — cruza{" "}
              <span className="net-highlight">
                {formatCLP(data.netting[0].cashSaved)}
              </span>{" "}
              y paga solo la diferencia.
            </span>
          </div>
          {user?.role !== "SUBMITTER" && (
            <Link href="/reconciliation" className="btn btn-light">
              Cruzar saldos <ArrowRight size={14} />
            </Link>
          )}
        </div>
      )}

      {/* Aviso de capturas incompletas de WhatsApp */}
      {kpis && kpis.incompleteCapturesCount > 0 && (
        <div
          className="alert alert-row"
          style={{ marginBottom: 16 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <MessageSquare size={16} />
            <span>
              Hay{" "}
              <strong>
                {kpis.incompleteCapturesCount}{" "}
                {kpis.incompleteCapturesCount === 1
                  ? "captura incompleta"
                  : "capturas incompletas"}
              </strong>{" "}
              {kpis.incompleteCapturesCount === 1 ? "recibida" : "recibidas"} por WhatsApp
              esperando completar datos.
            </span>
          </div>
          <Link href="/payables?tab=WHATSAPP" className="btn btn-dark btn-sm">
            Completar
          </Link>
        </div>
      )}

      {/* Error de acción rápida */}
      {actionError && (
        <div
          className="alert-danger alert-row"
          role="alert"
          style={{ marginBottom: 16, display: "flex" }}
        >
          <span>{actionError}</span>
          <button
            type="button"
            className="icon-button"
            onClick={() => setActionError(null)}
            aria-label="Cerrar error"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="dashboard-lower">
        <AttentionPanel
          docs={data?.exceptions ?? []}
          loading={loading}
          actingId={actingId}
          userRole={user?.role ?? null}
          ocThresholdClp={kpis?.ocThresholdClp ?? 2500000}
          onOpenDoc={(d) => openDocument(d)}
          onQuickApprove={quickApprove}
          onQuickDiscard={quickDiscardDuplicate}
        />

        <section className="panel activity-panel">
          <div className="panel-title">
            <div className="title-group">
              <span className="section-mark neutral" />
              <h2>Actividad reciente</h2>
            </div>
            <button
              aria-label="Ver toda la actividad"
              className="icon-button compact"
              onClick={() => setOverlay("activity")}
            >
              <ArrowUpRight size={17} />
            </button>
          </div>
          <ActivityList
            items={(data?.traces ?? []).slice(0, 5)}
            onOpenDoc={(id) => openDocument(id)}
          />
        </section>
      </div>

      {overlay === "wallet" && (
        <Modal
          title="Movimientos de cuenta"
          subtitle="Movimientos bancarios registrados en Kairo."
          close={() => setOverlay(null)}
        >
          <div className="wallet-summary">
            <Wallet size={22} />
            <div>
              <small>Caja disponible</small>
              <strong className="tabular-nums">
                {kpis ? formatCLP(kpis.availableCash) : "—"} CLP
              </strong>
            </div>
          </div>
          <div className="stack" style={{ marginTop: 12 }}>
            {(data?.recentTransactions ?? []).map((tx) => (
              <div className="wallet-row" key={tx.id}>
                <ArrowDownLeft
                  size={18}
                  color={tx.amount > 0 ? "#217654" : "#5e6573"}
                />
                <div>
                  <b>{tx.description}</b>
                  <small>
                    {formatDateCL(tx.date)} · <StatusBadge status={tx.status} />
                  </small>
                </div>
                <strong
                  className="tabular-nums"
                  style={{ color: tx.amount > 0 ? "#217654" : undefined }}
                >
                  {tx.amount > 0 ? "+" : ""}
                  {formatCLP(tx.amount)}
                </strong>
              </div>
            ))}
            {!(data?.recentTransactions?.length) && (
              <p className="empty">No hay movimientos bancarios registrados.</p>
            )}
          </div>
        </Modal>
      )}

      {overlay === "activity" && (
        <Modal
          title="Historial de revisiones"
          subtitle="Trazabilidad completa de auditorías, políticas y decisiones."
          close={() => setOverlay(null)}
          wide
        >
          <ActivityList
            items={data?.traces ?? []}
            onOpenDoc={(id) => {
              setOverlay(null);
              openDocument(id);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
