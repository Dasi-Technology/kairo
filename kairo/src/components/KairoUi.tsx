"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import gsap from "gsap";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className="brand"
      style={
        compact
          ? { fontSize: 22, letterSpacing: "-1.4px", gap: 7 }
          : undefined
      }
    >
      <span
        aria-hidden="true"
        className="brand-mark"
        style={compact ? { width: 22, height: 21 } : undefined}
      >
        <i />
        <i />
        <i />
      </span>
      Kairo
    </span>
  );
}

const STATUS_LABELS: Record<string, string> = {
  APPROVED: "Aprobada",
  PAID: "Pagada",
  PARTIAL: "Pago parcial",
  REVIEW: "Por revisar",
  PENDING: "Pendiente",
  BLOCKED: "Bloqueada",
  REJECTED: "Rechazada",
  SCHEDULED: "En nómina",
  MATCHED: "Conciliado",
  SUGGESTED: "Sugerido",
  UNMATCHED: "Pendiente",
  RECEIVED: "Recibida",
  LINKED: "Vinculada",
  FAILED: "Error",
  OPEN: "Abierto",
  CLOSED: "Cerrado",
  PROMISED_TO_PAY: "Promesa",
};

export function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status;
  return (
    <span className={`badge badge-${status}`}>
      <i />
      {label}
    </span>
  );
}

const RISK_LABELS: Record<string, { label: string; cls: string }> = {
  LOW: { label: "Bajo", cls: "sf-risk-low" },
  MEDIUM: { label: "Medio", cls: "sf-risk-medium" },
  HIGH: { label: "Alto", cls: "sf-risk-high" },
};

export function RiskBadge({ level }: { level: string | null | undefined }) {
  if (!level) {
    return <span className="sf-pill">Sin auditar</span>;
  }
  const cfg = RISK_LABELS[level.toUpperCase()] ?? { label: level, cls: "" };
  return (
    <span className={`sf-pill ${cfg.cls}`}>
      <i aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function PageHeading({
  title,
  badge,
  description,
  action,
}: {
  title: string;
  badge?: ReactNode;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="inline-actions" style={{ gap: 10 }}>
          <h1>{title}</h1>
          {badge}
        </div>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}

export function promoteTopLayerToast(el: HTMLElement | null) {
  if (!el || typeof el.showPopover !== "function") return;
  try {
    if (el.matches(":popover-open")) {
      el.hidePopover();
    }
    el.showPopover();
  } catch {
    // Fall back to regular fixed positioning when Popover API is unavailable.
  }
}

export function promoteOpenToasts() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll<HTMLElement>("[data-kairo-toast][popover]")
    .forEach((toastEl) => {
      if (typeof toastEl.showPopover !== "function") return;
      try {
        if (toastEl.matches(":popover-open")) {
          promoteTopLayerToast(toastEl);
        }
      } catch {
        // Ignore browsers without :popover-open support.
      }
    });
}

export function Modal({
  title,
  subtitle,
  close,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    promoteOpenToasts();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        dialog,
        { y: 12, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.24,
          ease: "power2.out",
          clearProps: "transform,opacity",
        }
      );
    });
    return () => {
      motion.revert();
      if (dialog.open) dialog.close();
      document.body.style.overflow = before;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      className={"modal" + (wide ? " modal-wide" : "")}
      ref={ref}
      aria-labelledby={headingId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          ) {
            close();
          }
        }
      }}
    >
      <div className="modal-head">
        <div>
          <h2 id={headingId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar"
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
