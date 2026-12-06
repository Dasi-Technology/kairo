"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Shield, UserPlus } from "lucide-react";

interface TeamUser {
  id: string;
  email: string;
  name: string;
  rut: string | null;
  role: "ADMIN" | "APPROVER" | "TREASURER" | "SUBMITTER";
  active: boolean;
}

const ROLES = [
  { value: "ADMIN", label: "Administrador" },
  { value: "APPROVER", label: "Aprobador / Gerencia" },
  { value: "TREASURER", label: "Tesorero / Contador" },
  { value: "SUBMITTER", label: "Rendidor / Terreno" },
] as const;

export function TeamManagementPanel() {
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<TeamUser["role"]>("TREASURER");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/users", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setUsers(data.users ?? []);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, role }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "No se pudo crear usuario.");
      return;
    }
    setName("");
    setEmail("");
    setPassword("");
    setMsg(`Usuario ${data.user.name} creado.`);
    void loadUsers();
  }

  async function handleRoleChange(userId: string, nextRole: string) {
    setErr(null);
    const res = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "No se pudo actualizar rol.");
      return;
    }
    setMsg("Rol actualizado y registrado en auditoría.");
    void loadUsers();
  }

  async function handleToggleActive(u: TeamUser) {
    setErr(null);
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !u.active }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "No se pudo cambiar estado.");
      return;
    }
    void loadUsers();
  }

  return (
    <section className="panel card-padded">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          paddingBottom: 14,
          borderBottom: "1px solid var(--line)",
        }}
      >
        <span
          className="metric-icon cobalt"
          style={{ width: 36, height: 36, borderRadius: 8 }}
        >
          <Shield size={18} />
        </span>
        <div>
          <h2>Equipo, roles y permisos de aprobación</h2>
          <p className="muted">
            Separa quién ingresa facturas (Terreno/Tesorería) de quién las aprueba
            (Gerencia) y quién exporta nóminas (Tesorería/Admin).
          </p>
        </div>
      </div>

      {msg && (
        <div className="alert-success">
          <CheckCircle2 size={15} />
          <span>{msg}</span>
        </div>
      )}
      {err && <div className="alert-danger">{err}</div>}

      <div
        className="table-scroll"
        style={{ border: "1px solid var(--line)", borderRadius: 9 }}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th>Usuario</th>
              <th>Rol</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.name}</strong>
                  <small className="secondary-line">{u.email}</small>
                </td>
                <td>
                  <select
                    value={u.role}
                    onChange={(e) => handleRoleChange(u.id, e.target.value)}
                    style={{ fontSize: 12, padding: "6px 9px" }}
                  >
                    {ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(u)}
                    className={"badge " + (u.active ? "badge-APPROVED" : "badge-PENDING")}
                  >
                    <i />
                    {u.active ? "Activo" : "Inactivo"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleAddUser} className="five-col-grid">
        <label className="field">
          Nombre completo
          <input
            required
            placeholder="Nombre"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          Correo
          <input
            required
            type="email"
            placeholder="correo@empresa.cl"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          Contraseña
          <input
            required
            type="password"
            minLength={6}
            placeholder="Mín. 6 caracteres"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="field">
          Rol
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as TeamUser["role"])}
          >
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-dark">
          <UserPlus size={14} />
          Agregar
        </button>
      </form>
    </section>
  );
}
