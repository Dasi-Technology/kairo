import KairoDomain
import KairoNetworking
import SwiftUI

struct RootNavigationView: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Bindable var appState: AppState

    var body: some View {
        Group {
            if appState.isCheckingSession {
                sessionSplashView
            } else if appState.isAuthenticated {
                authenticatedShell
            } else {
                AuthView(appState: appState)
            }
        }
        .sheet(item: $appState.presentedDocument) { doc in
            DocumentInspectorView(
                document: doc,
                ocThresholdClp: appState.ocThresholdClp,
                isEmbeddedInSplit: false,
                onClose: { appState.presentedDocument = nil },
                onUpdated: { _ in appState.triggerRefresh() }
            )
            .id(doc.id)
        }
        .sheet(isPresented: $appState.isStandaloneFieldPortalPresented) {
            FieldPortalView(
                initialToken: appState.pendingPortalToken,
                wrapInNavigationStack: true,
                onClose: {
                    appState.isStandaloneFieldPortalPresented = false
                    appState.pendingPortalToken = nil
                }
            )
            .id(appState.pendingPortalToken ?? "standalone-portal")
        }
        .overlay(alignment: .top) {
            if let message = appState.toastMessage {
                KairoGlassToast(message: message, isError: appState.toastIsError)
                    .padding(.top, 10)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .onTapGesture { appState.clearToast() }
            }
        }
        .animation(.spring(duration: 0.25), value: appState.toastMessage)
        .task {
            await appState.restoreSession()
        }
    }

    // MARK: - Authenticated Adaptive Shell (Folded Compact vs Unfolded iPhone Duo Sidebar)

    @ViewBuilder
    private var authenticatedShell: some View {
        let isSubmitter = appState.user?.role == .submitter
        let isAdmin = appState.user?.role == .admin

        if horizontalSizeClass == .regular && !isSubmitter {
            // iPhone Duo Unfolded (7.6" Regular × Regular): Full grouped Liquid Glass Sidebar
            TabView(selection: $appState.selectedDestination) {
                TabSection("Espacio de trabajo") {
                    Tab("Inicio", systemImage: "tray.full.fill", value: KairoDestination.home) {
                        DashboardView { navigateTo($0) }
                    }
                    .badge(appState.pendingAlerts.count)

                    Tab("Facturas y gastos", systemImage: "doc.text.fill", value: KairoDestination.payables) {
                        PayablesHubView {
                            appState.selectedDestination = .fieldPortal
                        }
                    }

                    Tab("Cobranzas (AR)", systemImage: "arrow.down.left.circle.fill", value: KairoDestination.receivables) {
                        ReceivablesView(wrapInNavigationStack: true)
                    }

                    Tab("Conciliación", systemImage: "arrow.left.arrow.right.square.fill", value: KairoDestination.reconciliation) {
                        ReconciliationWorkspaceView()
                    }
                }

                TabSection("Gestión") {
                    Tab("Proveedores", systemImage: "building.2.fill", value: KairoDestination.suppliers) {
                        SuppliersSplitView(wrapInNavigationStack: true)
                    }

                    Tab("Contabilidad", systemImage: "book.closed.fill", value: KairoDestination.accounting) {
                        AccountingHubView(wrapInNavigationStack: true)
                    }

                    Tab("Automatizaciones", systemImage: "bolt.fill", value: KairoDestination.automations) {
                        AutomationsHubView(wrapInNavigationStack: true)
                    }

                    Tab("Portal rendiciones", systemImage: "camera.viewfinder", value: KairoDestination.fieldPortal) {
                        FieldPortalView(initialToken: nil, wrapInNavigationStack: true)
                    }

                    if isAdmin {
                        Tab("Configuración", systemImage: "gearshape.fill", value: KairoDestination.settings) {
                            SettingsView(wrapInNavigationStack: true)
                        }
                    }
                }

                Tab(value: KairoDestination.search, role: .search) {
                    GlobalSearchView()
                }
            }
            .tabViewStyle(.sidebarAdaptable)
            .tabBarMinimizeBehavior(.onScrollDown)
            .toolbarVerticalCompressionBehavior(.automatic)
        } else if isSubmitter {
            // Submitter (Terreno) RBAC Shell
            TabView(selection: compactTabBinding) {
                Tab("Inicio", systemImage: "tray.full.fill", value: KairoDestination.home) {
                    DashboardView { navigateTo($0) }
                }
                .badge(appState.pendingAlerts.count)

                Tab("Rendir", systemImage: "camera.viewfinder", value: KairoDestination.fieldPortal) {
                    FieldPortalView(initialToken: nil, wrapInNavigationStack: true)
                }

                Tab("Fondos", systemImage: "folder.fill", value: KairoDestination.payables) {
                    PayablesHubView {
                        appState.selectedDestination = .fieldPortal
                    }
                }

                Tab(value: KairoDestination.search, role: .search) {
                    GlobalSearchView()
                }
            }
            .tabBarMinimizeBehavior(.onScrollDown)
            .toolbarVerticalCompressionBehavior(.automatic)
        } else {
            // Folded iPhone Duo (5.4" Outer Display) & Standard iPhone:
            // Clean 4 primary tabs + separated Liquid Glass Search orb (never overflows vertical bar!).
            TabView(selection: compactTabBinding) {
                Tab("Inicio", systemImage: "tray.full.fill", value: KairoDestination.home) {
                    DashboardView { navigateTo($0) }
                }
                .badge(appState.pendingAlerts.count)

                Tab("Pagos", systemImage: "doc.text.fill", value: KairoDestination.payables) {
                    PayablesHubView {
                        appState.isStandaloneFieldPortalPresented = true
                    }
                }

                Tab("Conciliar", systemImage: "arrow.left.arrow.right.square.fill", value: KairoDestination.reconciliation) {
                    ReconciliationWorkspaceView()
                }

                Tab("Gestión", systemImage: "square.grid.2x2.fill", value: KairoDestination.management) {
                    ManagementHubView(appState: appState)
                }

                Tab(value: KairoDestination.search, role: .search) {
                    GlobalSearchView()
                }
            }
            .tabBarMinimizeBehavior(.onScrollDown)
            .toolbarVerticalCompressionBehavior(.automatic)
        }
    }

    private var compactTabBinding: Binding<KairoDestination> {
        Binding(
            get: {
                switch appState.selectedDestination {
                case .home, .payables, .reconciliation, .management, .fieldPortal, .search:
                    return appState.selectedDestination
                case .receivables, .suppliers, .accounting, .automations, .settings:
                    return .management
                }
            },
            set: { appState.selectedDestination = $0 }
        )
    }

    private func navigateTo(_ destination: KairoDestination) {
        appState.selectedDestination = destination
    }

    private var sessionSplashView: some View {
        VStack(spacing: 16) {
            KairoBrandBadge(size: 56)
            ProgressView("Conectando con Kairo…")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.kairoCanvas)
    }
}

// MARK: - Compact Management Hub (`Gestión` tab on folded iPhone Duo / Compact iPhone)

private struct ManagementHubView: View {
    @Bindable var appState: AppState
    @State private var isProfilePresented = false

    var body: some View {
        NavigationStack {
            List {
                Section("Operación comercial") {
                    NavigationLink {
                        ReceivablesView(wrapInNavigationStack: false)
                    } label: {
                        Label("Cobranzas (AR)", systemImage: "arrow.down.left.circle.fill")
                    }

                    NavigationLink {
                        SuppliersSplitView(wrapInNavigationStack: false)
                    } label: {
                        Label("Proveedores (Croma)", systemImage: "building.2.fill")
                    }
                }

                Section("Control y automatización") {
                    NavigationLink {
                        AccountingHubView(wrapInNavigationStack: false)
                    } label: {
                        Label("Contabilidad y ERP", systemImage: "book.closed.fill")
                    }

                    NavigationLink {
                        AutomationsHubView(wrapInNavigationStack: false)
                    } label: {
                        Label("Automatizaciones", systemImage: "bolt.fill")
                    }

                    NavigationLink {
                        FieldPortalView(initialToken: nil, wrapInNavigationStack: false)
                    } label: {
                        Label("Portal rendiciones", systemImage: "camera.viewfinder")
                    }
                }

                Section("Empresa y cuenta") {
                    if appState.user?.role == .admin {
                        NavigationLink {
                            SettingsView(wrapInNavigationStack: false)
                        } label: {
                            Label("Configuración y equipo", systemImage: "gearshape.fill")
                        }
                    }

                    Button {
                        isProfilePresented = true
                    } label: {
                        HStack {
                            Label(appState.user?.name ?? "Perfil", systemImage: "person.crop.circle")
                            Spacer()
                            if let role = appState.user?.role {
                                RolePill(role: role)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Gestión")
            .sheet(isPresented: $isProfilePresented) {
                AccountProfileSheet(appState: appState)
            }
        }
    }
}

