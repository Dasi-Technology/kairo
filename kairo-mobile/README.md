# Kairo Mobile (iOS / iPadOS) — Cliente Nativo en SwiftUI

> Parte del monorepo **[Kairo](../README.md)** · Se conecta al backend REST en **[`kairo/`](../kairo/README.md)**.

**Aplicación nativa para iPhone y iPad construida en Swift 6 y SwiftUI**, diseñada para llevar el control financiero de Kairo a terreno y a gerencia con integración profunda en el ecosistema Apple: **Widgets de pantalla de inicio y bloqueo, Live Activities en Dynamic Island, Share Extension para boletas/facturas, Siri & Action Button (App Intents), escáner de cámara y autenticación biométrica (Face ID / Touch ID)**.

---

## Capacidades nativas de iOS / Apple

### 1. Widgets de Home Screen y Lock Screen (`KairoWidgets`)
- **`KairoCashWidget`:** muestra la caja disponible en CLP (formato chileno con dígitos monoespaciados), alertas pendientes, tasa de conciliación automática y monto bloqueado por riesgo.
- Soporta las familias `.systemSmall`, `.systemMedium`, `.accessoryRectangular` y `.accessoryInline`.
- Respeta el **modo privacidad** (oculta montos como `••••••••` sincronizado desde la app vía `KairoSharedStore`) e incluye botón directo `kairo://rendiciones` para escanear boletas en 1 toque.

### 2. Dynamic Island y Live Activities (`CromaAuditLiveActivity`)
- Muestra en tiempo real el avance, etapa, porcentaje y resultado (nivel de riesgo y score `/100`) de las auditorías **Escudo Croma KYB** y **Malla Societaria Recursiva** tanto en la pantalla bloqueada/StandBy como en la **Dynamic Island** (vistas expandida, compacta y mínima).

### 3. Share Extension (`KairoShareExtension`)
- Permite compartir imágenes (`JPG`, `PNG`, `HEIC`) o archivos `PDF` de boletas y facturas desde **WhatsApp, Mail, Fotos o Archivos** directamente a Kairo.
- Pre-almacena el archivo en el contenedor compartido (`KairoSharedStore`) y abre la app mediante `kairo://import` para ejecutar extracción automática con **Google Gemini OCR**.

### 4. Siri, Spotlight y iPhone Action Button (`KairoAppIntents`)
Incluye 4 **App Intents** nativos registrados en `KairoAppShortcuts`:

| Atajo / Intent | Frases de Siri | Qué hace |
| :--- | :--- | :--- |
| **`RendirBoletaIntent`** | *"Rendir boleta en Kairo"*, *"Escanear boleta en Kairo"*, *"Abrir modo terreno en Kairo"* | Abre el Portal de Rendiciones (Modo Terreno) listo para cámara + Gemini OCR |
| **`VerPendientesIntent`** | *"Ver pendientes de Kairo"*, *"Cómo está mi caja en Kairo"* | Consulta `/api/inbox` (o snapshot local) y responde caja disponible, excepciones y monto bloqueado |
| **`AuditarProveedorIntent`** | *"Auditar proveedor en Kairo"*, *"Consultar Escudo Croma en Kairo"* | Valida un RUT chileno con Módulo 11 y ejecuta la auditoría KYB en Croma |
| **`EjecutarAtajoKairoIntent`** | *"Ejecutar atajo en Kairo"*, *"Correr automatización en Kairo"* | Ejecuta cualquier automatización guardada en Kairo (`KairoAutomationEntity`) con opción `dryRun` |

### 5. Cámara, Seguridad Biométrica y Visualización Nativa
- **Escáner de comprobantes (`ReceiptScannerView`):** captura y envío multipart RFC-compliant a `/api/uploads?extract=true`.
- **Face ID / Touch ID (`BiometricAuthService`):** protección biométrica opcional para revelar saldos sensibles.
- **Keychain Seguro (`KeychainSessionStore`):** almacena el token de sesión `kairo_session` bajo el servicio `cl.kairo.mobile` (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`).
- **Malla Societaria en Canvas (`CorporateGraphCanvasView`):** visualización interactiva de nodos y relaciones societarias provenientes de Croma.
- **Payku Checkout y Exportación (`SafariViewerSheet`, `WebAuthSessionService`, `FileExportService`):** apertura de flujos Payku con retorno vía deep link `kairo://payku` y exportación nativa de archivos (nóminas bancarias y asientos ERP).

### 6. Deep Links soportados (`kairo://`)
- `kairo://home` — Abre la bandeja principal de tesorería.
- `kairo://rendiciones?token=<token>` — Abre el Portal de Rendiciones (Modo Terreno) sin requerir login.
- `kairo://import` — Procesa un PDF/imagen enviado desde `KairoShareExtension`.
- `kairo://payku?payku_order=<id>` — Recibe el retorno de Payku Checkout y refresca el estado.
- `kairo://document/<id>` — Abre directamente el inspector de un documento específico.
- Apertura directa de archivos `.pdf` / `.png` / `.jpg` desde el sistema hacia el flujo OCR.

---

## Módulos de interfaz (`Kairo/Features/`)

La app cubre los mismos flujos operativos que la plataforma web, adaptados a navegación nativa iOS/iPadOS (`RootNavigationView` y contenedores adaptativos):

| Módulo | Carpeta | Funcionalidades principales |
| :--- | :--- | :--- |
| **Dashboard / Pendientes** | `Features/Dashboard` | KPIs de caja (con ocultar/mostrar biométrico), alertas críticas, Netting y aprobaciones en 1 toque |
| **Facturas y Fondos (AP)** | `Features/Payables` | Facturas de proveedores, Fondos por Rendir, vista previa y exportación de Nóminas Multi-Banco y Payku Payout |
| **Cobranza (AR)** | `Features/Receivables` | Cartera por cobrar, aging/DSO, Smart Dunning con pausa por Netting y links de pago Payku Checkout |
| **Conciliación Bancaria** | `Features/Reconciliation` | Vista de conciliación, carga de cartolas, sugerencias Gemini, cruce `1:N` y Netting |
| **Proveedores y Malla KYB** | `Features/Suppliers` | Directorio split-view, auditoría Croma con Live Activity y canvas interactivo de Malla Societaria |
| **Contabilidad y Auditoría** | `Features/Accounting` | Plan de cuentas chileno, asientos cuadrados por partida doble, exportación ERP y bitácora |
| **Automatizaciones** | `Features/Automations` | Gestión y ejecución (normal o *dry-run*) de reglas financieras |
| **Inspector de Documentos** | `Features/DocumentInspector` | Visualización de adjunto, edición de campos, alertas de políticas/factoring/duplicados y trazas |
| **Modo Terreno (`/rendiciones`)** | `Features/FieldPortal` | Portal autónomo sin login validado por RUT Módulo 11 + escáner de boletas |
| **Búsqueda Global** | `Features/Search` | Búsqueda transversal de documentos, proveedores y movimientos |
| **Configuración y Equipo** | `Features/Settings` | Políticas, cuentas bancarias, sesión WhatsApp, gestión de roles y preferencias de privacidad |
| **Autenticación y Servidor** | `Features/Auth` | Login con cuentas demo, gestión de sesión Keychain y `ServerConfigSheet` para apuntar a cualquier servidor Kairo |

---

## Arquitectura modular (`Packages/KairoCore`)

La lógica de dominio y red está encapsulada en un **Swift Package local (`KairoCore`)** en **Swift 6 strict concurrency** compartido entre la app principal, los Widgets y la Share Extension:

```text
kairo-mobile/
├── Kairo.xcodeproj                    # Proyecto Xcode (3 targets: Kairo, KairoWidgets, KairoShareExtension)
├── Kairo/
│   ├── App/                           # KairoApp, AppState (@Observable), RootNavigationView
│   ├── Core/
│   │   ├── DesignSystem/              # KairoTheme, CLPAmountText, Badges, GlassComponents, SkeletonViews
│   │   ├── Intents/                   # KairoAppIntents (4 App Intents + AppShortcutsProvider)
│   │   └── Services/                  # Biometrics, CromaLiveActivity, ReceiptScanner, FileExport, Safari/WebAuth
│   ├── Features/                      # 12 módulos MVVM (Dashboard, Payables, Receivables, Reconciliation, etc.)
│   └── Resources/                     # Assets y Info.plist
├── KairoWidgets/                      # WidgetKit (KairoCashWidget) + ActivityKit (CromaAuditLiveActivity)
├── KairoShareExtension/               # Extensión de sistema para importar PDFs e imágenes a Gemini OCR
└── Packages/KairoCore/
    ├── Package.swift                  # Swift 6.0 · Productos: KairoDomain y KairoNetworking
    ├── Sources/
    │   ├── KairoDomain/               # ChileanRut, CLPFormatter, DocumentMath, PolicyEngine,
    │   │                              # PayrollTargetResolver, UserRole, AutomationCatalog, KairoTreasurySnapshot
    │   └── KairoNetworking/           # Actor APIClient, KeychainSessionStore, MultipartFormData,
    │                                  # BackgroundJobPoller y DTOs (Auth, Document, Treasury, Intelligence)
    └── Tests/KairoCoreTests/
        ├── DomainTests.swift          # 13 tests determinísticos de dominio (Swift Testing)
        └── NetworkingTests.swift      # 6 tests de multipart, auth y decodificación de DTOs
```

### Targets de Xcode

| Target | Bundle Identifier | Propósito |
| :--- | :--- | :--- |
| **`Kairo`** | `dev.miguelhiguera.kairo` | App principal iOS / iPadOS |
| **`KairoWidgets`** | `dev.miguelhiguera.kairo.widgets` | Widgets de Home/Lock Screen y Dynamic Island Live Activities |
| **`KairoShareExtension`** | `dev.miguelhiguera.kairo.share` | Extensión para compartir boletas/facturas desde otras apps |

---

## Cómo ejecutar y conectar al backend

### Requisitos previos
- **macOS** con **Xcode** (soporte Swift 6.0 y SDK iOS configurado en `Kairo.xcodeproj`)
- El backend **[`kairo/`](../kairo/README.md)** corriendo localmente o desplegado

### 1. Iniciar el backend Kairo

```bash
cd ../kairo
pnpm install
pnpm exec prisma generate
pnpm db:push
pnpm db:seed
pnpm dev -p 3000
```

### 2. Abrir y ejecutar en Xcode

1. Abre `kairo-mobile/Kairo.xcodeproj` en Xcode.
2. Si necesitas ejecutar en un dispositivo físico, ajusta el *Development Team* en **Signing & Capabilities** para los targets `Kairo`, `KairoWidgets` y `KairoShareExtension`.
3. Selecciona el esquema **`Kairo`** y presiona `Cmd + R`.

### 3. Configurar la URL del servidor
- **En Simulador iOS:** conecta automáticamente a `http://localhost:3000` (`ServerConfiguration.defaultBaseURL`).
- **En iPhone / iPad físico:** toca el botón de configuración de servidor en la pantalla de login (`ServerConfigSheet`) e ingresa la IP local de tu Mac (ej. `http://192.168.1.50:3000`) o una URL HTTPS pública.

### 4. Credenciales demo (contraseña: `kairo123`)
- `admin@constructoraandes.cl` (`ADMIN`)
- `gerencia@constructoraandes.cl` (`APPROVER`)
- `tesoreria@constructoraandes.cl` (`TREASURER`)
- `terreno@constructoraandes.cl` (`SUBMITTER` — o Modo Terreno sin login usando el RUT `18.332.510-8`)

---

## Pruebas automatizadas (`KairoCoreTests`)

El paquete `KairoCore` incluye **19 pruebas unitarias** escritas con **Swift Testing (`@Test`)**:

```bash
cd Packages/KairoCore
swift test
```

- **`DomainTests.swift` (13 tests):** validación de RUT chileno Módulo 11 (incluyendo dígito `K` y `0`), formateo CLP y fechas `es-CL`, matemática exacta de montos e IVA en enteros, motor de políticas (`BLOCK > WARN > PASS`, límites de antigüedad, restricciones por fondo, umbral OC y notas de crédito), desvío de beneficiario por factoring, RBAC + segregación de funciones y persistencia de `KairoTreasurySnapshot` / privacidad.
- **`NetworkingTests.swift` (6 tests):** codificación RFC `multipart/form-data` para `/api/uploads`, requests autenticados de adjuntos y decodificación estricta de DTOs de autenticación, inbox, Croma, nóminas, Payku, conciliación, Smart Dunning, grafo societario, contabilidad y trazas de automatizaciones.
