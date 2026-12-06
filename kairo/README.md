# Kairo — Tesorería, Conciliación y Control Financiero para LATAM

Plataforma web de operación financiera para PYMEs y empresas operativas en Chile, construida para **Hack Infra Futuro 2026 (Track Fintech y Dinero)**.

Centraliza **Pendientes**, **Facturas y Fondos por Rendir**, **Proveedores (con antecedentes reales vía Croma API)**, **Conciliación Bancaria en Vista Dual** (con asistente **Google Gemini**, carga de cartolas multi-banco con Patrón Strategy y Cruce de Saldos) y un **Portal Público de Rendiciones (`/rendiciones`)**.

---

## Puesta en marcha rápida

```bash
pnpm install
pnpm exec prisma generate
pnpm db:push
pnpm db:seed
pnpm dev -p 3000
```

Abre **http://localhost:3000**.

### Variables de entorno (`.env`)
```env
DATABASE_URL="file:./dev.db"
CROMA_API_KEY="croma_live_..."
GEMINI_API_KEY=""          # Pega tu API key de Google Gemini
GEMINI_MODEL="gemini-2.5-flash"
```

### Comandos útiles
- `pnpm db:reset` — Reinicia SQLite y vuelve a cargar la historia demo con empresas reales chilenas (`Sodimac S.A.`, `Health Consulting Partners SpA`, `Abastecimiento Ágil SpA`, `Banco Itaú Chile`, `Entel PCS`).
- `pnpm build` — Build de producción Next.js.

---

## Rutas principales
| Ruta | Descripción |
| :--- | :--- |
| `/` | **Pendientes:** KPIs de caja, aviso de cruce de saldos, pendientes en 1 clic, historial y drawer editable |
| `/payables` | **Facturas y Gastos:** AP con barra flotante de selección masiva, nómina multi-banco CSV, Fondos por Rendir y Recibidos por WhatsApp |
| `/suppliers` | **Proveedores:** consulta en vivo de cualquier RUT en Croma (SII, CMF, PJUD, TTA) + **Ver socios y empresas** (recursivo) |
| `/reconciliation` | **Conciliación Bancaria:** Vista Dual (`Banco ↔ Facturas / Gasto sin factura`), Patrón Strategy para cartolas (BancoEstado, Banco de Chile, Santander), sugerencias Gemini, reglas recordadas y Cruce de Saldos |
| `/rendiciones` | **Portal Público Móvil:** ingreso rápido de rendiciones por RUT (validación Módulo 11 en vivo) sin contraseña |
