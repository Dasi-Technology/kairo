"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import gsap from "gsap";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Receipt,
  ShieldCheck,
} from "lucide-react";
import { validateRutMod11 } from "@/lib/deterministic";
import { Brand } from "@/components/KairoUi";

const TEAM_PROFILES = [
  { email: "admin@constructoraandes.cl", label: "Admin", desc: "Dirección y configuración" },
  { email: "gerencia@constructoraandes.cl", label: "Gerencia", desc: "Aprobación de pagos" },
  { email: "tesoreria@constructoraandes.cl", label: "Tesorería", desc: "Conciliación y nóminas" },
  { email: "terreno@constructoraandes.cl", label: "Terreno", desc: "Rendición de boletas" },
];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next") || "/";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("admin@constructoraandes.cl");
  const [password, setPassword] = useState("kairo123");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companyRut, setCompanyRut] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      if (!cardRef.current) return;
      gsap.fromTo(
        cardRef.current,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.36,
          ease: "power2.out",
          clearProps: "transform,opacity",
        }
      );
      const photo = cardRef.current.querySelector(".balance-photo");
      if (photo) {
        gsap.fromTo(
          photo,
          { scale: 1.06 },
          {
            scale: 1,
            duration: 1.2,
            ease: "power3.out",
            clearProps: "transform",
          }
        );
      }
    });
    return () => media.revert();
  }, []);

  const rutCheck = companyRut.trim()
    ? validateRutMod11(companyRut)
    : { valid: false, formatted: "" };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email, password }
          : { email, password, name, companyName, companyRut };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo autenticar.");
        return;
      }
      router.replace(nextUrl);
      router.refresh();
    } catch {
      setError("Error de red al conectar con Kairo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="portal-page">
      <div className="portal-wrap" ref={cardRef}>
        <div className="panel login-card">
          <div className="login-hero">
            <div className="balance-photo" />
            <div className="balance-shade" />
            <Brand compact />
            <div>
              <strong style={{ fontSize: 15, fontWeight: 560, display: "block" }}>
                Sistema operativo financiero
              </strong>
              <p>Tesorería, conciliación bancaria, cobranza online y contabilidad integrada.</p>
            </div>
          </div>

          <div className="login-body">
            <div className="segmented" style={{ width: "100%" }}>
              <button
                type="button"
                style={{ flex: 1, justifyContent: "center" }}
                className={mode === "login" ? "active" : ""}
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
              >
                Iniciar sesión
              </button>
              <button
                type="button"
                style={{ flex: 1, justifyContent: "center" }}
                className={mode === "register" ? "active" : ""}
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
              >
                Crear nueva empresa
              </button>
            </div>

            <form onSubmit={handleSubmit} className="stack">
              {mode === "register" && (
                <>
                  <label className="field">
                    Razón social de la empresa
                    <input
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Ej. Ingeniería del Sur SpA"
                    />
                  </label>
                  <label className="field">
                    RUT Empresa
                    <input
                      required
                      value={companyRut}
                      onChange={(e) => setCompanyRut(e.target.value)}
                      placeholder="76.123.456-K"
                      className={
                        "tabular-nums " +
                        (!companyRut
                          ? ""
                          : rutCheck.valid
                          ? "input-valid"
                          : "input-invalid")
                      }
                    />
                    {companyRut && (
                      <span
                        className={
                          "rut-feedback " + (rutCheck.valid ? "valid" : "invalid")
                        }
                      >
                        {rutCheck.valid ? (
                          <>
                            <CheckCircle2 size={12} /> RUT válido ({rutCheck.formatted})
                          </>
                        ) : (
                          <>
                            <AlertCircle size={12} />{" "}
                            {rutCheck.reason ?? "RUT inválido"}
                          </>
                        )}
                      </span>
                    )}
                  </label>
                  <label className="field">
                    Tu nombre completo
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej. María González"
                    />
                  </label>
                </>
              )}

              <label className="field">
                Correo electrónico
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>

              <label className="field">
                Contraseña
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>

              {error && (
                <div className="alert-danger" role="alert">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn btn-dark"
                style={{ width: "100%" }}
              >
                <span>
                  {loading
                    ? "Ingresando…"
                    : mode === "login"
                    ? "Entrar a Kairo"
                    : "Crear empresa y entrar"}
                </span>
                <ArrowRight size={15} />
              </button>
            </form>

            {mode === "login" && (
              <div
                className="stack"
                style={{
                  gap: 9,
                  paddingTop: 14,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <div
                  className="muted"
                  style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5 }}
                >
                  <ShieldCheck size={14} color="#2656d9" />
                  <span>
                    Cambiar perfil de acceso · Constructora Andes SpA
                  </span>
                </div>
                <div className="role-grid">
                  {TEAM_PROFILES.map((u) => (
                    <button
                      key={u.email}
                      type="button"
                      onClick={() => {
                        setEmail(u.email);
                        setPassword("kairo123");
                      }}
                      className={
                        "role-card" + (email === u.email ? " active" : "")
                      }
                    >
                      <strong>{u.label}</strong>
                      <small>{u.desc}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <Link href="/rendiciones" className="text-link">
            <Receipt size={14} />
            <span>¿Eres colaborador en terreno? Ir al Portal de Rendiciones</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="portal-page" />}>
      <LoginContent />
    </Suspense>
  );
}
