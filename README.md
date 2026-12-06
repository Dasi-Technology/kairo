# Kairo — Sistema Operativo Financiero, Tesorería y Conciliación para LATAM

**Plataforma integral de operación financiera para PYMEs y empresas operativas en Chile y Latinoamérica**, construida para **Hack Infra Futuro 2026 (Track Fintech y Dinero)**.

Este monorepo reúne el ecosistema completo de **Kairo**: la plataforma web full-stack con su motor financiero, API REST y worker de WhatsApp ([`kairo/`](./kairo/README.md)), y la aplicación nativa para iOS/iPadOS en SwiftUI ([`kairo-mobile/`](./kairo-mobile/README.md)).

---

## Proyectos en este repositorio

| Proyecto | Descripción | Stack principal | Tests | Documentación |
| :--- | :--- | :--- | :--- | :--- |
| **[`kairo/`](./kairo/)** | Aplicación Web, Motor Financiero Determinístico, API REST (36 endpoints), Base de Datos Prisma y Worker de WhatsApp | Next.js 15 · React 19 · TypeScript · Prisma 6 (SQLite) · Google Gemini · Croma API · Payku | **15** (`pnpm test`) | [Ver README de `kairo`](./kairo/README.md) |
| **[`kairo-mobile/`](./kairo-mobile/)** | Aplicación Nativa iOS/iPadOS con SwiftUI, Swift Package `KairoCore`, Widgets, Dynamic Island Live Activities, Share Extension y Siri/App Intents | Swift 6 · SwiftUI · Swift Testing · WidgetKit · ActivityKit · AppIntents · Keychain | **19** (`swift test`) | [Ver README de `kairo-mobile`](./kairo-mobile/README.md) |

---

## El problema que resuelve

En las empresas operativas de Chile y LATAM, el control del dinero ocurre entre portales bancarios, correos, WhatsApp, el SII y planillas Excel:

- Se transfieren pagos a ciegas sin verificar **cesiones a factoring (Ley 19.983)**, **facturas duplicadas** ni **riesgo legal/regulatorio del proveedor (SII, CMF, PJUD)**.
- Los equipos en terreno acumulan boletas físicas y rendiciones que demoran semanas en validarse y reembolsarse.
- El cierre mensual requiere conciliar cartolas multi-banco manualmente y armar nóminas susceptibles a errores de formato bancario.
- Se ejecutan gestiones de cobranza contra clientes a los que simultáneamente se les debe como proveedores, en vez de compensar saldos (**Netting**).

---

## Arquitectura del ecosistema

Kairo aplica una separación estricta entre **Núcleo Determinístico** (enteros CLP, RUT Módulo 11, duplicados en 3 niveles, políticas `BLOCK > WARN > PASS`, nóminas SBIF, Netting, partida doble) e **IA Acotada y Verificable** (Google Gemini para OCR de comprobantes y asistencia de conciliación con fallback heurístico), compartiendo las mismas reglas de negocio tanto en TypeScript (`kairo/`) como en Swift 6 (`kairo-mobile/Packages/KairoCore`).

```mermaid
flowchart LR
    subgraph Clientes["Clientes y Canales"]
        WEB["Kairo Web\nNext.js 15 · App Router"]
        IOS["Kairo iOS / iPadOS\nSwiftUI · Widgets · Live Activities\nShare Extension · Siri Intents"]
        PORTAL["Portal Público /rendiciones\nRUT Módulo 11 sin login"]
        WA["WhatsApp Worker\nwhatsapp-web.js"]
    end

    subgraph Backend["Kairo Core API (kairo/)"]
        API["36 Endpoints REST\nRBAC · Segregación de Funciones"]
        DET["Motor Determinístico\nRUT Mod-11 · Duplicados · Políticas"]
        REC["Conciliación 4 Niveles\nStrategy Multi-Banco · 1:N · Memoria"]
        NET["Netting & Smart Dunning\nCruce de Saldos · Cobranza"]
        ACC["Contabilidad Automática\nPartida Doble · AuditLog"]
    end

    subgraph Externos["Integraciones Chile & IA"]
        CROMA["Croma API\nSII · CMF · PJUD · Malla Socios"]
        GEMINI["Google Gemini\nOCR Comprobantes · Asistente"]
        PAYKU["Payku API\nCheckout Webpay/Fintoc · Payout"]
    end

    subgraph Salidas["Ejecución Bancaria y ERP"]
        NOM["Nóminas Multi-Banco\nBancoEstado · B. Chile · Santander · BCI"]
        ERP["Exportación ERP\nNubox · Softland · Defontana"]
    end

    WEB & IOS & PORTAL & WA --> API
    API --> DET & REC & NET & ACC
    DET & REC <--> GEMINI
    DET <--> CROMA
    DET & NET <--> PAYKU
    DET --> NOM
    ACC --> ERP
```

---

## Capacidades destacadas

- **Escudo Pre-Pago y Auditoría KYB en vivo:** valida factoring (Ley 19.983), duplicados en 3 niveles, políticas de gasto/OC y consulta antecedentes oficiales en **Croma API** (SII, sanciones CMF, causas PJUD/TTA y **Malla Societaria Recursiva**).
- **Conciliación Bancaria en 4 Niveles + Vista Dual:** parsea cartolas de BancoEstado, Banco de Chile, Santander y formato genérico (Patrón Strategy), concilia automáticamente niveles 1/2/3 (`1:N` con diferencia `$0`), asiste glosas ambiguas con **Google Gemini** y aprende reglas permanentes (**Memoria Agéntica**).
- **Nóminas Multi-Banco Estrictas y Payku:** genera archivos validados con códigos SBIF (incluyendo ancho fijo de 106 caracteres para Banco de Chile), ejecuta dispersiones vía **Payku Payout** y genera links de cobro **Payku Checkout** (Webpay, Fintoc, Khipu).
- **Netting y Smart Dunning:** detecta contrapartes que son cliente y proveedor al mismo tiempo, propone el cruce de saldos y pausa automáticamente la cobranza para no cobrarle a quien le debemos.
- **Contabilidad Automática y Exportación ERP:** plan de cuentas chileno (16 cuentas base), asientos cuadrados por partida doble (`Debe === Haber`) y exportación a **Nubox**, **Softland**, **Defontana** y CSV estándar.
- **Experiencia Nativa Apple (`kairo-mobile`):** escáner de boletas con cámara, Share Extension desde WhatsApp/Mail/Archivos, Live Activities en Dynamic Island para auditorías Croma, Widgets de caja en pantalla bloqueada y 4 atajos de Siri/Action Button.

---

## Puesta en marcha rápida

### 1. Levantar la plataforma Web y API (`kairo/`)

```bash
cd kairo
pnpm install
pnpm exec prisma generate
pnpm db:push
pnpm db:seed
pnpm dev -p 3000
```

La plataforma queda disponible en **[http://localhost:3000](http://localhost:3000)**. Funciona de inmediato sin configurar claves externas gracias al escenario demo precargado (`Constructora Andes SpA`) y fallbacks heurísticos; revisa [kairo/README.md](./kairo/README.md) para activar Croma, Google Gemini, Payku y el worker de WhatsApp.

### 2. Ejecutar la app nativa iOS (`kairo-mobile/`)

1. Abre `kairo-mobile/Kairo.xcodeproj` en Xcode.
2. Selecciona el esquema **`Kairo`** y ejecuta en Simulador iOS (se conecta por defecto a `http://localhost:3000`; en dispositivo físico configura la URL de tu servidor desde el botón de configuración en la pantalla de login).
3. Consulta [kairo-mobile/README.md](./kairo-mobile/README.md) para detalles de Widgets, Share Extension, Live Activities y Siri Shortcuts.

### 3. Credenciales demo (contraseña para todas: `kairo123`)

| Correo | Rol | Permisos principales |
| :--- | :--- | :--- |
| `admin@constructoraandes.cl` | `ADMIN` | Acceso completo (aprobaciones, proveedores, conciliación, contabilidad, Payku, equipo) |
| `gerencia@constructoraandes.cl` | `APPROVER` | Aprobación de documentos con segregación de funciones |
| `tesoreria@constructoraandes.cl` | `TREASURER` | Nóminas bancarias, conciliación dual, cobranza y exportación ERP |
| `terreno@constructoraandes.cl` | `SUBMITTER` | Rendición de boletas en terreno (también vía `/rendiciones` con RUT `18.332.510-8`) |

---

## Verificación y pruebas automatizadas

```bash
# Suite Backend / Core Web (15 tests — TypeScript / Node Test Runner)
cd kairo && pnpm test

# Suite Core iOS (19 tests — Swift 6 / Swift Testing)
cd kairo-mobile/Packages/KairoCore && swift test
```

---

## Navegación rápida

- **[`kairo/README.md`](./kairo/README.md):** arquitectura detallada del backend/web, los 9 módulos, 22 modelos Prisma, 36 endpoints REST, variables de entorno y recorrido demo de 3 minutos.
- **[`kairo-mobile/README.md`](./kairo-mobile/README.md):** arquitectura SwiftUI + `KairoCore`, extensiones nativas (Widgets, Dynamic Island, Share Extension, App Intents), deep links y pruebas Swift Testing.
