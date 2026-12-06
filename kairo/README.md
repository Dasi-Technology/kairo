# Kairo Web & Core API — Sistema Operativo Financiero, Tesorería y Conciliación para LATAM

> Parte del monorepo **[Kairo](../README.md)** · Ver también la app nativa iOS/iPadOS en **[`kairo-mobile/`](../kairo-mobile/README.md)**.

**Plataforma web integral de operación financiera para PYMEs y empresas operativas en Chile y Latinoamérica**, construida para **Hack Infra Futuro 2026 (Track Fintech y Dinero)**.

Kairo centraliza todo el ciclo del dinero de la empresa en un solo lugar: **Cuentas por Pagar (AP), Escudo Pre-Pago con auditoría KYB oficial en vivo, Fondos por Rendir (web, portal móvil y WhatsApp), Nóminas Multi-Banco, Cobranza Inteligente con Payku, Conciliación Bancaria en 4 Niveles, Cruce de Saldos (Netting), Contabilidad Automática y Automatizaciones**.

---

## Principio de arquitectura: Núcleo Determinístico + IA Acotada

En finanzas, los números no pueden alucinar. Kairo separa estrictamente el cómputo financiero de la asistencia con IA:

- **100% Determinístico (enteros CLP, sin I/O ni azar):** validación de RUT chileno (Módulo 11), cuadratura matemática (`neto + IVA = total`), detección de duplicados en 3 niveles, motor de políticas (`BLOCK > WARN > PASS`), validación de nóminas bancarias (códigos SBIF y ancho fijo), cálculo de Netting, aging/DSO y asientos contables por partida doble (`Debe === Haber`).
- **IA Acotada y Verificable (Google Gemini + fallback heurístico):** extracción estructurada de boletas/facturas desde imagen o PDF, parseo asistido de cartolas no estándar y sugerencias de conciliación bancaria con explicación trazable y aprendizaje de reglas permanentes.

```mermaid
flowchart LR
    subgraph Canales["Canales de Ingreso"]
        WEB["Web App (AP / AR / Fondos)"]
        IOS["Kairo iOS App (API REST)"]
        PORTAL["Portal Público /rendiciones"]
        WA["WhatsApp Worker"]
        CSV["Cartolas CSV / XLSX"]
    end

    subgraph Core["Núcleo Financiero Kairo (Next.js + Prisma)"]
        DET["Motor Determinístico\nRUT Mod-11 · Duplicados · Políticas"]
        REC["Conciliación 4 Niveles\nStrategy Multi-Banco · 1:N · Memoria"]
        NET["Netting & Smart Dunning\nCruce de Saldos · Cobranza"]
        ACC["Contabilidad & Auditoría\nPartida Doble · RBAC · AuditLog"]
    end

    subgraph Integraciones["Integraciones Externas"]
        CROMA["Croma API\nSII · CMF · PJUD · Malla Socios"]
        GEMINI["Google Gemini\nOCR · Asistente Conciliación"]
        PAYKU["Payku API\nCheckout Webpay/Fintoc · Payout"]
    end

    subgraph Salidas["Ejecución y ERP"]
        NOM["Nóminas Multi-Banco\nBancoEstado · B. Chile · Santander · BCI"]
        ERP["Exportación Contable\nNubox · Softland · Defontana"]
    end

    WEB & IOS & PORTAL & WA --> DET
    CSV --> REC
    DET <--> CROMA
    DET <--> GEMINI
    REC <--> GEMINI
    DET --> NOM
    DET --> PAYKU
    NET --> PAYKU
    DET & REC & NET --> ACC
    ACC --> ERP
```

---

## Módulos y funcionalidades

### 1. Bandeja de Pendientes y Escudo Pre-Pago (`/`)
- Resumen ejecutivo de caja consolidada (saldo bancario, por pagar, por cobrar y alertas activas).
- Aviso inmediato de oportunidades de **Cruce de Saldos (Netting)**.
- Lista de documentos que requieren decisión en 1 clic con semáforo de políticas y trazas de evaluación.
- **Drawer de detalle editable** para inspeccionar comprobantes adjuntos, corregir campos OCR, revisar alertas de factoring/duplicados/riesgo y auditar historial completo.

### 2. Facturas, Fondos por Rendir y Nóminas Multi-Banco (`/payables`)
- **Cuentas por Pagar (AP):** registro manual o con extracción asistida, detección de **cesión a factoring (Ley 19.983)** con desvío de beneficiario, y control de umbral de Orden de Compra (OC).
- **Motor de Políticas Determinístico (`src/lib/policy-engine.ts`):** evalúa reglas puras priorizadas (`BLOCK > WARN > PASS`):
  - Validez de RUT (Módulo 11) y cuadratura matemática CLP.
  - Antigüedad del documento (umbrales configurables de alerta y bloqueo).
  - Límites por categoría de gasto (ej. alimentación/viáticos).
  - Restricción de categorías prohibidas por fondo específico (ej. `#ObraNorte`).
  - Exigencia de Orden de Compra sobre umbral configurado.
- **Detección de Duplicados en 3 Niveles (`src/lib/deterministic.ts`):** exacto por RUT + folio, probable por RUT + monto + ventana de fechas y sospecha por coincidencia en comprobantes.
- **Fondos por Rendir:** asignación de presupuestos por responsable y centro de costo, saldo disponible en tiempo real, fechas límite y cierre controlado.
- **Nómina Multi-Banco Estricta (`src/lib/payroll.ts`):** valida cuenta de cargo, RUT beneficiario, cuenta bancaria y código SBIF antes de exportar:
  - `BancoEstado` (CSV)
  - `Banco de Chile` (CSV y **TXT ancho fijo de 106 caracteres**)
  - `Banco Santander` (CSV)
  - `BCI` (CSV)
  - Formato personalizable (delimitador y formato de RUT)
- **Dispersión Directa (Payout):** integración con **Payku** (consulta de wallet y pagos firmados con HMAC-SHA256) y selección masiva mediante barra flotante.

### 3. Directorio de Proveedores, Escudo KYB y Malla Societaria (`/suppliers`)
- Consulta en tiempo real de cualquier RUT chileno a través de **Croma API** (`src/lib/croma.ts`):
  - **Perfil SII:** fecha de constitución, inicio de actividades, tramo/tamaño, capital, comuna, giros y ventas al Estado.
  - **Sanciones CMF:** listado de resoluciones oficiales con enlace directo al documento fuente.
  - **Causas Judiciales (PJUD / TTA):** conteo y muestras de causas civiles, laborales, de cobranza laboral y tributarias.
- **Scoring de riesgo contextualizado por escala empresarial** (`REGULATED_LARGE`, `ESTABLISHED`, `PYME`, `NEW_OR_MICRO`) para distinguir una gran institución regulada de una PYME con litigios laborales activos.
- **Malla Societaria Recursiva (`POST /api/suppliers/[id]/graph`):** construye el grafo de socios (personas y sociedades) y empresas relacionadas en profundidad para detectar vínculos ocultos antes de transferir.

### 4. Cuentas por Cobrar y Cobranza Inteligente (`/receivables`)
- Control de cartera abierta, cálculo de **aging** (vigente, 1–30, 31–60, 61–90, >90 días) y **DSO**.
- **Links de pago Payku Checkout:** generación de cobros en línea (Webpay, Fintoc, Khipu) con actualización de estado vía webhook (`/api/webhooks/payku`) y sincronización manual (`/api/payku/sync`).
- **Smart Dunning (`src/lib/automations.ts`):** clasifica documentos por etapa (`PRE_DUE`, `OVERDUE_EARLY`, `OVERDUE_FORMAL`, `OVERDUE_ESCALATED`), redacta recordatorios listos para envío y **pausa automáticamente** la cobranza cuando:
  - Existe **Netting** disponible con esa contraparte (evita cobrarle a quien también le debemos).
  - Hay una promesa de pago vigente registrada.
  - Existe un link de Payku pendiente o un recordatorio reciente.

### 5. Conciliación Bancaria en 4 Niveles y Vista Dual (`/reconciliation`)
- **Vista Dual:** movimientos bancarios a la izquierda ↔ facturas abiertas, gasto/ingreso directo o traspaso entre cuentas propias a la derecha, con pestañas `Por conciliar | Conciliados` y control de diferencia `$0` en vivo.
- **Patrón Strategy para cartolas (`src/lib/bank-parsers/`):** detección automática y parseo de cartolas CSV/XLSX de **BancoEstado**, **Banco de Chile**, **Santander** y formato genérico chileno.
- **Motor de Conciliación en 4 Niveles (`src/lib/agents.ts`):**
  - **Nivel 1 (100%):** RUT exacto en glosa + monto exacto.
  - **Nivel 2 (85%):** coincidencia por **Memoria Agéntica** (`AgentMemoryRule`) aprendida de conciliaciones previas, o monto exacto ±5 días con coincidencia de nombre/folio.
  - **Nivel 3 (Compuesto 1:N):** detecta 1 transferencia bancaria que suma exactamente 2 o 3 facturas abiertas de la misma contraparte.
  - **Nivel 4 (Asistido con Gemini):** analiza glosas ambiguas vía `/api/reconciliation/assist`, propone acción/categoría/documentos y permite guardar una regla permanente para futuros meses.
- **Cruce de Saldos (Netting) y Cierre de Periodos:** compensa facturas AP y AR de una misma contraparte reduciendo transferencias reales y bloquea periodos cerrados.

### 6. Contabilidad Automática y Exportación ERP (`/accounting`)
- Plan de cuentas chileno precargado (16 cuentas base de Activo, Pasivo, Ingresos y Gastos) y centros de costo (`src/lib/accounting.ts`).
- Centralización automática de facturas, gastos y pagos en **asientos cuadrados por partida doble** (`totalDebit === totalCredit`).
- Exportación lista para **Nubox**, **Softland**, **Defontana** y **CSV estándar**.
- Bitácora inmutable de auditoría (`AuditLog`) con actor, rol, entidad y detalle de cada operación.

### 7. Automatizaciones Visuales (`/automations`)
- Galería de flujos configurables y editor visual de reglas (`src/lib/automation-shortcuts.ts`, `src/lib/automation-runner.ts`):
  - Cobranza inteligente automática (Smart Dunning).
  - Recordatorios de cierre de fondos por rendir.
  - Vigilancia pre-nómina de proveedores vía Croma.
  - Ejecución bajo demanda o simulación (*dry-run*) con registro en `BackgroundJob`.

### 8. Portal Público Móvil (`/rendiciones`) y Canal WhatsApp
- **Portal `/rendiciones`:** acceso móvil sin contraseña para colaboradores en terreno; valida su RUT con Módulo 11 en vivo, muestra sus fondos asignados, permite subir foto/PDF de boleta con extracción automática y refleja el saldo restante al instante.
- **Worker de WhatsApp (`worker/whatsapp-worker.ts`):** cliente opcional basado en `whatsapp-web.js` con QR gestionado desde `/settings`. Recibe fotos o PDFs enviados por el equipo y los envía al webhook autenticado `/api/webhooks/whatsapp`.

### 9. Autenticación, RBAC y Segregación de Funciones (`/login`, `/settings`)
- Hashing de contraseñas con `crypto.scrypt` y sesiones firmadas con HMAC-SHA256 en cookie `HttpOnly` (`kairo_session`).
- Control de acceso por rol (`src/lib/auth.ts`):

| Rol | Etiqueta | Aprobar Docs | Exportar Nómina | Conciliar | Contabilidad | Cobranza | Gestión Equipo / Config |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `ADMIN` | Administrador | Sí | Sí | Sí | Sí | Sí | Sí |
| `APPROVER` | Aprobador / Gerencia | Sí | No | No | No | Sí | No |
| `TREASURER` | Tesorero / Contador | No | Sí | Sí | Sí | Sí | No |
| `SUBMITTER` | Rendidor / Colaborador | No | No | No | No | No | No |

- **Segregación de funciones (`enforceSegregation`):** cuando está activa en configuración, impide que el mismo usuario que creó o rindió un documento pueda aprobarlo.

---

## Stack tecnológico

| Capa | Tecnología |
| :--- | :--- |
| Framework Full-Stack | Next.js 15 (App Router) · React 19 · TypeScript 5.8 |
| Estilos y Animaciones | Tailwind CSS v4 · CSS custom design system · Lucide Icons · GSAP |
| Base de Datos y ORM | Prisma 6 · SQLite (portable y reproducible en 1 comando) |
| Inteligencia Artificial | Vercel AI SDK (`ai` + `@ai-sdk/google`) · Google Gemini |
| Datos Públicos / KYB Chile | Croma API (`api.croma.run`) — SII, CMF, PJUD, TTA y Malla Societaria |
| Pagos y Cobros Chile | Payku API (Checkout Webpay/Fintoc/Khipu + Payout + Webhooks HMAC) |
| Archivos y Mensajería | `xlsx` (cartolas Excel/CSV) · `qrcode` · `whatsapp-web.js` (worker opcional) |
| Validación y Testing | Zod v4 · Node Test Runner (`tsx --test`) |

---

## Estructura del proyecto

```text
kairo/
├── prisma/
│   ├── schema.prisma          # 22 modelos relacionales (org, docs, bancos, contabilidad, pagos, reglas)
│   └── seed.ts                # Escenario demo end-to-end: Constructora Andes SpA
├── public/                    # Assets estáticos (tipografía, logotipo, fondos)
├── src/
│   ├── middleware.ts          # Protección de rutas y sesión cookie HttpOnly
│   ├── app/
│   │   ├── page.tsx           # / — Bandeja de Pendientes y KPIs de caja
│   │   ├── payables/          # /payables — Facturas AP, Fondos por Rendir, WhatsApp y Nóminas
│   │   ├── receivables/       # /receivables — Cuentas por Cobrar, Smart Dunning y Payku Checkout
│   │   ├── suppliers/         # /suppliers — Directorio, Auditoría Croma y Malla Societaria
│   │   ├── reconciliation/    # /reconciliation — Conciliación Dual, Cartolas, Gemini y Netting
│   │   ├── accounting/        # /accounting — Plan de Cuentas, Asientos y Exportación ERP
│   │   ├── automations/       # /automations — Reglas y Automatizaciones Financieras
│   │   ├── rendiciones/       # /rendiciones — Portal Público Móvil por RUT sin login
│   │   ├── settings/          # /settings — Políticas, Banco/Nómina, Equipo y Sesión WhatsApp
│   │   ├── login/             # /login — Inicio de sesión con accesos rápidos de demo
│   │   └── api/               # 36 route handlers REST organizados por dominio
│   ├── components/            # Shell, contexto global, drawers, modales y editores visuales
│   ├── features/              # Hojas de estilo modulares por dominio (AP, proveedores, automatizaciones)
│   └── lib/
│       ├── deterministic.ts   # RUT Mod-11, matemática CLP, duplicados 3 niveles, Netting
│       ├── policy-engine.ts   # Motor determinístico de políticas (Strategy BLOCK/WARN/PASS)
│       ├── agents.ts          # Motor de conciliación bancaria en 4 niveles + memoria
│       ├── bank-parsers/      # Patrón Strategy para cartolas (BancoEstado, B. Chile, Santander, Genérico)
│       ├── croma.ts           # Integración Croma API, scoring contextual y grafo societario
│       ├── payku.ts           # Checkout, Payout, Wallet y firma HMAC-SHA256 estilo Payku
│       ├── payroll.ts         # Validación estricta y generadores de nóminas (CSV y TXT ancho fijo)
│       ├── accounting.ts      # Plan de cuentas chileno, partida doble y exportadores ERP
│       ├── receivables.ts     # Aging, DSO y mensajes de cobranza
│       ├── automations.ts     # Planificador de Smart Dunning, cierre de fondos y pre-nómina
│       ├── automation-runner.ts / automation-shortcuts.ts
│       ├── gemini.ts          # OCR estructurado y asistente de conciliación con fallback heurístico
│       ├── auth.ts            # scrypt, sesiones HMAC, RBAC y AuditLog
│       └── jobs.ts / storage.ts / format.ts / clipboard.ts / prisma.ts
├── tests/
│   ├── core.test.ts           # Determinístico, Políticas, Conciliación, Croma, RBAC, Nóminas, AR, ERP
│   ├── automations.test.ts    # Smart Dunning, Netting pause, recordatorios de fondos y Croma watch
│   ├── payku.test.ts          # PHP urlencode, firma HMAC-SHA256, códigos SBIF y normalización
│   └── clipboard.test.ts      # Copiado seguro en navegadores y modales
└── worker/
    └── whatsapp-worker.ts     # Worker opcional para recepción de boletas/facturas por WhatsApp
```

---

## Modelo de datos (Prisma)

El esquema ([prisma/schema.prisma](./prisma/schema.prisma)) define **22 modelos** agrupados en 5 dominios:

- **Organización y Seguridad:** `Organization`, `User`, `CompanySettings`, `AuditLog`, `WhatsAppSession`.
- **Operación Documental y Fondos:** `Counterparty`, `CostCenter`, `Fund`, `Document`, `DocumentCapture`.
- **Bancos, Conciliación y Memoria:** `BankAccount`, `ReconciliationPeriod`, `BankTransaction`, `ReconciliationMatch`, `AgentTrace`, `AgentMemoryRule`.
- **Contabilidad:** `AccountingAccount`, `JournalEntry`, `JournalLine`.
- **Pagos y Automatizaciones:** `PaykuPayment`, `AutomationRule`, `BackgroundJob`.

---

## API REST (resumen por dominio)

| Dominio | Endpoints principales |
| :--- | :--- |
| **Autenticación y Equipo** | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/register`, `GET/POST /api/users`, `PATCH/DELETE /api/users/[id]` |
| **Inbox y Documentos** | `GET /api/inbox`, `GET/POST /api/documents`, `GET/PATCH/DELETE /api/documents/[id]`, `POST /api/uploads`, `GET /api/files/[filename]`, `PATCH/DELETE /api/captures/[id]` |
| **Fondos y Portal Móvil** | `GET/POST /api/funds`, `GET/PATCH/DELETE /api/funds/[id]`, `GET/POST /api/portal/rendiciones` |
| **Proveedores y KYB (Croma)** | `GET/POST /api/suppliers`, `GET/PATCH/DELETE /api/suppliers/[id]`, `POST /api/suppliers/[id]/audit`, `POST /api/suppliers/[id]/graph` |
| **Nóminas y Payku** | `GET/POST /api/payroll`, `POST /api/payku/checkout`, `POST /api/payku/payout`, `GET /api/payku/wallet`, `POST /api/payku/sync`, `POST /api/webhooks/payku` |
| **Cobranza y Conciliación** | `GET/POST /api/receivables`, `GET/POST /api/reconciliation`, `POST /api/reconciliation/assist` |
| **Contabilidad y Auditoría** | `GET/POST /api/accounting`, `GET /api/audit`, `GET/PATCH /api/settings` |
| **Automatizaciones, Jobs y WhatsApp** | `GET/POST /api/automations`, `GET/POST /api/automations/rules`, `PATCH/DELETE /api/automations/rules/[id]`, `POST /api/automations/rules/[id]/run`, `GET /api/jobs`, `GET/POST /api/whatsapp/session`, `POST /api/webhooks/whatsapp` |

---

## Puesta en marcha rápida

### Requisitos previos
- **Node.js 20+**
- **pnpm** (recomendado) o `npm`

### 1. Instalar dependencias y preparar la base de datos

```bash
pnpm install
pnpm exec prisma generate
pnpm db:push
pnpm db:seed
```

### 2. Configurar variables de entorno (`.env`)

Crea un archivo `.env` dentro de `kairo/`. La aplicación **funciona de inmediato en modo local** incluso sin configurar API keys externas (usa los datos auditados del seed y fallbacks heurísticos), y activa integraciones en vivo al completar las claves correspondientes:

```env
# Base de datos SQLite local (requerida)
DATABASE_URL="file:./dev.db"

# Seguridad de sesiones y webhooks (recomendada en producción)
AUTH_SECRET="cambia-este-secreto-en-produccion"
WEBHOOK_SECRET="kairo-local-webhook-secret"
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# Google Gemini (opcional — activa OCR avanzado y asistente IA en conciliación)
GEMINI_API_KEY=""
GEMINI_MODEL="gemini-2.5-flash"

# Croma API (opcional — activa auditoría KYB SII/CMF/PJUD y malla societaria en vivo)
CROMA_API_KEY=""

# Payku (opcional — activa Checkout Webpay/Fintoc y Payout en sandbox o producción)
PAYKU_BASE_URL="https://des.payku.cl"
PAYKU_PUBLIC_TOKEN=""
PAYKU_PRIVATE_TOKEN=""

# Worker de WhatsApp (opcional — solo si ejecutas `pnpm whatsapp`)
KAIRO_BASE_URL="http://localhost:3000"
PUPPETEER_EXECUTABLE_PATH=""
```

### 3. Iniciar la aplicación

```bash
pnpm dev -p 3000
```

Abre **[http://localhost:3000](http://localhost:3000)**.

*(Opcional)* Para activar la recepción de boletas/facturas por WhatsApp en otra terminal:

```bash
pnpm whatsapp
```

---

## Escenario demo y credenciales (`Constructora Andes SpA`)

El comando `pnpm db:seed` carga un escenario realista de **Constructora Andes SpA** (`RUT 76.842.190-0`) con empresas reales chilenas (`Sodimac S.A.`, `Entel PCS`, `Banco Itaú Chile`, `Health Consulting Partners SpA`, `Abastecimiento Ágil SpA`), dos cuentas bancarias, facturas con cesión a factoring, duplicados detectados, fondos por rendir, cartola lista para conciliar, oportunidades de Netting y asientos contables.

### Cuentas de prueba (contraseña para todas: `kairo123`)

| Correo | Rol | Uso sugerido en la evaluación |
| :--- | :--- | :--- |
| `admin@constructoraandes.cl` | `ADMIN` | Vista completa: aprobaciones, proveedores, conciliación, contabilidad, Payku y configuración |
| `gerencia@constructoraandes.cl` | `APPROVER` | Aprobación de documentos con segregación de funciones |
| `tesoreria@constructoraandes.cl` | `TREASURER` | Nóminas bancarias, conciliación en vista dual, cobranza y exportación ERP |
| `terreno@constructoraandes.cl` | `SUBMITTER` | Rendición de boletas desde terreno (acceso acotado) |

### Recorrido sugerido (3 minutos)

1. **`/` (Pendientes):** revisa la caja consolidada, el aviso de **Netting** y abre un documento bloqueado por **Factoring (Ley 19.983)** o **Duplicado** para ver el escudo pre-pago y las trazas.
2. **`/suppliers` (Proveedores):** inspecciona el semáforo de riesgo contextual (SII/CMF/PJUD) y abre **Ver socios y empresas** para navegar la malla societaria.
3. **`/payables` (Facturas y Fondos):** selecciona facturas aprobadas con la barra flotante y genera una **Nómina Multi-Banco** o prueba el flujo de **Fondos por Rendir**.
4. **`/rendiciones` (Portal Móvil):** ingresa el RUT `18.332.510-8` (Carlos Méndez) sin contraseña para rendir una boleta contra `#ObraNorte`.
5. **`/reconciliation` (Conciliación Dual):** prueba el cruce `1:N` (diferencia `$0`), el botón **Sugerir** (Gemini / reglas) y la ejecución de **Cruce de Saldos (Netting)**.
6. **`/receivables`, `/accounting` y `/automations`:** revisa el plan de **Smart Dunning** (con pausa automática por Netting), los asientos cuadrados por partida doble exportables a **Nubox / Softland / Defontana** y las reglas automáticas.

---

## Pruebas automatizadas

```bash
pnpm test
```

Valida **15 casos** distribuidos en 4 suites:
- **`tests/core.test.ts`:** RUT Módulo 11, matemática CLP, detección de duplicados, Netting, motor de políticas (`BLOCK > WARN > PASS`), conciliación en niveles 1/2/3, scoring de riesgo Croma, hashing `scrypt` + RBAC + segregación de funciones, validación estricta de nómina (incluyendo ancho fijo Banco de Chile de 106 chars), aging/DSO en AR y exportación contable cuadrada (Nubox/Softland/Defontana).
- **`tests/automations.test.ts`:** Smart Dunning con pausa automática por Netting y promesas de pago, recordatorios de cierre de fondos y vigilancia pre-nómina Croma.
- **`tests/payku.test.ts`:** codificación PHP `urlencode`, firma HMAC-SHA256, mapeo SBIF de 4 dígitos y normalización de estados.
- **`tests/clipboard.test.ts`:** copiado seguro al portapapeles con fallback en diálogos y contextos no seguros.

---

## Scripts disponibles

| Comando | Descripción |
| :--- | :--- |
| `pnpm dev` | Inicia el servidor de desarrollo Next.js |
| `pnpm build` | Compila el build de producción |
| `pnpm start` | Ejecuta el build de producción |
| `pnpm test` | Ejecuta las 15 pruebas automatizadas con `tsx --test` |
| `pnpm lint` | Ejecuta el linter de Next.js |
| `pnpm db:push` | Sincroniza el esquema Prisma con SQLite |
| `pnpm db:seed` | Carga el escenario demo completo (`Constructora Andes SpA`) |
| `pnpm db:reset` | Reinicia la base SQLite desde cero y vuelve a ejecutar el seed |
| `pnpm whatsapp` | Inicia el worker opcional de ingesta por WhatsApp |
