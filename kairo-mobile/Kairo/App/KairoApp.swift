import SwiftUI

@main
struct KairoApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var appState = AppState()

    var body: some Scene {
        WindowGroup {
            RootNavigationView(appState: appState)
                .environment(appState)
                .onOpenURL { url in
                    appState.handleIncomingURL(url)
                }
                .onReceive(NotificationCenter.default.publisher(for: .kairoOpenFieldPortalShortcut)) { _ in
                    appState.isStandaloneFieldPortalPresented = true
                }
                .onChange(of: scenePhase) { _, newPhase in
                    if newPhase == .active {
                        appState.checkPendingSharedReceipt()
                    }
                }
        }
    }
}
