"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check } from "lucide-react";
import gsap from "gsap";
import {
  DocumentDetailDrawer,
  type DrawerDocument,
} from "./DocumentDetailDrawer";
import { promoteTopLayerToast } from "./KairoUi";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface AuthOrganization {
  id: string;
  name: string;
  rut: string;
}

interface KairoContextValue {
  refreshKey: number;
  triggerRefresh: () => void;
  notify: (message: string) => void;
  openDocument: (docOrId: DrawerDocument | string) => void;
  alerts: DrawerDocument[];
  waConnected: boolean;
  user: AuthUser | null;
  organization: AuthOrganization | null;
  ocThresholdClp: number;
  logout: () => Promise<void>;
}

const KairoContext = createContext<KairoContextValue | null>(null);

export function useKairo() {
  const ctx = useContext(KairoContext);
  if (!ctx) throw new Error("useKairo must be used within KairoProvider");
  return ctx;
}

export function KairoProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(
    null
  );
  const [activeDoc, setActiveDoc] = useState<DrawerDocument | null>(null);
  const [alerts, setAlerts] = useState<DrawerDocument[]>([]);
  const [waConnected, setWaConnected] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<AuthOrganization | null>(null);
  const [ocThresholdClp, setOcThresholdClp] = useState(2500000);

  const toastSeq = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastRef = useRef<HTMLDivElement>(null);

  const isStandalone =
    pathname.startsWith("/rendiciones") || pathname.startsWith("/login");

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const notify = useCallback((message: string) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, message });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);

  const openDocument = useCallback((docOrId: DrawerDocument | string) => {
    if (typeof docOrId !== "string") {
      setActiveDoc(docOrId);
      return;
    }
    fetch(`/api/documents/${docOrId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.document) setActiveDoc(d.document);
      })
      .catch(() => {});
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setOrganization(null);
    setAlerts([]);
    router.replace("/login");
  }, [router]);

  useEffect(() => {
    if (isStandalone) return;
    let active = true;

    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => {
        if (r.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((d) => {
        if (!active || !d) return;
        if (d.user) setUser(d.user);
        if (d.organization) setOrganization(d.organization);
      })
      .catch(() => {});

    fetch("/api/inbox", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        if (d.exceptions) setAlerts(d.exceptions);
        if (typeof d.kpis?.ocThresholdClp === "number") {
          setOcThresholdClp(d.kpis.ocThresholdClp);
        }
      })
      .catch(() => {});

    fetch("/api/whatsapp/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.session) {
          setWaConnected(d.session.status === "CONNECTED");
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [pathname, isStandalone, refreshKey, router]);

  useIsomorphicLayoutEffect(() => {
    const el = toastRef.current;
    if (!toast || !el) return;
    promoteTopLayerToast(el);
    return () => {
      if (typeof el.hidePopover === "function") {
        try {
          if (el.matches(":popover-open")) {
            el.hidePopover();
          }
        } catch {
          // Ignore cleanup errors when element is already detached.
        }
      }
    };
  }, [toast]);

  useEffect(() => {
    if (!toast || !toastRef.current) return;
    const motion = gsap.matchMedia();
    motion.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        toastRef.current,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.22, ease: "power2.out" }
      );
    });
    return () => motion.revert();
  }, [toast]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  return (
    <KairoContext.Provider
      value={{
        refreshKey,
        triggerRefresh,
        notify,
        openDocument,
        alerts,
        waConnected,
        user,
        organization,
        ocThresholdClp,
        logout,
      }}
    >
      {children}

      <DocumentDetailDrawer
        doc={activeDoc}
        onClose={() => setActiveDoc(null)}
        onUpdated={() => {
          triggerRefresh();
          notify("Documento actualizado");
        }}
        ocThresholdClp={ocThresholdClp}
      />

      {toast && (
        <div
          className="toast"
          role="status"
          popover="manual"
          data-kairo-toast="true"
          ref={toastRef}
        >
          <Check size={16} />
          {toast.message}
        </div>
      )}
    </KairoContext.Provider>
  );
}
