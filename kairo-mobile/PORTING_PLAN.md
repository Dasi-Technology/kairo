# Kairo iOS — Native Porting Plan (`hackathon-infrafuturo-mobile`)

> **Source Web App:** `hackathon-infrafuturo` (Next.js 15 + Prisma/SQLite + Croma API + Google Gemini + Payku + WhatsApp)  
> **Target App:** `hackathon-infrafuturo-mobile` — Native **Swift / SwiftUI** iOS App  
> **Target SDK & Tooling:** **Xcode 27.2** (`Build 27B52`) · **iOS 27.2 SDK** · Deployment Target **iOS 27.1+**  
> **Design System:** **Precision Fintech (UPSIDER-inspired)** × **Apple Liquid Glass (iOS 26 / iOS 27)**  
> **Hardware First-Class Target:** Standard iPhone & **iPhone Duo** (5.4" Outer Display + 7.6" Folding Inner Display, Flat / Book / Tabletop poses & Split View)

---

## 1. Executive Vision & Core Principles

Porting **Kairo** to native iOS is not a literal shrink-wrap of a desktop web dashboard — it is a reimagining of Kairo's **AI CFO & Treasury OS** for high-velocity mobile workflows while achieving **100% feature parity** across all 10 web modules and all 38 backend API endpoints.

### Design & Engineering Pillars
1. **Phone-First Convenience, Zero ERP Friction:** Every critical action (1-tap approval, duplicate discard, camera receipt scan with Gemini OCR, Payku payment link sharing, single-thumb reconciliation matching) is reachable within 1–2 taps in the thumb zone, backed by swipe gestures, haptics, and biometric confirmation.
2. **True iPhone Duo Mastery (iOS 27.1+ Native):** Built from day one on SwiftUI size classes (`horizontalSizeClass` / `verticalSizeClass`), `ArrangementView`, `NavigationSplitView`, `TabView(.sidebarAdaptable)`, `ReservedRegion` (`.division` & `.occlusion`), and vertical bar migration — **zero** hardcoded screen sizes or `userInterfaceIdiom` checks. Kairo's dual-pane Bank Reconciliation, Supplier Croma KYB + Corporate Graph, and Document Inspector become showcase foldable workflows.
3. **Disciplined Apple Liquid Glass:** Liquid Glass elevates the **navigation, chrome, and floating action layers** (`TabView`, toolbars, floating batch bars, reconciliation `$0` diff HUD, balance hero controls, morphing sheets), while **financial content** (CLP tabular figures, ledger lines, legal evidence, forms) stays crisp, legible, and WCAG AA-compliant — directly fixing every accessibility and contrast finding documented in `hackathon-infrafuturo/docs/ui-audit.md`.
4. **Deterministic Financial Accuracy on Device & Server:** Zero floating-point math and zero LLM arithmetic. Chilean RUT Módulo 11 validation, integer CLP formatting, 19% IVA reconciliation, Ley 19.983 factoring redirection, and the 7-rule expense policy engine are ported cleanly to pure Swift for instant offline/live validation while the Kairo backend remains the authoritative ledger.
5. **Native iOS Superpowers:** VisionKit receipt scanning (`HEIC` supported natively by `/api/uploads?extract=true`), Face ID / Touch ID step-up auth for Payku payouts and balance reveal, native `ShareLink` for bank payrolls & ERP CSVs, `fileImporter` for `.csv`/`.xlsx` bank statements, `QuickLook` for invoice/CMF PDFs, `AppIntents` for Kairo Automations, and Live Activities for async Croma audits.

---

## 2. Target Environment & Architecture Overview

### 2.1 SDK, Language & Frameworks
| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Toolchain** | Xcode 27.2 / iOS 27.2 SDK (min iOS 27.1) | Required for full edge-to-edge iPhone Duo rendering (no letterboxing), `ArrangementView`, `ReservedRegion`, `onHingeChange`, vertical toolbars/tab bars, and full Liquid Glass APIs. |
| **UI & State** | Swift 6.2 (strict concurrency), SwiftUI, `@Observable` | Declarative adaptive layouts with scene-scoped state preservation across live fold/unfold transitions. |
| **Local Cache & Offline** | SwiftData + Keychain Services | Offline read cache for Dashboard/Invoices/Suppliers, offline receipt draft queue for field workers (`#ObraNorte`), secure Keychain token storage. |
| **Networking** | `URLSession` (`actor APIClient`) + `async/await` | Zero third-party networking dependencies; clean multipart uploads, binary CSV/TXT/PDF downloads, cancellation via Swift `Task` (replacing `AbortController`). |
| **Camera & Files** | VisionKit (`VNDocumentCameraViewController`), `PhotosUI`, `UniformTypeIdentifiers` (`fileImporter`), `QuickLook`, `PDFKit` | Instant receipt scanning with perspective correction, `.csv`/`.xlsx` statement import from Files/iCloud, in-app PDF/image inspection. |
| **Data Visualization** | Swift Charts + SwiftUI `Canvas` | Native AR Aging bars, reconciliation completion rings, and interactive pan/zoom **Malla Societaria** (Corporate Graph). |
| **Security & System** | `LocalAuthentication` (Face ID/Touch ID), `AuthenticationServices` (`ASWebAuthenticationSession`), `SafariServices`, `AppIntents`, `WidgetKit`, `ActivityKit` | Biometric confirmation for disbursements, seamless Payku Checkout return sync, Siri/Shortcuts bridge, and Live Activities for async Croma jobs. |

### 2.2 High-Level System Architecture

```mermaid
flowchart TB
    subgraph iOS["Kairo Native iOS App (Swift 6 / SwiftUI · iOS 27.1+)"]
        UI["Adaptive Liquid Glass UI<br/>TabView(.sidebarAdaptable) · ArrangementView · GlassEffectContainer"]
        Router["Scene-Scoped AppRouter & DeepLinkHandler<br/>(Survives Fold/Unfold & Multi-Window)"]
        Domain["Pure Swift Deterministic Core<br/>RUT Mod-11 · Integer CLP · 19% IVA · 7 Policy Rules · Ley 19.983"]
        Cache["SwiftData Offline Cache & Draft Queue"]
        Net["actor APIClient + Keychain AuthStore"]
        Native["Native Capabilities<br/>VisionKit Scanner · QuickLook · fileImporter · ShareLink · Face ID · AppIntents"]
    end

    subgraph Backend["Existing Kairo Backend (hackathon-infrafuturo · Next.js 15)"]
        API["38 REST API Routes (/api/*)<br/>Auth (Cookie + Bearer) · RBAC · Segregation of Duties"]
        Engines["Server Engines<br/>4-Level Reconciliation · Multi-Bank CSV/XLSX · Payroll · Accounting ERP"]
        Jobs["BackgroundJob Queue<br/>CROMA_AUDIT · CROMA_GRAPH"]
        DB[("Prisma ORM + SQLite / Postgres")]
    end

    subgraph External["External Services (Server-Orchestrated)"]
        GEM["Google Gemini (OCR, Assist, CSV AI)"]
        CRO["Croma API (SII, CMF, PJUD, TTA, Malla)"]
        PKU["Payku (Checkout, Wallet, Payouts)"]
        WA["WhatsApp Worker (QR & Capture Bridge)"]
    end

    UI --> Router
    UI --> Domain
    UI --> Native
    Router --> Net
    Net <--> Cache
    Net <-->|HTTPS JSON / Multipart / Binary| API
    API --> Engines
    API --> Jobs
    API --> DB
    Engines --> GEM
    Jobs --> CRO
    API --> PKU
    API --> WA
```

### 2.3 Modular Repository Structure (`hackathon-infrafuturo-mobile`)

```text
hackathon-infrafuturo-mobile/
├── PORTING_PLAN.md
├── Kairo.xcodeproj                    # Xcode 27.2 project (iOS 27.1+ deployment target)
├── Kairo/
│   ├── App/
│   │   ├── KairoApp.swift             # WindowGroup, SwiftData container, scene lifecycle
│   │   ├── AppState.swift             # @Observable session, org, RBAC permissions, alerts, toast queue
│   │   ├── RootNavigationView.swift   # Auth gate + TabView(.sidebarAdaptable) + DeepLink routing
│   │   └── DeepLinkHandler.swift      # kairo://payku/return, kairo://rendiciones?token=..., Universal Links
│   ├── Core/
│   │   ├── DesignSystem/
│   │   │   ├── KairoTheme.swift       # Light/Dark semantic tokens, Kairo Cobalt #2656D9, status colors
│   │   │   ├── KairoBrandMark.swift   # Exact 3-polygon SwiftUI Shape matching web .brand-mark
│   │   │   ├── GlassComponents.swift  # GlassFloatingActionBar, GlassDiffHUD, GlassMetricPill
│   │   │   ├── AdaptiveContainers.swift # DuoSafeArrangement, ReservedRegionReader, ViewThatFits helpers
│   │   │   ├── Badges.swift           # StatusBadge, RiskBadge, RolePill (WCAG AA compliant)
│   │   │   ├── CLPAmountText.swift    # Tabular-nums CLP text + Blur/Dot Privacy Mask
│   │   │   └── SkeletonViews.swift    # .redacted(reason: .placeholder) loaders & ContentUnavailableView
│   │   ├── Domain/
│   │   │   ├── ChileanRut.swift       # cleanRut, formatRut, validateRutMod11 (exact port)
│   │   │   ├── CLPFormatter.swift     # es-CL integer currency & Chilean date formatting
│   │   │   ├── DocumentMath.swift     # validateDocumentMath, 19% IVA auto-split
│   │   │   ├── PolicyEngine.swift     # All 7 Strategy rules (BLOCK > WARN > PASS)
│   │   │   ├── PayrollTargetResolver.swift # Ley 19.983 factoring beneficiary resolution
│   │   │   └── AutomationCatalog.swift # Trigger/Condition/Action catalogs & Spanish copy
│   │   ├── Networking/
│   │   │   ├── APIClient.swift        # actor: JSON, Multipart, Binary download, auto-auth injection
│   │   │   ├── AuthSessionStore.swift # Keychain token + Cookie fallback + Server URL config
│   │   │   ├── DTOs/                  # Codable structs mirroring all 38 API contracts
│   │   │   └── BackgroundJobPoller.swift # Async polling for CROMA_AUDIT / CROMA_GRAPH / WhatsApp QR
│   │   ├── Persistence/
│   │   │   ├── CachedModels.swift     # SwiftData cache for offline view & draft receipts
│   │   │   └── DraftSyncManager.swift # Resumes queued field receipts when back online
│   │   └── Services/
│   │       ├── BiometricAuthService.swift # Face ID / Touch ID helper
│   │       ├── ReceiptScannerService.swift # VisionKit VNDocumentCameraViewController wrapper
│   │       └── FileExportService.swift    # Temp file manager for ShareLink / QuickLook
│   ├── Features/
│   │   ├── Auth/                      # LoginView, RegisterCompanyView, DemoRolePicker, ServerConfigSheet
│   │   ├── Dashboard/                 # BalanceHeroCard (cordillera + onHingeChange), KPIGrid, AttentionInbox, ActivitySheet, MovementsSheet
│   │   ├── DocumentInspector/         # Unified DocumentDetailView (Inspector pane on Duo / Sheet on Phone)
│   │   ├── Payables/                  # PayablesHubView (AP, Funds, WhatsApp), NewInvoiceSheet, CompleteCaptureView, PayrollExportSheet, PaykuPayoutSheet, NewFundSheet
│   │   ├── Reconciliation/            # ReconciliationSplitView (ArrangementView), BankTxList, MatchWorkbench, StatementImportSheet, RulesManagerSheet, NettingSheet, ClosePeriodSheet, BatchSuggestionsSheet
│   │   ├── Receivables/               # ReceivablesView, AgingChartCard, SmartDunningCard, PaykuCheckoutSheet, PromiseSheet, RegisterPaymentSheet, NewArInvoiceSheet
│   │   ├── Suppliers/                 # SuppliersSplitView, SupplierDirectory, CromaReportView, CorporateGraphCanvas (Malla Societaria), BankAccountForm
│   │   ├── Accounting/                # AccountingHubView (Entries, Chart of Accounts, Cost Centers, Audit Log) + ERP ShareLink Export
│   │   ├── Automations/               # AutomationsHubView (My Shortcuts, Gallery, History) + ShortcutFlowEditor (ArrangementView) + StepTraceTray
│   │   ├── FieldPortal/               # FieldPortalView (PIN / Signed Link / Session), FastReceiptCaptureView
│   │   ├── Search/                    # GlobalSearchView (Tab role: .search — Docs, RUTs, Suppliers, Bank Txs)
│   │   └── Settings/                  # SettingsView (Company & Policies, Quick Automations, WhatsApp QR Linker, Team RBAC)
│   ├── Resources/
│   │   ├── Assets.xcassets            # AppIcon (Liquid Glass layered icon), cordillera.webp, semantic colors
│   │   ├── Fonts/Geist.woff2 (or .ttf/.otf converted for CoreText)
│   │   └── Info.plist                 # Camera, Photo Library, Face ID, URL Schemes, Local Networking ATS
├── KairoTests/                        # Swift Testing unit tests (RUT Mod-11, PolicyEngine, Math, DTOs)
├── KairoUITests/                      # Multi-pose iPhone Duo + Compact iPhone UI tests
└── Extensions/                        # Phase 5 optional targets
    ├── KairoWidgets/                  # Caja Disponible Widget + Croma Audit Live Activity
    ├── KairoShareExtension/           # Share receipt PDF/image from WhatsApp/Mail straight to Kairo
    ├── KairoAppIntents/               # Siri / Apple Shortcuts bridge for Kairo Automations & Rendir Boleta
    └── KairoAppClip/                  # Instant passwordless /rendiciones?token=... QR/NFC experience
```

---

## 3. Full iPhone Duo Support Blueprint (Latest Apple iOS 27.1+ Docs)

Following Apple's official **"Preparing your app for iPhone Duo"** and **"Designing for iPhone Duo"** guidelines for the **iOS 27.1 / 27.2 SDK**, Kairo treats the iPhone Duo's dual-display hardware as a fluid, size-class-driven continuum rather than fixed device templates.

### 3.1 Hardware & Size Class Matrix

| iPhone Duo State / Pose | Physical / Point Size | `horizontalSizeClass` | `verticalSizeClass` | System Chrome Behavior (iOS 27.1+) | Kairo Layout Strategy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Outer Display (Portrait)** | 5.4" · `466 × 678 pt` (@3x) | `.compact` | `.regular` | Toolbars & tab bar dynamically migrate to a **shared vertical column** along the status/camera edge when space requires. | Single-column thumb-first phone UI. 4 primary tabs + separated Liquid Glass Search orb; swipe actions; sheets for inspectors. |
| **Outer Display (Landscape)** | 5.4" landscape | `.compact` | `.compact` | Shared vertical bar on side edge preserves vertical reading space. | Compact horizontal KPI strips (`ViewThatFits`), condensed headers, full vertical scroll space for lists. |
| **Inner Display (Flat Portrait)** | 7.6" · `669 × 951 pt` | `.regular` | `.regular` | Standard horizontal top/bottom bars + collapsible Liquid Glass Sidebar (`TabView(.sidebarAdaptable)`). | Full tablet-class multi-pane layout: Sidebar + `ArrangementView(.split)` / `NavigationSplitView` side-by-side workbenches. |
| **Inner Display (Flat Landscape)** | 7.6" · `951 × 669 pt` | `.regular` | `.regular` | Toolbars/controls may shift to shared vertical edge strip to maximize vertical height. | Wide dual-pane workbenches (`60/40` or `50/50` split); full Reconciliation Dual View & Corporate Graph canvas. |
| **Partially Folded — Book Posture** | Inner display angled (~90°–150°) | `.regular` | `.regular` | Active `.division` `ReservedRegion` spans center hinge vertically. | `ArrangementView(.split)` automatically places **Primary** on the left screen half and **Secondary** on the right — zero content crosses the crease. |
| **Partially Folded — Tabletop Posture** | Inner display horizontal hinge (~90°–135°) | `.regular` | `.regular` | Active `.division` `ReservedRegion` spans center hinge horizontally. | Top half shows summary/preview (Balance Hero, Receipt Image, Bank Statement Cuadratura); bottom half shows interactive forms, matching checklist, or keypad. |
| **Inner Display — Split View / Multitasking** | Variable width | `.compact` (narrow) / `.regular` (wide) | `.regular` | Adapts dynamically to scene bounds. | Identical behavior to Compact Phone when narrow (e.g., Kairo alongside Safari/Mail/Excel/WhatsApp!). |

### 3.2 Mandatory iPhone Duo Engineering Rules

1. **Zero Device-Idiom or `UIScreen.main` Assumptions:**
   - **Never** check `UIDevice.current.userInterfaceIdiom == .phone`, `UIScreen.main.bounds`, or `UIDevice.current.orientation` to choose layouts. On iPhone Duo, `userInterfaceIdiom` remains `.phone` even when unfolded into `Regular × Regular`.
   - Use `@Environment(\.horizontalSizeClass)`, `@Environment(\.verticalSizeClass)`, `containerRelativeFrame(_:alignment:)`, `ViewThatFits`, `NavigationSplitView`, and `ArrangementView` exclusively.
2. **Eliminate the Double-Inset Trap (Asymmetric Safe Areas):**
   - Outer and inner poses produce asymmetric safe area insets (camera cluster / vertical bar edge vs opposite edge).
   - **Never** write `width - safeAreaInsets.leading * 2`. Always consume `leading` and `trailing` independently or rely on SwiftUI automatic safe-area insets and `containerRelativeFrame`.
3. **Vertical Bar Migration & `.axisBehavior(_:)`:**
   - Every `Tab` and `ToolbarItem` **must** provide both a title and an SF Symbol (`Label("Nómina", systemImage: "arrow.down.doc")`) — never text-only toolbar buttons, which cannot migrate into the narrow vertical strip.
   - Use `.axisBehavior(.verticalPreferred)` on key icon/menu toolbar items (Filter, Bank/Period Picker, AI Assist, New Invoice, Sync Payku).
   - Use `.axisBehavior(.horizontalOnly)` only on wide inline status chips that must not compress into a vertical strip.
   - Use `.toolbarVerticalCompressionBehavior(.automatic)` on root `TabView` so secondary toolbar actions cleanly collapse into an overflow menu before crowding tabs.
   - Reserve `.toolbarVerticalBehavior(.disabled)` **only** for the full-bleed VisionKit receipt camera overlay.
4. **Reserved Regions (`.division` & `.occlusion`):**
   - Query `GeometryProxy.reservedRegions(kind: .division)` in custom canvases (the **Malla Societaria** Corporate Graph, Receipt Image Viewer, and custom KPI grids) so nodes, buttons, and CLP numbers are never bisected by the fold line.
   - Pass `.includeInactive` where stable grid column alignment should avoid jittering while folding/unfolding.
   - Respect `GeometryProxy.reservedRegions(kind: .occlusion)` for camera cutouts on full-bleed heroes (`cordillera.webp`).
5. **Correct Use of `onHingeChange(_:)`:**
   - Per Apple's documentation, `onHingeChange` is strictly for **continuous animations, motion effects, and physical interaction** — **never** to compute structural layout frames or breakpoints.
   - In Kairo, use `.onHingeChange` (gated by `!accessibilityReduceMotion`) for:
     - Subtle depth/parallax camera shift on the `cordillera.webp` Andean mountain hero as the user opens the Duo from closed → 180°.
     - Subtle specular glass sheen angle response on the Balance Card's Liquid Glass controls.
6. **Scene-Scoped State Continuity Across Live Fold/Unfold:**
   - Keep all active form drafts (`NewInvoiceDraft`, `FieldReceiptDraft`, `ReconciliationSelection`, `EditingShortcut`) inside scene-scoped `@Observable` view models owned above the layout-switching containers so folding mid-edit preserves 100% of user input, selections, and scroll position.
7. **Keep `NavigationStack` Outside `ArrangementView`:**
   - Following Apple's `ArrangementView` contract, wrap `ArrangementView` inside `NavigationStack` (never nest competing `NavigationStack`s inside primary/secondary closures).

### 3.3 Five Flagship `ArrangementView` Workspaces in Kairo

| Screen | Primary View (Left / Top) | Secondary View (Right / Bottom) | Style & Modifiers | Outer Display (Compact) Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **1. Conciliación Bancaria** | `BankTransactionListView` (search, filters, N:1 multi-select, AI suggestion pills) | `ReconciliationMatchWorkbench` (Docs 1:N / Direct Expense / Direct Income / Self-Transfer + Gemini AI + `$0` diff HUD) | `.arrangementViewStyle(.split)` · `.splitArrangementLayoutRatio(0.50)` | Tapping a bank transaction pushes/presents the Match Workbench as a dedicated sheet with a floating Glass bank-amount header. |
| **2. Proveedores (Croma KYB)** | `SupplierDirectoryList` (RUT search, Risk & Sin Cuenta filter chips) | `SupplierDetailView` (0–100 Croma Score, SII, CMF PDFs, PJUD, Bank Form, Interactive Malla Societaria) | `NavigationSplitView` + `ArrangementView(.split)` when Corporate Graph is expanded | Standard push navigation (`List → SupplierDetailView`), with full-screen modal sheet for Malla Societaria zoom/pan. |
| **3. Panel de Pendientes (`Inicio`)** | Balance Hero (`cordillera.webp`) + KPI Grid + Bandeja de Atención | Live **Document Inspector** (when a pending doc is selected) or **Actividad Reciente** timeline | `.arrangementViewStyle(.split)` · `.splitArrangementLayoutRatio(0.42)` | Stacked vertical scroll; tapping a pending item opens zoom-morphed Liquid Glass `DocumentDetailSheet`. |
| **4. Completar Captura WhatsApp / Recibo** | Zoomable Receipt Photo / PDF Preview (`QuickLook` / pinch-zoom) | Editable Fields Form (RUT Mod-11, Folio, Neto/IVA/Total, Category, Policy alerts) | `.arrangementViewStyle(.split)` · `.splitArrangementLayoutRatio(0.50)` | Collapsible sticky receipt thumbnail header above the form (tap to zoom full-screen). |
| **5. Editor de Automatizaciones** | Visual Flow Canvas (`Cuando → Si → Entonces` blocks) | Block Library (`Disparadores / Filtros / Acciones`) or Live `StepTraceTray` dry-run inspector | `.arrangementViewStyle(.split)` · `.splitArrangementLayoutRatio(0.38)` · `.overlayArrangementEdge(.trailing)` | Flow canvas full-width; `+ Agregar bloque` and `Probar (Dry Run)` open partial-height Liquid Glass sheets. |

### 3.4 SwiftUI Blueprint: iPhone Duo Dual-Pane Reconciliation (`ArrangementView`)

```swift
import SwiftUI

struct ReconciliationWorkspaceView: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Bindable var viewModel: ReconciliationViewModel
    @Namespace private var glassNamespace

    var body: some View {
        NavigationStack {
            Group {
                if horizontalSizeClass == .regular {
                    // iPhone Duo Inner Display (Flat, Book, Tabletop) — Split around .division hinge
                    ArrangementView {
                        BankTransactionsPane(viewModel: viewModel)
                    } secondary: {
                        ReconciliationWorkbenchPane(viewModel: viewModel)
                            .splitArrangementLayoutRatio(0.50)
                            .overlayArrangementEdge(.trailing)
                    }
                    .arrangementViewStyle(.split)
                } else {
                    // iPhone Duo Outer Display & Standard iPhone — Single-column thumb flow
                    BankTransactionsPane(viewModel: viewModel)
                        .sheet(isPresented: $viewModel.isWorkbenchPresented) {
                            ReconciliationWorkbenchPane(viewModel: viewModel)
                                .presentationDetents([.large])
                        }
                }
            }
            .navigationTitle("Conciliación")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        viewModel.isImportSheetPresented = true
                    } label: {
                        Label("Subir cartola", systemImage: "arrow.up.doc")
                    }
                }
                .axisBehavior(.verticalPreferred)

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await viewModel.runAutoReconcile() }
                    } label: {
                        Label("Conciliar", systemImage: "play.fill")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(Color.kairoCobalt)
                }
                .axisBehavior(.verticalPreferred)

                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Revisar sugerencias (\(viewModel.proposals.count))", systemImage: "sparkles") {
                            viewModel.isBatchSuggestionsPresented = true
                        }
                        Button("Reglas recordadas (\(viewModel.memoryRules.count))", systemImage: "brain") {
                            viewModel.isRulesSheetPresented = true
                        }
                        Button("Exportar reporte CSV", systemImage: "square.and.arrow.up") {
                            viewModel.exportReport()
                        }
                        Button(viewModel.isPeriodClosed ? "Reabrir período" : "Cerrar período",
                               systemImage: viewModel.isPeriodClosed ? "lock.open" : "lock") {
                            viewModel.isClosePeriodPresented = true
                        }
                    } label: {
                        Label("Más opciones", systemImage: "ellipsis.circle")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }
}
```

---

## 4. Apple Liquid Glass Design System & Visual Translation

Kairo's web aesthetic (*Precision Fintech*: crisp `#F8F9FB` canvas, `#FFFFFF` cards, Charcoal `#1A1B20`, single Cobalt accent `#2656D9`, semantic Emerald `#217654`, Amber `#AA6923`, Crimson `#A44130`, `tabular-nums`, and `cordillera.webp` photography) translates naturally into **Apple Liquid Glass** when strict layering discipline is enforced.

### 4.1 Liquid Glass Layering Contract (Apple HIG Compliant)
| Layer | Surface Treatment | Kairo Components |
| :--- | :--- | :--- |
| **Layer 0 — Canvas & Content (Solid, Crisp)** | `Color(.systemGroupedBackground)` / `Color(.secondarySystemGroupedBackground)` (adaptive Light & Dark Mode). **Never apply `.glassEffect()` to dense financial text rows or stack glass on glass.** | Invoice lists, Bank transaction rows, Accounting journal tables, Croma legal citations, Forms, Audit Log. |
| **Layer 1 — Media Extension** | `.backgroundExtensionEffect()` on `cordillera.webp` | Dashboard Balance Hero & Login Hero — artwork extends seamlessly behind floating Liquid Glass navigation bars and sidebars. |
| **Layer 2 — Navigation & System Chrome (System Glass)** | Native iOS 27 Liquid Glass via `TabView(.sidebarAdaptable)`, `.tabBarMinimizeBehavior(.onScrollDown)`, `.scrollEdgeEffectStyle(.soft, for: .all)`, `ToolbarSpacer`, and un-overridden partial-height `.sheet`s. | Floating bottom/vertical Tab Bar, separated Search Orb (`Tab(role: .search)`), collapsible Duo Sidebar, Navigation Toolbars, Inspector Sheets. |
| **Layer 3 — Floating Controls & Morphing HUDs (Custom Glass)** | `GlassEffectContainer`, `.glassEffect(.regular / .clear, in:)`, `.glassEffectID(_:in:)`, `.glassEffectUnion(id:namespace:)`, `.buttonStyle(.glass)` / `.glassProminent`. | Bulk AP Selection Bar, Reconciliation Live `$0` Diff Pill, Balance Card Privacy Eye & Movements Pill, Quick Scan FAB, Sticky Document Approval Footer. |

### 4.2 Signature Liquid Glass Moments in Kairo
1. **Balance Hero Card (`cordillera.webp` + `.backgroundExtensionEffect()` + `.glassEffect(.clear)`):**
   - Full-bleed Andean cordillera photo extending under the top navigation bar via `.backgroundExtensionEffect()`.
   - Floating `.glassEffect(.clear.interactive(), in: .capsule)` pills for the **Privacy Eye Toggle** (reveals/hides CLP balance with Face ID option and smooth spring blur transition matching web's GSAP dot-dissolve) and **`Ver movimientos ↗`**.
   - Subtle parallax angle response driven by `.onHingeChange` when unfolding iPhone Duo.
2. **Morphing Floating Batch Action Bar (`Facturas AP`):**
   - Wrapped in `GlassEffectContainer` with shared `@Namespace`.
   - Selecting invoices morphs a compact `N seleccionadas · $Total` glass capsule into an expanded unified bar with `Pagar Payku` (`.tint(.kairoCobalt)`), `Nómina` (`.glass`), `Aprobar` (`.tint(.kairoEmerald)`), and clear button.
3. **Reconciliation Live `$0` Diff Pill (`Conciliación`):**
   - Floating at the bottom of the Match Workbench inside `GlassEffectContainer`.
   - Dynamically morphs tint & icon: neutral glass when empty → amber glass (`Diferencia -$15.000 · Agregar ajuste`) → vibrant emerald interactive glass (`Cuadrado $0 ✓ · Confirmar cruce`) with `.sensoryFeedback(.success, trigger: isBalanced)`.
4. **Zoom-Morphed Document Inspector & Creation Sheets:**
   - Inbox rows and the `+ Ingresar factura` glass button declare `.matchedTransitionSource(id:in:)`; destination sheets apply `.navigationTransition(.zoom(sourceID:in:))` without custom `.presentationBackground()` so Liquid Glass sheet geometry renders natively.

### 4.3 SwiftUI Blueprint: Morphing Floating Batch Bar (`GlassEffectContainer`)

```swift
struct PayablesBatchGlassBar: View {
    let selectedCount: Int
    let selectedTotalClp: Int
    let canPay: Bool
    let canApprove: Bool
    let onPayku: () -> Void
    let onPayroll: () -> Void
    let onBatchApprove: () -> Void
    let onClear: () -> Void

    @Namespace private var batchGlass

    var body: some View {
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(selectedCount) seleccionadas")
                        .font(.caption.weight(.semibold))
                    CLPAmountText(amount: selectedTotalClp)
                        .font(.subheadline.weight(.bold))
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .glassEffect(.regular, in: .capsule)
                .glassEffectID("batch-summary", in: batchGlass)

                if canPay {
                    Button(action: onPayku) {
                        Label("Payku", systemImage: "paperplane.fill")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(Color.kairoCobalt)
                    .glassEffectID("batch-payku", in: batchGlass)

                    Button(action: onPayroll) {
                        Label("Nómina", systemImage: "arrow.down.doc")
                    }
                    .buttonStyle(.glass)
                    .glassEffectID("batch-payroll", in: batchGlass)
                }

                if canApprove {
                    Button(action: onBatchApprove) {
                        Label("Aprobar", systemImage: "checkmark.circle.fill")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(Color.kairoEmerald)
                    .glassEffectID("batch-approve", in: batchGlass)
                }

                Button(action: onClear) {
                    Image(systemName: "xmark")
                }
                .buttonStyle(.glass)
                .accessibilityLabel("Limpiar selección")
                .glassEffectID("batch-clear", in: batchGlass)
            }
            .padding(.horizontal)
        }
        .animation(.spring(duration: 0.32, bounce: 0.18), value: selectedCount)
    }
}
```

### 4.4 Resolving All Web UX/UI Audit Findings (`docs/ui-audit.md`) Natively
- **Contrast & Typography:** Replace all 10–11px web micro-text and low-contrast `slate-400` labels with Dynamic Type semantic styles (`.footnote` / `.caption` minimum, scaling up to AX5) and WCAG AA semantic colors (`.primary`, `.secondary`).
- **Accessibility:** Native VoiceOver traits, `accessibilityLabel`/`Hint` on every icon-only button, `AccessibilityNotification.Announcement` for toasts/OCR status/errors, full `@Environment(\.accessibilityReduceMotion)` & `accessibilityReduceTransparency` compliance, and ≥44×44pt hit targets everywhere.
- **Loading & Empty States:** Universal `.redacted(reason: .placeholder)` skeleton states across *all* screens (not just Dashboard) and actionable `ContentUnavailableView` empty states.
- **CTA Clarity:** Single primary action per navigation bar; Payku instant disbursement vs Multi-Bank CSV payroll clearly differentiated with subtitles (`Dispersión inmediata desde Wallet` vs `Archivo CSV/TXT para banco`).

---

## 5. Phone-First Information Architecture & Feature Parity Matrix

### 5.1 Adaptive Navigation (`TabView` with `.tabViewStyle(.sidebarAdaptable)`)

To eliminate the 8-link sidebar overload on a 5.4"–6.9" phone while preserving 1-tap desktop speed on the unfolded 7.6" iPhone Duo:

- **Compact Width (Standard iPhone & iPhone Duo Outer Display):**
  1. **Inicio** (`tray.full.fill`, badge = pending exceptions count) — Dashboard, Balance Hero, KPIs, Netting, Bandeja de Atención, Historial.
  2. **Pagos** (`doc.text.fill`) — Facturas AP, Fondos por Rendir, Capturas WhatsApp, Payku Payouts, Nómina Multi-Banco.
  3. **Conciliar** (`arrow.left.arrow.right.square.fill`) — Conciliación Bancaria, Cartola CSV/XLSX, Gemini IA, Reglas, Cruce de Saldos.
  4. **Gestión** (`square.grid.2x2.fill`) — Clean Inset-Grouped Hub with live status badges for **Cobranzas (AR)**, **Proveedores (Croma)**, **Contabilidad & ERP**, **Automatizaciones**, **Portal Rendiciones**, and **Configuración & Equipo**. *(Supports `.tabViewCustomization` so users can pin Cobranzas or Proveedores directly to the bottom bar!)*
  5. **Buscar** (`Tab(role: .search)`) — Native separated Liquid Glass Search orb searching across all Documents (folio, RUT, supplier, category), Suppliers, and Bank Transactions (replaces web `⌘K`).
- **Regular Width (iPhone Duo Unfolded Inner Display):**
  - `.tabViewStyle(.sidebarAdaptable)` automatically expands `TabSection` groups into the full collapsible Liquid Glass Sidebar:
    - *Espacio de trabajo:* Inicio · Facturas y Gastos · Cobranzas (AR) · Conciliación
    - *Gestión:* Proveedores · Contabilidad · Automatizaciones · Configuración
    - *Acceso rápido:* Portal Rendiciones (`Modo Terreno`)
- **RBAC Role Adaptation (Exact Match to `src/lib/auth.ts`):**
  - `SUBMITTER` (*Terreno*): Only sees **Inicio** (read-only cash/alerts), **Rendir Boleta** (primary tab!), and **Facturas / Fondos** (without fund PIN/portal secrets or Payku/Payroll buttons).
  - `APPROVER` (*Gerencia*): Full approval controls, Receivables, Suppliers, Period Closing; hides Payroll export, Reconciliation matching actions, Accounting write actions, and Admin Settings write controls.
  - `TREASURER` (*Tesorería*): Full Reconciliation, Payroll, Payku Payouts, Accounting, Receivables, Suppliers; hides Approve/Reject buttons (segregation of duties) and Admin Team/Settings edits.
  - `ADMIN`: Full access across all modules including Team RBAC & Company Settings.

### 5.2 Complete 10-Module Feature Parity & Mobile Convenience Plan

#### Module 1: Auth, Multi-Org & Onboarding (`/login`)
- **Features Ported:** Email/password login (`POST /api/auth/login`), Create New Company (`POST /api/auth/register` with live RUT Mod-11 validation & auto-seeded 16 Chilean accounts + 2 cost centers), 4 Demo Role Quick-Fill cards (`Admin`, `Gerencia`, `Tesorería`, `Terreno`), direct jump to **Modo Terreno / Portal Rendiciones** without login, and Company/Profile switcher sheets + Logout (`POST /api/auth/logout`).
- **Mobile Enhancements:**
  - Keychain session persistence + optional **Face ID / Touch ID** app lock.
  - Server endpoint configurator (in a discreet gear sheet on Login) for toggling between local Mac hackathon server (`http://<LAN-IP>:3000`) and production HTTPS URL.
  - Hero banner uses `cordillera.webp` + `.backgroundExtensionEffect()`.

#### Module 2: Panel de Tesorería / Pendientes (`/`)
- **Features Ported:**
  - **Balance Hero Card:** `Caja disponible` in tabular CLP, privacy eye toggle persisted in `UserDefaults` (`kairo.importe-oculto`), `Cuenta Corriente · En vivo`, and `Ver movimientos` sheet (`recentTransactions`).
  - **3 Interactive KPI Cards:** `Cuentas por pagar` (approved total + open count → jumps to Pagos), `Conciliación bancaria` (% progress ring + matched/total → jumps to Conciliar), `Bloqueado por riesgo` (blocked total + netting savings or alert count → opens first blocked doc).
  - **Proactive Banners:** Netting / Cruce de saldos savings banner (`Cruzar saldos →`) and Incomplete WhatsApp captures banner (`Completar →`).
  - **Bandeja de Atención (`AttentionPanel`):** Segmented filter (`Todas | Bloqueos | Por revisar`), sorted with blocks first, quick 1-tap `Aprobar` (guarded by role, factoring, duplicate, OC threshold, and Croma `HIGH` risk) and `Descartar` (for duplicates).
  - **Actividad Reciente & Full Historial Sheet:** Agent traces (`AUDITOR`, `REVIEWER`, `ADMINISTRATOR`) tapping directly into the associated document.
- **Mobile & Duo Enhancements:**
  - Pull-to-refresh (`refreshable`), swipe-right to Approve / swipe-left to Discard Duplicate with haptic feedback.
  - On **iPhone Duo Unfolded**, `ArrangementView` shows Bandeja de Atención on the left and the selected Document Inspector (or Activity timeline) live on the right!

#### Module 3: Unified Document Inspector (`DocumentDetailDrawer`)
- **Features Ported:**
  - Previous/Next document stepping (`positionLabel`), header summary banner (`docType #folio`, dates, live CLP total, `RiskBadge`, `StatusBadge`).
  - Critical danger callouts: **Factoring Ley 19.983** redirection box (Cesionario name, RUT Mod-11, Bank, Account + `Redirigir pago y aprobar` or `No está cedida`) and **Duplicate comparison card** (`EXACT_IMAGE`, `EXACT_DATA`, `PARTIAL` showing side-by-side comparison with existing doc).
  - **Three-Way Matching OC Box:** Shown automatically when `direction == AP && totalAmount >= ocThresholdClp` with inline OC input + `Validar OC y Aprobar`.
  - **Comprobante Adjunto:** Inline preview of image or PDF (`/api/files/...` or `/uploads/...`) with full-screen `QuickLook` zoom & share.
  - **Editable Financial Form:** Folio, Issue Date, Category, OC, **Neto / IVA / Total CLP** (live integer 19% auto-calculation matching web's `Math.round(tot / 1.19)`), Factoring toggle, Notes.
  - **Supplier Destination Card:** Bank details + deep link to **Ver ficha Croma**.
  - **Tab 2 — Cómo se revisó:** Full `AgentTrace` audit trail (`PASS`/`WARN`/`BLOCK`/`LEARNED`) in plain Spanish.
  - **Sticky Glass Footer:** `Guardar`, `Rechazar`, `Bloquear`, and `Aprobar pago / rendición` (respecting RBAC & Segregation of Duties).
- **Mobile & Duo Enhancements:**
  - On Phone: Zoom-morphed sheet with compact segmented `Detalle | Revisiones` picker and sticky Liquid Glass footer.
  - On **iPhone Duo Unfolded**: Renders as a side-by-side `ArrangementView` inspector — or splits Receipt Preview (left) vs Editable Fields (right) across the fold!

#### Module 4: Facturas y Gastos (`/payables`)
- **Features Ported:**
  - **Payku Wallet Bar:** Live balance (`GET /api/payku/wallet`), `SANDBOX CLP` badge, and `Verificar estado Payku` (`POST /api/payku/sync`).
  - **3 Sub-Views (Liquid Glass segmented control):**
    1. **Facturas Proveedores (`AP`):** Search + status filter menu (`Todos`, `Aprobadas`, `En nómina`, `Por revisar`, `Bloqueadas`, `Pagadas`, `Pendientes`, `Rechazadas`), multi-select mode (`EditButton` / checkbox circles), Factoring & Duplicate micro-tags, floating **Glass Batch Bar** (`Pagar con Payku`, `Exportar Nómina`, `Aprobar lote`).
    2. **Fondos por Rendir (`FUNDS`):** Cards with `#code`, `OPEN`/`CLOSED` badge, owner & RUT, closing date, progress bar (spent/budget, remaining/exceeded), Copy/Share signed portal link + PIN (hidden for `SUBMITTER`), `Cerrar / Reabrir` with final settlement calculation (`devolver` vs `reembolsar` vs `$0`), nested boletas list, and `Asignar fondo` sheet (`POST /api/funds`).
    3. **Recibidos por WhatsApp (`WHATSAPP`):** Receipt thumbnails, status, linked doc detail or **`Completar datos`** (`POST /api/captures/[id]`) with split receipt-preview + form on iPhone Duo!
  - **Ingresar Factura Sheet (`POST /api/documents`):** Camera scan / Photo Library / PDF picker (`POST /api/uploads?extract=true` auto-fills fields via Gemini!), DocType, Date, live RUT Mod-11 validation, Folio, Razón Social, Total CLP, Category, OC, Factoring Ley 19.983 fields, and `Auditar en vivo con Croma` toggle.
  - **Exportar Nómina Multi-Banco Sheet (`POST /api/payroll`):** Bank template selector (`BancoEstado`, `Banco de Chile`, `Banco de Chile TXT 106-char`, `Santander`, `BCI`, `Personalizado`), payer account, delimiter (`;`/`,`), RUT format (`clean`/`formatted`), live server preview table + missing-bank warnings, and native `ShareLink` download (marking docs `SCHEDULED`).
  - **Dispersión Payku Payout Sheet (`POST /api/payku/payout`):** Beneficiary preview (automatically honoring Ley 19.983 factoring redirects!), sandbox `$1.000` test toggle, **Face ID confirmation**, and per-invoice disbursement result tracker.
- **Mobile Enhancements:** Replaces dense 7-column web table with crisp scannable fintech cards (Supplier + Folio + Date on left; bold tabular CLP + Risk/Status dot on right; swipe for Quick Detail/Select).

#### Module 5: Conciliación Bancaria (`/reconciliation`) — *Flagship iPhone Duo Showcase*
- **Features Ported (100% of all 16 actions):**
  - **Context Bar:** Bank Account picker (`ALL` or specific account), Accounting Period picker (`YYYY-MM` or `ALL`), and `Cerrar / Reabrir período` (`CLOSE_PERIOD` / `REOPEN_PERIOD` with lock badge).
  - **Cuadratura de Saldos Card:** Collapsible summary showing `Saldo inicial`, `Abonos (+)`, `Cargos (−)`, `Saldo libro`, editable `Saldo cartola` (`UPDATE_PERIOD_BALANCE`), live `Cuadrado $0 ✓` / difference pill, progress bar, pending totals, and **Reglas recordadas** button.
  - **Netting Banner & Confirmation Sheet:** Counterparty AP vs AR breakdown + `EXECUTE_NETTING` in 1 tap.
  - **Tabs:** `Por conciliar` | `Conciliados` (with search, direction filter, audit trail sheet, and `UNMATCH` with reason).
  - **Dual-Pane Matching Workbench (`ArrangementView` on Duo / 2-step on Phone):**
    - **Primary (Bank Movements):** Search, filter chips (`Todos | Abonos | Cargos | Sugeridos`), sort (`Más recientes | Más antiguos | Mayor monto`), hide self-transfers toggle, single tap to select `1:1`/`1:N` or long-press/checkbox to multi-select `N:1` (enforcing same sign).
    - **Secondary (Matcher):** 4 modes matching sign (`Facturas` 1:N / N:1 with per-document editable partial allocation amounts, `Gasto sin factura`, `Ingreso sin factura`, `Traspaso propio`), **`Sugerir IA` button** (`POST /api/reconciliation/assist` with task cancellation on selection change + `Aplicar sugerencia`), live `$0` diff HUD with optional adjustment reason (`ADJUSTMENT_REASONS`), match notes, and **`Recordar esta regla`** (`AgentMemoryRule`) toggle + editable pattern!
  - **Auxiliary Sheets:**
    - **Importar Cartola CSV/Excel (`fileImporter`):** Reads `.csv`/`.txt` as UTF-8 or `.xlsx`/`.xls` as Base64 → `PREVIEW_RAW_CSV` (showing Gemini AI transformation badge, duplicate count, self-transfers) → `UPLOAD_RAW_CSV` with `skipDuplicates` toggle + shareable sample CSV template.
    - **Revisar Sugerencias en Lote (`APPROVE_SUGGESTIONS`):** Batch-approve high-confidence Level 1/2/3 proposals in 1 tap.
    - **Administrar Reglas Recordadas (`UPDATE_RULE`, `DELETE_RULE`).**
    - **Exportar Reporte de Conciliación CSV (`ShareLink`).**

#### Module 6: Cuentas por Cobrar / Cobranzas AR (`/receivables`)
- **Features Ported:**
  - **4 KPI Cards:** Por cobrar abierto, Cartera vencida (crimson), Con promesa de pago, DSO estimado (days).
  - **Aging Distribution Chart (Swift Charts):** Interactive horizontal stacked/segmented bar for `Al día`, `1–30 días`, `31–60 días`, `60+ días` — tapping a bucket filters the invoice list!
  - **Cobranza Automática Inteligente (Smart Dunning):** Shows eligible count/amount, `pausada(s) anti-papelón` count (auto-paused for Netting or active Promise to Pay), expandable candidates list, `Incluir link Payku` toggle, `Ejecutar cobranza` (`POST /api/automations` `RUN_SMART_DUNNING`), and results sheet with 1-tap WhatsApp/Share dispatch per customer.
  - **AR Invoice List (`Por cobrar | Vencidas | Cobradas | Todas`):** Customer, RUT, folio, overdue days badge, remaining/total CLP, reminder count, active Payku link badge.
  - **Per-Invoice Actions (Swipe + Detail Menu):**
    - `Link Payku` (`POST /api/payku/checkout`) → opens Payku Link Sheet with Copy, Native Share Sheet (WhatsApp/Mail/SMS), and `Abrir Checkout` (`ASWebAuthenticationSession` → auto-triggers `POST /api/payku/sync` on return!).
    - `Recordar` (`SEND_REMINDER`) → generates ready-to-send Spanish WhatsApp/email copy + 1-tap `ShareLink` / open in `whatsapp://send?text=...`.
    - `Promesa` (`PROMISE_TO_PAY`) → native `DatePicker` + notes.
    - `Cobrar` (`REGISTER_PAYMENT`) → full or partial CLP payment keypad.
    - `Nueva factura de venta` (`CREATE_INVOICE`) with live RUT Mod-11 validation.

#### Module 7: Proveedores & Escudo Croma KYB (`/suppliers`)
- **Features Ported:**
  - **Live RUT Lookup Bar:** Enter any Chilean RUT (validated Mod-11 live) → `POST /api/suppliers` runs live Croma audit and opens the supplier dossier.
  - **Filter Chips & Search:** `Todos`, `Alto`, `Medio`, `Bajo`, `Sin cuenta`, instant search by name or clean RUT.
  - **Full Croma Dossier:**
    - Header: Name, RUT, `RiskBadge`, `Score X/100` gauge, Entity Tier label (`Gran Empresa`, `Consolidada`, `PYME`, `Reciente`), Commune, `También cliente (Netting)` pill.
    - Actions: `Actualizar datos` (`POST /api/suppliers/[id]/audit` using `async=true` + `BackgroundJobPoller` + optional Live Activity!) and `Ver socios y empresas` (`POST /api/suppliers/[id]/graph`).
    - **Explainable Risk Factors:** `POSITIVE`, `WARNING`, `CRITICAL`, `NEUTRAL` icons with plain-Spanish rationale.
    - **5 Official Counters:** CMF, Cobranza Laboral, Civil, Laboral, TTA.
    - **Perfil SII & Giros:** Constitution date, Capital, State sales summary, Giros list, clickable SII source links (`SFSafariViewController`).
    - **Sanciones CMF & Causas PJUD:** Resolution list with 1-tap **PDF viewer** (`SFSafariViewController` / `QuickLook`).
    - **Documentos y Relación Comercial:** Total open/paid/factoring stats + clickable invoice list opening `DocumentInspector`.
    - **Cuenta Bancaria para Nómina (`PATCH /api/suppliers/[id]`):** Native Pickers for the 10 Chilean banks & 4 account types + account number.
    - **Malla Societaria Recursiva (Corporate Graph):** Interactive SwiftUI hierarchical tree + zoomable visual node graph (`Depth 0 Target → Depth 1 Partner Companies/People → Depth 2 Related Companies`) showing inherited Croma risk badges and avoiding the Duo `.division` fold!

#### Module 8: Contabilidad y Puente ERP (`/accounting`)
- **Features Ported:**
  - **KPI & ERP Export Bar:** Entry count, `Cuadrado` (`totalDebit == totalCredit`) badge, total Debe/Haber, `Centralizar documentos (N)` (`GENERATE_ENTRIES`), and 1-tap **ERP Export** (`Nubox`, `Softland`, `Defontana`, `Estándar Contable` → `ShareLink` CSV).
  - **4 Sub-Tabs:**
    1. **Asientos Contables:** Expandable balanced double-entry journal cards (Cuenta, Descripción, CC/RUT, tabular Debe/Haber, Exported format pill).
    2. **Plan de Cuentas:** Chilean account codes (`110101`..`510901`), type, mapped category + `Agregar cuenta` sheet (`CREATE_ACCOUNT`).
    3. **Centros de Costo:** Cards grid + `Crear centro de costo` sheet (`CREATE_COST_CENTER`).
    4. **Registro de Auditoría (`GET /api/audit?limit=80`):** Chronological immutable audit feed with timestamp, user + role pill, action code, and summary.

#### Module 9: Automatizaciones Visuales (`/automations`)
- **Features Ported:**
  - **3 Segmented Tabs:** `Mis Atajos` (cards grid with icon squircle, color accent, active `Toggle`, 1-tap `▶` quick run, flow pill summary), `Galería` (starter templates → `Usar esta plantilla`), and `Historial` (recent shortcut `BackgroundJob` runs).
  - **Visual Flow Editor (`ShortcutEditor`):**
    - Metadata header: Name, description, icon picker (10 symbols), color picker (6 Kairo accents), enabled toggle.
    - Vertical connected flow cards: **CUANDO** (1 of 5 Triggers with inline parameter pills) → **SI CUMPLE** (0..N Condition blocks from 7 filters, reorderable & removable) → **ENTONCES** (1..N Action blocks from 6 actions).
    - **Probar (`dryRun: true`) & Ejecutar (`dryRun: false`):** Calls `POST /api/automations/rules/[id]/run` and renders `StepTraceTray` inline (or side-by-side in `ArrangementView` on iPhone Duo!) showing `countBefore → countAfter`, matched CLP amounts, and deep links.
    - CRUD: `POST /api/automations/rules`, `PATCH` & `DELETE /api/automations/rules/[id]`.
- **Native iOS Bonus (`AppIntents`):** Expose saved Kairo Shortcuts directly to **Apple Shortcuts & Siri** (*"Oye Siri, ejecuta Cobranza Automática en Kairo"* or trigger from iPhone Action Button!).

#### Module 10: Portal Público de Rendiciones / Modo Terreno (`/rendiciones`) & Configuración (`/settings`)
- **Portal de Rendiciones (`FieldPortalView`):**
  - Accessible both **unauthenticated** (from Login screen or via signed deep link `kairo://rendiciones?token=...` or `#Fondo + PIN` via `POST /api/portal/rendiciones` `action: UNLOCK`) and **authenticated** (instant session access for `SUBMITTER` or any role).
  - **Ultra-Fast <15s Receipt Flow:**
    1. Large primary Liquid Glass **`Escanear boleta con cámara`** CTA (VisionKit document scanner → instant `HEIC` upload to `POST /api/uploads?extract=true` → Gemini extracts RUT, comercio, folio, neto/IVA/total, fecha, timbre SII, categoría!). Also supports Photo Library, Files PDF, and Clipboard paste (`UIPasteboard`).
    2. Live RUT Mod-11 checks for Colaborador RUT (remembered in Keychain/UserDefaults) and Comercio RUT.
    3. Fund picker showing live remaining budget (`Disp. $X`).
    4. Instant client-side **Policy Preview** (using ported `PolicyEngine.swift`) + server submission (`POST /api/portal/rendiciones`) showing immediate `APPROVED` / `REVIEW` / `BLOCKED` outcome with Reviewer reason!
    5. **Offline Draft Queue:** If submitted on a job site with no signal, saves photo + fields in SwiftData and auto-uploads when connectivity returns.
- **Configuración & Equipo (`/settings`):**
  - **Empresa y Políticas (`GET`/`PATCH /api/settings`):** Legal name, RUT, active user, default payroll bank, payer account, CSV delimiter, RUT format, initial cash balance, OC threshold CLP, Food policy limit CLP, Segregation toggle (`ADMIN` editable; read-only lock banner for other roles).
  - **Centro de Automatizaciones Rápidas:** 1-tap buttons for `Cobranza Automática`, `Cierre de Fondos`, and `Vigilancia Croma Pre-Nómina`.
  - **WhatsApp Linker (`GET`/`POST /api/whatsapp/session`):** Polls every **2.5s** while visible, renders live QR PNG (`qrDataUrl` decoded to `UIImage`), shows connected phone/account + `Desvincular`, and displays live color-coded log console + `Limpiar`. *(Note: On iPhone, also lets user share/AirDrop the QR to another screen or scan from a secondary phone, and clearly indicates if the local WhatsApp worker is offline.)*
  - **Equipo y Roles RBAC (`TeamManagementPanel`, `ADMIN` only):** List users, change roles via inline `Menu` (`PATCH /api/users/[id]`), toggle active status (server prevents self-lockout), and `Agregar usuario` sheet (`POST /api/users`).

---

## 6. Backend API Integration & Minimal Prep Checklist

### 6.1 Recommended Minimal Non-Breaking Backend Updates (`hackathon-infrafuturo`)
The iOS app can talk to the existing Next.js 15 backend immediately, **and** these 5 tiny, backward-compatible changes (zero impact on the web app) will make iOS auth, extensions, and Payku return flows seamless:

| # | Target File in `hackathon-infrafuturo` | Change | Why It Matters for iOS |
| :-: | :--- | :--- | :--- |
| **1** | `src/lib/auth.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/register/route.ts` | Check `Authorization: Bearer <token>` in `getSessionFromRequest(req)` before falling back to `kairo_session` cookie; return `token` in login/register JSON. | Enables clean Keychain storage, background `URLSession`, Widgets, Share Extension, and `AppIntents` without brittle cookie-jar sharing across app extensions. *(Fallback if untouched: extract `kairo_session` from `Set-Cookie` into Keychain and inject `Cookie: kairo_session=...` header on every request.)* |
| **2** | `src/app/api/files/[filename]/route.ts` | Support `Authorization: Bearer` (automatic via #1) and optionally `fundCode`+`pin` query/header for portal receipt preview. | Ensures field workers using PIN mode can preview uploaded receipts cleanly. |
| **3** | `src/app/api/payku/checkout/route.ts` | Accept optional `mobileReturnScheme` (e.g. `kairo://payku/return`) when building Payku's `urlreturn`. | Allows `ASWebAuthenticationSession` to intercept checkout completion and auto-run `POST /api/payku/sync`. |
| **4** | `src/app/api/reconciliation/route.ts` | Add `organizationId: orgId` filters to `CONFIRM_MATCH`, `UNMATCH`, `APPROVE_SUGGESTIONS`, `CLASSIFY_*`, `MARK_SELF_TRANSFER`, `DELETE_RULE`, `UPDATE_RULE`, `EXECUTE_NETTING`. | Multi-tenant security hardening identified during backend audit. |
| **5** | `next.config.ts` / Dev LAN | Keep `allowedDevOrigins` updated or run via `ngrok`/Cloudflare Tunnel HTTPS when testing on physical iPhone / iPhone Duo devices. | Avoids ATS cleartext restrictions and allows live Payku webhooks during device demos. |

### 6.2 Client vs. Server Logic Split
- **Port to Pure Swift (`Core/Domain/`):**
  - `format.ts` → `CLPFormatter.swift`, `ChileanRut.swift` (`cleanRut`, `formatRut`, `formatCLP`, `formatDateCL`)
  - `deterministic.ts` (validation subset) → `validateRutMod11`, `validateDocumentMath` (19% IVA ±\$5 warning), `resolvePayrollTarget` (Ley 19.983)
  - `policy-engine.ts` → `PolicyEngine.swift` (all 7 Strategy rules for instant client-side preview badges)
  - `automation-shortcuts.ts` → `AutomationCatalog.swift` (enums, templates, Spanish trigger summaries)
- **Keep Exclusively Server-Side:**
  - Prisma/SQLite database, `scrypt` password hashing, HMAC signing
  - Croma API calls & recursive corporate graph crawler (`CROMA_API_KEY` stays strictly on server)
  - Google Gemini multimodal OCR, reconciliation assist & Excel/CSV AI normalization (`GEMINI_API_KEY` stays strictly on server)
  - Payku HMAC signing & idempotent `settlePaykuPayment` (`PAYKU_PRIVATE_TOKEN` stays strictly on server)
  - Multi-bank CSV/XLSX strategy parsers, 106-char fixed-width payroll builder, double-entry accounting generator, and WhatsApp worker bridge

### 6.3 Networking & Binary Edge Cases Handled in `APIClient`
- **Attachment URL Normalization:** Handle both `/api/files/<hash>.<ext>` (web/portal uploads, auth-gated) and `/uploads/<hash>.<ext>` (WhatsApp worker uploads) by resolving relative paths against the active server base URL and injecting auth headers.
- **Polling Lifecycle (No WebSockets/SSE):**
  - Use SwiftUI `.task(id:)` structured concurrency loops (auto-cancelled when leaving the screen or backgrounding) for **WhatsApp QR polling (2.5s)** and **BackgroundJob polling (2s)** for `CROMA_AUDIT` / `CROMA_GRAPH`.
- **Excel/CSV Bank Import:** Match `/api/reconciliation`'s JSON contract — send UTF-8 `csvText` for `.csv`/`.txt` and Base64 `fileBase64` for `.xlsx`/`.xls` in `PREVIEW_RAW_CSV`, then pass `parsedRows` + `statementMeta` directly into `UPLOAD_RAW_CSV`.
- **File Downloads:** Stream raw `text/csv` / `text/plain` responses from `/api/payroll` and `/api/accounting` (`EXPORT_ERP`) using `X-Payroll-Filename` / `X-Export-Filename` into temporary files exposed via `ShareLink` and `QuickLook`.

---

## 7. Phased Implementation Roadmap

### Phase 0: Backend Prep & Xcode 27.2 Project Scaffolding (Days 1–2) — ✅ Completed
- [x] Apply the 4 minimal non-breaking backend enhancements in `hackathon-infrafuturo` (Bearer token support, file/portal alignment, Payku mobile return URL, reconciliation org-scoping).
- [x] Create `Kairo.xcodeproj` in `hackathon-infrafuturo-mobile` targeting **iOS 27.1+** with **Xcode 27.2 / iOS 27.2 SDK**, Swift 6 strict concurrency, and full orientation/resizability enabled (no `UIRequiresFullScreen`).
- [x] Import brand assets (`cordillera.webp`, `kairo.svg` → `KairoBrandMark` SwiftUI `Shape`, Liquid Glass layered App Icon) and configure `Info.plist` (`NSCameraUsageDescription`, `NSFaceIDUsageDescription`, `NSLocalNetworking`, custom URL scheme `kairo://`).
- [x] Build `Core/Domain/` pure Swift deterministic engine (`ChileanRut`, `CLPFormatter`, `DocumentMath`, `PolicyEngine`, `PayrollTargetResolver`) + **100% unit test coverage** with Swift Testing.
- [x] Build `Core/Networking/` (`actor APIClient`, `AuthSessionStore` in Keychain, `MultipartUploader`, `BackgroundJobPoller`, all `Codable` DTOs).
- [x] Build `Core/DesignSystem/` (Liquid Glass components, `GlassEffectContainer` helpers, WCAG AA `StatusBadge`/`RiskBadge`, `CLPAmountText`, Skeleton `.redacted` modifiers).

### Phase 1: Auth, Adaptive Shell, Dashboard & Document Inspector (Days 3–5) — ✅ Completed
- [x] Implement `Auth` module: Login, Register Company (Mod-11), Demo Role quick-fill, Server URL picker, Face ID unlock, and direct entry to Field Portal.
- [x] Implement `RootNavigationView` using `TabView` + `.tabViewStyle(.sidebarAdaptable)` + `.tabBarMinimizeBehavior(.onScrollDown)` + `Tab(role: .search)` + RBAC-filtered tabs/sections.
- [x] Implement `Dashboard` (`Inicio`): `BalanceHeroCard` (`cordillera.webp` + `.onHingeChange` parallax + `.glassEffect(.clear)` privacy eye toggle), 3 KPI cards, Netting & WhatsApp alerts, `AttentionInbox` with quick actions, `ActivitySheet`, and `MovementsSheet`.
- [x] Implement unified `DocumentInspector` (`DocumentInspectorView`): prev/next nav, `QuickLook` image/PDF viewer, Factoring Ley 19.983 redirect, Three-Way Matching OC validation, live 19% Net/IVA/Total editor, `AgentTrace` timeline, and sticky Liquid Glass approval bar. Wired up `ArrangementView` live inspector on iPhone Duo unfolded.
- [x] Implement `GlobalSearchView` (`Tab(role: .search)`).

### Phase 2: Facturas, Fondos, WhatsApp Captures & Field Portal (Days 6–8) — ✅ Completed
- [x] Implement `PayablesHubView`: Payku Wallet bar + sync, `Facturas AP` list with search/filters/multi-select + morphing `PayablesBatchGlassBar`, `Fondos por Rendir` cards (create, close/reopen, settlement calc, share signed link/PIN), and `Recibidos por WhatsApp` with split-pane `CompleteCaptureView` on Duo.
- [x] Implement `NewInvoiceSheet` with native VisionKit camera receipt scanner + `POST /api/uploads?extract=true` Gemini autofill.
- [x] Implement `PayrollExportSheet` (live preview, all 6 Chilean bank templates incl. `banco_chile_txt`, `ShareLink` export) and `PaykuPayoutSheet` (beneficiary review, Face ID confirmation, live results).
- [x] Implement `FieldPortalView` (`Modo Terreno / Rendiciones`): PIN / Signed Deep Link / Session unlock, fast <15s VisionKit camera scan + Gemini OCR, and live policy preview.

### Phase 3: Flagship Dual-Pane Bank Reconciliation & Receivables (Days 9–12) — ✅ Completed
- [x] Implement `ReconciliationWorkspaceView` using `ArrangementView(.split)` for iPhone Duo (Flat, Book, Tabletop) and 2-step sheet workbench for Compact Phone.
- [x] Wire all 16 reconciliation actions: Account/Period switcher, Cuadratura de Saldos + inline Statement Balance edit, `RUN_AUTO`, `APPROVE_SUGGESTIONS` batch sheet, `CONFIRM_MATCH` (`1:1`, `1:N`, `N:1`, partial allocations, adjustments, `learnRule`), `CLASSIFY_EXPENSE`, `CLASSIFY_INCOME`, `MARK_SELF_TRANSFER`, `UNMATCH`, `EXECUTE_NETTING`, `CLOSE_PERIOD`/`REOPEN_PERIOD`, `RulesManagerSheet`, and `StatementImportSheet` (`.csv`/`.xlsx` via `fileImporter`).
- [x] Integrate Gemini **`Sugerir IA`** with Swift `Task` cancellation and floating Liquid Glass `$0` diff HUD.
- [x] Implement `ReceivablesView` (`Cobranzas AR`): 4 KPIs, interactive Swift Charts Aging bars, **Smart Dunning** anti-papelón planner/runner, `PaykuCheckoutSheet` (`ASWebAuthenticationSession` + auto-sync + WhatsApp share), Reminder composer, Promise-to-Pay, Partial Payment, and New AR Invoice.

### Phase 4: Proveedores (Croma KYB + Malla), Contabilidad, Automatizaciones & Settings (Days 13–16) — ✅ Completed
- [x] Implement `SuppliersSplitView`: live RUT lookup, risk filters, full Croma Audit Report (0–100 score, SII, CMF PDFs via `SFSafariViewController`, PJUD), Bank Account form, async `CROMA_AUDIT` / `CROMA_GRAPH` job polling, and interactive pan/zoom **Malla Societaria** canvas (respecting `.division` reserved region!).
- [x] Implement `AccountingHubView`: Balanced Journal Entries, Chart of Accounts, Cost Centers, Audit Log, `Centralizar documentos`, and 1-tap `ShareLink` ERP CSV export (`Nubox`, `Softland`, `Defontana`, `Standard`).
- [x] Implement `AutomationsHubView` & `ShortcutFlowEditor`: `Mis Atajos` grid, Template `Galería`, `Historial`, visual `Cuando → Si → Entonces` builder + `ArrangementView` live `StepTraceTray` dry-run inspector on Duo.
- [x] Implement `SettingsView`: Company & Policy form (RBAC-aware), WhatsApp QR Linker (2.5s `.task` polling + live logs), and `TeamManagementPanel` (`ADMIN` CRUD).

### Phase 5: Native iOS Superpowers & Polish (Days 17–20) — ✅ Completed
- [x] **Widgets & Live Activities (`WidgetKit` + `ActivityKit`):** Lock Screen / Home Screen `Caja Disponible` widget (`KairoWidgets`, respects privacy toggle) + Dynamic Island / Lock Screen Live Activity (`CromaAuditLiveActivity`) during async Croma KYB & Corporate Graph crawls.
- [x] **`AppIntents` & Siri Shortcuts:** Exposed *"Rendir boleta en Kairo"*, *"Ver pendientes de Kairo"*, *"Auditar proveedor en Kairo"*, and saved Kairo Automations (`EjecutarAtajoKairoIntent`) to Siri, Spotlight, and the iPhone Action Button (`es-CL` SSU trained).
- [x] **Share Extension (`KairoShareExtension`) & Document Types:** Share any PDF invoice or receipt photo straight from WhatsApp, Mail, or Files into Kairo's Gemini OCR pipeline (`kairo://import` + `file://` handoff).
- [ ] **Optional App Clip (`KairoAppClip`):** *(Optional post-hackathon enhancement for passwordless QR site launches — deep links `kairo://rendiciones?token=...` are already live in the full app.)*

---

## 8. Verification & iPhone Duo QA Checklist

Before shipping or demoing, run every verification pass in **Xcode 27.2**, **iPhone Duo Simulator**, and **Device Hub**:

### 8.1 iPhone Duo & Adaptive Layout Audit
- [ ] **No Letterboxing:** Verified running edge-to-edge on iPhone Duo 7.6" inner display (compiled with iOS 27.2 SDK).
- [ ] **All 7 Hardware States Tested in Xcode Simulator / Device Hub:**
  1. Outer Display Portrait (`Compact × Regular`)
  2. Outer Display Landscape (`Compact × Compact`)
  3. Inner Display Flat Portrait (`Regular × Regular`)
  4. Inner Display Flat Landscape (`Regular × Regular`)
  5. Book Posture (vertical hinge `.division` active) — verify Reconciliation, Suppliers, Document Inspector, and Shortcut Editor keep primary/secondary strictly separated across the crease
  6. Tabletop Posture (horizontal hinge `.division` active) — verify top preview / bottom interactive controls
  7. Inner Display iOS Split View (`Compact × Regular` side-by-side with Safari/Mail)
- [ ] **Live Fold / Unfold Continuity:** Mid-edit in `NewInvoiceSheet`, mid-selection in `Reconciliation`, and mid-scan in `FieldPortal` — fold and unfold repeatedly; verify zero lost keystrokes, selections, or unexpected modal dismissals.
- [ ] **Vertical Bar Audit:** Verify every `Tab` and `ToolbarItem` migrates cleanly to the side vertical column on outer display & inner landscape poses with SF Symbols, zero clipped labels, and clean overflow compression.
- [ ] **Asymmetric Safe Area & Media Audit:** Verify zero hardcoded double-inset math, zero `.occlusion` overlap on Balance Hero / navigation chrome, and clean `cordillera.webp` framing across all aspect ratios.

### 8.2 Liquid Glass & Accessibility Audit
- [ ] **Layering Purity:** Confirm Liquid Glass is restricted to chrome, toolbars, floating action bars, and sheets — never obscuring dense financial rows or stacking glass on glass.
- [ ] **System Settings Matrix:** Test Light Mode, Dark Mode, **Reduce Transparency**, **Increase Contrast**, **Reduce Motion** (disables `onHingeChange` parallax and blur reveals), **Dynamic Type AX3**, and **VoiceOver** navigation on all 10 modules.
- [ ] **Touch Targets:** Every interactive control meets ≥44×44pt minimum hit target.

### 8.3 End-to-End Functional & Deterministic Tests
- [ ] **Swift Testing Suite (`KairoTests`):** 100% pass on Chilean RUT Mod-11 (valid, `K`, `0`, invalid DV, edge lengths), CLP integer formatting, 19% IVA validation, Ley 19.983 factoring redirect, and all 7 `PolicyEngine` rules.
- [ ] **RBAC & Segregation Tests:** Verify all 4 demo accounts (`Admin`, `Gerencia`, `Tesorería`, `Terreno`) enforce UI visibility and server `403` segregation rules identically to web.
- [ ] **End-to-End Demo Flows:**
  1. Scan a real receipt with VisionKit camera in `Modo Terreno` → Gemini autofills → policy/duplicate check → updates `#ObraNorte` fund.
  2. Review Factoring Ley 19.983 invoice & duplicate in `Inicio` → redirect factoring or discard in 1 tap.
  3. Unfold iPhone Duo → import bank `.xlsx`/`.csv` statement → run auto-reconcile + Gemini `Sugerir IA` + save `Regla recordada` + execute `Cruce de saldos` (Netting).
  4. Generate Payku Checkout link in `Cobranzas` → open Checkout → return via deep link → auto-sync settles invoice & posts balanced journal entry → export `Nubox`/`Softland` CSV via `ShareLink`.
  5. Look up any Chilean RUT in `Proveedores` → view Croma 0–100 score + CMF PDF + interactive **Malla Societaria** graph.
