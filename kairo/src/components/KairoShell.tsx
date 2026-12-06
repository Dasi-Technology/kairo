"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import gsap from "gsap";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Inbox,
  LogOut,
  Menu,
  PanelLeft,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Table2,
  Users,
  X,
  Zap,
} from "lucide-react";
import { formatCLP, formatDuplicateLabel } from "@/lib/format";
import type { DrawerDocument } from "./DocumentDetailDrawer";
import { useKairo } from "./KairoContext";
import { Brand, Modal } from "./KairoUi";

const navigation = [
  {
    group: "Espacio de trabajo",
    items: [
      { path: "/", label: "Vista general", icon: Inbox },
      { path: "/payables", label: "Facturas y gastos", icon: ArrowUpRight },
      { path: "/receivables", label: "Cuentas por cobrar", icon: ArrowDownLeft },
      { path: "/reconciliation", label: "Conciliación", icon: Table2 },
    ],
  },
  {
    group: "Gestión",
    items: [
      { path: "/suppliers", label: "Proveedores", icon: Users },
      { path: "/accounting", label: "Contabilidad", icon: BookOpen },
      { path: "/automations", label: "Automatizaciones", icon: Zap },
      { path: "/settings", label: "Configuración", icon: Settings },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  APPROVER: "Gerencia",
  TREASURER: "Tesorería",
  SUBMITTER: "Terreno",
};

const allRoutes = navigation.flatMap((n) => n.items);

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "KA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function KairoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    alerts,
    waConnected,
    openDocument,
    refreshKey,
    user,
    organization,
    logout,
  } = useKairo();

  const [mobile, setMobile] = useState(false);
  const [sheet, setSheet] = useState<
    "company" | "help" | "profile" | "alerts" | "search" | null
  >(null);
  const [search, setSearch] = useState("");
  const [searchDocs, setSearchDocs] = useState<DrawerDocument[]>([]);
  const mainRef = useRef<HTMLElement>(null);

  const isStandalone =
    pathname.startsWith("/rendiciones") || pathname.startsWith("/login");

  const current =
    allRoutes.find((r) =>
      r.path === "/" ? pathname === "/" : pathname.startsWith(r.path)
    ) ?? allRoutes[0];

  useEffect(() => {
    if (pathname.startsWith("/rendiciones")) {
      document.title = "Portal Rendiciones · Kairo";
      return;
    }
    if (pathname.startsWith("/login")) {
      document.title = "Iniciar sesión · Kairo";
      return;
    }
    document.title = `${current.label} · Kairo`;
    setMobile(false);
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      if (mainRef.current) {
        gsap.fromTo(
          mainRef.current,
          { y: 6, opacity: 0.65 },
          {
            y: 0,
            opacity: 1,
            duration: 0.26,
            ease: "power2.out",
            clearProps: "opacity,transform",
          }
        );
      }
    });
    return () => media.revert();
  }, [pathname, current.label]);

  useEffect(() => {
    if (isStandalone) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobile(false);
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setSearch("");
        setSheet("search");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [isStandalone]);

  useEffect(() => {
    if (sheet !== "search") return;
    fetch("/api/documents", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.documents) setSearchDocs(d.documents);
      })
      .catch(() => {});
  }, [sheet, refreshKey]);

  if (isStandalone) {
    return <>{children}</>;
  }

  const companyDisplay = organization?.name
    ? organization.name.replace(/\s+SpA$/i, "")
    : "Constructora Andes";
  const companyFull = organization?.name ?? "Constructora Andes SpA";
  const companyRut = organization?.rut ?? "76.842.190-0";
  const userName = user?.name ?? "Luis F. Barra";
  const userRoleLabel = user?.role ? ROLE_LABELS[user.role] ?? user.role : "Tesorería";

  const visibleNavigation = navigation
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!user) return true;
        if (item.path === "/settings" && user.role !== "ADMIN") return false;
        if (user.role === "SUBMITTER") {
          return ["/", "/payables"].includes(item.path);
        }
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);

  const filteredSearch = searchDocs.filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${d.folio ?? ""} ${d.counterparty.name} ${d.counterparty.rut} ${d.category ?? ""}`
      .toLowerCase()
      .includes(q);
  });

  const close = () => setSheet(null);

  return (
    <div className="app-shell">
      <a href="#principal" className="skip-link">
        Ir al contenido
      </a>
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="Cerrar navegación"
          onClick={() => setMobile(false)}
        />
      )}

      <aside className={"sidebar" + (mobile ? " mobile-open" : "")}>
        <div className="brand-row">
          <Link href="/" aria-label="Kairo, vista general">
            <Brand />
          </Link>
          <button
            className="icon-button mobile-close"
            aria-label="Cerrar navegación"
            onClick={() => setMobile(false)}
          >
            <X size={19} />
          </button>
        </div>

        <button
          className="company-button"
          onClick={() => {
            setMobile(false);
            setSheet("company");
          }}
        >
          <span className="company-icon">
            <Building2 size={19} strokeWidth={1.65} />
          </span>
          <span>
            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {companyDisplay}
            </strong>
            <small className="tabular-nums">{companyRut}</small>
          </span>
          <ChevronsUpDown size={14} />
        </button>

        <nav className="side-nav" aria-label="Navegación principal">
          {visibleNavigation.map((group) => (
            <div className="nav-group" key={group.group}>
              <p>{group.group}</p>
              {group.items.map(({ path: to, label, icon: Icon }) => {
                const isSelected =
                  to === "/" ? pathname === "/" : pathname.startsWith(to);
                return (
                  <Link
                    href={to}
                    className={isSelected ? "nav-link selected" : "nav-link"}
                    aria-current={isSelected ? "page" : undefined}
                    key={to}
                  >
                    <Icon size={18} strokeWidth={1.65} />
                    <span>{label}</span>
                    {to === "/" && alerts.length > 0 && <b>{alerts.length}</b>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="side-bottom">
          <Link href="/rendiciones" className="side-help">
            <Smartphone size={16} />
            Portal rendiciones
            <ArrowUpRight size={13} />
          </Link>
          <button
            className="side-help"
            onClick={() => {
              setMobile(false);
              setSheet("help");
            }}
          >
            <CircleHelp size={17} />
            Guía de la plataforma
            <ArrowUpRight size={13} />
          </button>
          <button
            className="profile-button"
            onClick={() => {
              setMobile(false);
              setSheet("profile");
            }}
          >
            <span className="avatar">{getInitials(userName)}</span>
            <span>
              <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {userName}
              </strong>
              <small>{userRoleLabel}</small>
            </span>
            <ChevronDown size={14} />
          </button>
        </div>
      </aside>

      <div className="work-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-menu"
              aria-label="Abrir navegación"
              onClick={() => setMobile(true)}
            >
              <Menu size={20} />
            </button>
            <PanelLeft className="desktop-pane" size={16} />
            <span className="crumb-parent">Espacio de trabajo</span>
            <span className="crumb-slash">/</span>
            <b>{current.label}</b>
          </div>

          <div className="top-actions">
            <Link
              href={user && user.role !== "ADMIN" ? "/payables?tab=WHATSAPP" : "/settings"}
              className="demo-indicator"
              title="Ver estado de conexión y WhatsApp"
            >
              <i
                style={{
                  background: waConnected ? "#2b9c71" : "#39a27a",
                }}
              />
              {waConnected ? "WhatsApp activo" : "Monitoreo activo"}
            </Link>
            <i className="divider" />
            <button
              aria-label="Buscar documentos"
              title="Buscar documentos (⌘K)"
              className="icon-button search-button"
              onClick={() => {
                setSearch("");
                setSheet("search");
              }}
            >
              <Search size={17} />
            </button>
            <button
              className="icon-button bell"
              aria-label={`Avisos, ${alerts.length} pendientes`}
              onClick={() => setSheet("alerts")}
            >
              <Bell size={17} />
              {alerts.length > 0 && <i />}
            </button>
          </div>
        </header>

        <main id="principal" className="main-content" ref={mainRef}>
          {children}
        </main>
      </div>

      {sheet === "company" && (
        <Modal
          title={companyFull}
          subtitle="Espacio de tesorería activo"
          close={close}
        >
          <dl className="detail-list">
            <div>
              <dt>Razón social</dt>
              <dd>{companyFull}</dd>
            </div>
            <div>
              <dt>RUT empresa</dt>
              <dd className="tabular-nums">{companyRut}</dd>
            </div>
            <div>
              <dt>Moneda</dt>
              <dd>Peso chileno (CLP)</dd>
            </div>
            <div>
              <dt>Módulos activos</dt>
              <dd>Tesorería, Conciliación, Cobranza, Rendiciones y Contabilidad</dd>
            </div>
          </dl>
        </Modal>
      )}

      {sheet === "profile" && (
        <Modal
          title={userName}
          subtitle={user?.email ?? "Perfil activo"}
          close={close}
        >
          <div className="stack">
            <dl className="detail-list">
              <div>
                <dt>Rol activo</dt>
                <dd>
                  <span className={`role-pill role-${user?.role ?? "TREASURER"}`}>
                    {userRoleLabel}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Correo</dt>
                <dd>{user?.email ?? "—"}</dd>
              </div>
              <div>
                <dt>Empresa</dt>
                <dd>{companyFull}</dd>
              </div>
            </dl>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={close}
              >
                Cerrar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={async () => {
                  close();
                  await logout();
                }}
              >
                <LogOut size={14} />
                Cerrar sesión
              </button>
            </div>
          </div>
        </Modal>
      )}

      {sheet === "help" && (
        <Modal
          title="Recorrido completo de Kairo"
          subtitle="Todo el ciclo financiero de tu empresa en un solo lugar, sin planillas ni transferencias a ciegas."
          close={close}
        >
          <ol className="guide">
            <li>
              <b>Control previo al pago:</b> Detecta automáticamente facturas
              cedidas a Factoring (Ley 19.983), compras sin Orden de Compra,
              boletas duplicadas y límites de gasto antes de liberar caja.
            </li>
            <li>
              <b>Antecedentes oficiales de proveedores:</b> Consulta cualquier
              RUT chileno para revisar perfil SII, sanciones CMF, causas en
              tribunales (PJUD/TTA) y malla societaria de socios relacionados.
            </li>
            <li>
              <b>Conciliación bancaria y contabilidad:</b> Sube cartolas
              Excel o CSV de cualquier banco, cruza movimientos 1:1, 1:N o
              parciales, guarda reglas para los meses siguientes y exporta
              asientos cuadrados a Nubox, Softland o Defontana.
            </li>
            <li>
              <b>Cobranza inteligente, pagos y rendiciones:</b> Cobra con links
              de pago online, pausa recordatorios si hay cruce de saldos o
              promesa vigente, paga nóminas directo y recibe boletas desde
              WhatsApp o el Portal de Rendiciones.
            </li>
          </ol>
          <button
            className="btn btn-primary"
            onClick={() => {
              close();
              router.push("/payables?new=1");
            }}
          >
            Ingresar documento <ArrowRight size={15} />
          </button>
        </Modal>
      )}

      {sheet === "alerts" && (
        <Modal
          title="Avisos de tesorería"
          subtitle={`${alerts.length} documentos requieren intervención.`}
          close={close}
        >
          <div className="modal-rows">
            {alerts.map((d) => (
              <button
                key={d.id}
                onClick={() => {
                  close();
                  openDocument(d);
                }}
              >
                <ShieldCheck size={18} />
                <span>
                  <b>
                    {d.isFactoringCeded
                      ? `Cedida a ${d.factoringEntity ?? "Factoring"}`
                      : d.duplicateStatus !== "NONE"
                      ? formatDuplicateLabel(d.duplicateStatus)
                      : d.notes || "Requiere revisión"}
                  </b>
                  <small>
                    {d.counterparty.name} · #{d.folio ?? "S/N"} ·{" "}
                    {formatCLP(d.totalAmount)}
                  </small>
                </span>
                <ChevronRight size={15} />
              </button>
            ))}
            {alerts.length === 0 && (
              <p className="empty">No hay avisos pendientes.</p>
            )}
          </div>
        </Modal>
      )}

      {sheet === "search" && (
        <Modal title="Buscar documentos" close={close}>
          <label className="search-box">
            <Search size={17} />
            <input
              autoFocus
              placeholder="Buscar por folio, proveedor, RUT o categoría"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="modal-rows">
            {filteredSearch.slice(0, 25).map((d) => (
              <button
                key={d.id}
                onClick={() => {
                  close();
                  openDocument(d);
                }}
              >
                <ReceiptText size={17} />
                <span>
                  <b>{d.counterparty.name}</b>
                  <small>
                    {d.docType} #{d.folio ?? "S/N"} · {formatCLP(d.totalAmount)}
                  </small>
                </span>
                <ChevronRight size={15} />
              </button>
            ))}
            {!filteredSearch.length && (
              <p className="empty">Sin documentos para esta búsqueda.</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
