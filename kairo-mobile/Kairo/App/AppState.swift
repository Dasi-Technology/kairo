import Foundation
import KairoDomain
import KairoNetworking
import Observation
import WidgetKit

public enum KairoDestination: String, Hashable, Sendable {
    case home
    case payables
    case receivables
    case reconciliation
    case suppliers
    case accounting
    case automations
    case settings
    case management
    case fieldPortal
    case search
}

@MainActor
@Observable
public final class AppState {
    public let apiClient: APIClient

    // MARK: - Auth & Session
    public var isCheckingSession: Bool = true
    public var user: AuthUserDTO?
    public var organization: OrganizationDTO?
    public var permissions: RolePermissions?
    public var serverURLString: String

    // MARK: - Workspace Global State (Mirrors `KairoContext.tsx`)
    public var selectedDestination: KairoDestination = .home
    public var refreshVersion: Int = 0
    public var pendingAlerts: [DocumentDTO] = []
    public var waConnected: Bool = false
    public var ocThresholdClp: Int = 2_500_000

    // MARK: - Global Sheets & Inspectors
    public var presentedDocument: DocumentDTO?
    public var isLoadingPresentedDocument: Bool = false
    public var isStandaloneFieldPortalPresented: Bool = false
    public var pendingPortalToken: String?
    public var lastPaykuReturnOrderId: String?
    public var stagedSharedReceipt: (data: Data, filename: String, mimeType: String)?

    // MARK: - Privacy & Preferences
    public var isBalanceVisible: Bool {
        didSet {
            UserDefaults.standard.set(!isBalanceVisible, forKey: "kairo.importe-oculto")
            KairoSharedStore.updateBalanceHidden(!isBalanceVisible)
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    public var requireBiometricsForBalance: Bool {
        didSet {
            UserDefaults.standard.set(requireBiometricsForBalance, forKey: "kairo.biometric-balance")
        }
    }

    // MARK: - Unified Toast Queue
    public var toastMessage: String?
    public var toastIsError: Bool = false
    private var toastDismissTask: Task<Void, Never>?

    public var isAuthenticated: Bool {
        user != nil
    }

    public var effectivePermissions: RolePermissions {
        permissions ?? user?.role.permissions ?? UserRole.submitter.permissions
    }

    public var companyDisplayName: String {
        guard let name = organization?.name else { return "Constructora Andes" }
        return name.replacingOccurrences(of: " SpA", with: "", options: .caseInsensitive)
    }

    public var userInitials: String {
        let parts = (user?.name ?? "Kairo")
            .split(whereSeparator: \.isWhitespace)
            .map(String.init)
        if parts.isEmpty { return "KA" }
        if parts.count == 1 { return String(parts[0].prefix(2)).uppercased() }
        let first = parts.first?.prefix(1) ?? "K"
        let last = parts.last?.prefix(1) ?? "A"
        return "\(first)\(last)".uppercased()
    }

    public init(apiClient: APIClient = APIClient()) {
        self.apiClient = apiClient
        let savedServer = UserDefaults.standard.string(forKey: "kairo.server-url")
            ?? ServerConfiguration.defaultBaseURL
        self.serverURLString = savedServer
        self.isBalanceVisible = !UserDefaults.standard.bool(forKey: "kairo.importe-oculto")
        self.requireBiometricsForBalance = UserDefaults.standard.bool(forKey: "kairo.biometric-balance")
        Task {
            await apiClient.updateBaseURL(savedServer)
        }
    }

    // MARK: - Configuration

    public func updateServerURL(_ raw: String) {
        let normalized = ServerConfiguration.normalize(raw)
        serverURLString = normalized
        UserDefaults.standard.set(normalized, forKey: "kairo.server-url")
        Task {
            await apiClient.updateBaseURL(normalized)
        }
    }

    // MARK: - Session Lifecycle

    public func restoreSession() async {
        isCheckingSession = true
        defer { isCheckingSession = false }

        await apiClient.updateBaseURL(serverURLString)
        guard await apiClient.currentToken() != nil else {
            user = nil
            organization = nil
            permissions = nil
            return
        }

        do {
            let response: AuthResponse = try await apiClient.request("/api/auth/me")
            if let loggedUser = response.user {
                user = loggedUser
                organization = response.organization
                permissions = response.permissions ?? loggedUser.role.permissions
                await refreshShellMetadata()
            } else {
                await apiClient.clearSession()
                user = nil
                organization = nil
                permissions = nil
            }
        } catch APIError.unauthorized {
            await apiClient.clearSession()
            user = nil
            organization = nil
            permissions = nil
        } catch {
            // Keep screen recoverable if offline; user can retry or update server URL.
            user = nil
            organization = nil
            permissions = nil
        }
    }

    public func login(email: String, password: String) async throws {
        await apiClient.updateBaseURL(serverURLString)
        let response: AuthResponse = try await apiClient.request(
            "/api/auth/login",
            method: .post,
            body: LoginRequest(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password),
            requiresAuth: false
        )
        if let token = response.token, !token.isEmpty {
            try await apiClient.saveToken(token)
        }
        guard let loggedUser = response.user else {
            throw APIError.serverError(statusCode: 500, message: "Respuesta de autenticación incompleta.")
        }
        user = loggedUser
        organization = response.organization
        permissions = response.permissions ?? loggedUser.role.permissions
        selectedDestination = .home
        triggerRefresh()
        await refreshShellMetadata()
    }

    public func registerCompany(
        companyName: String,
        companyRut: String,
        name: String,
        email: String,
        password: String
    ) async throws {
        await apiClient.updateBaseURL(serverURLString)
        let response: AuthResponse = try await apiClient.request(
            "/api/auth/register",
            method: .post,
            body: RegisterCompanyRequest(
                companyName: companyName,
                companyRut: companyRut,
                name: name,
                email: email,
                password: password
            ),
            requiresAuth: false
        )
        if let token = response.token, !token.isEmpty {
            try await apiClient.saveToken(token)
        }
        guard let loggedUser = response.user else {
            throw APIError.serverError(statusCode: 500, message: "No se pudo completar el registro.")
        }
        user = loggedUser
        organization = response.organization
        permissions = response.permissions ?? loggedUser.role.permissions
        selectedDestination = .home
        triggerRefresh()
        await refreshShellMetadata()
    }

    public func logout() async {
        let _: OKResponse? = try? await apiClient.request("/api/auth/logout", method: .post)
        await apiClient.clearSession()
        user = nil
        organization = nil
        permissions = nil
        pendingAlerts = []
        waConnected = false
        presentedDocument = nil
        selectedDestination = .home
    }

    // MARK: - Shell Sync & Document Inspector

    public func triggerRefresh() {
        refreshVersion += 1
    }

    public func refreshShellMetadata() async {
        guard isAuthenticated else { return }

        async let inboxTask: InboxResponse? = try? await apiClient.request("/api/inbox")
        async let waTask: WhatsAppSessionResponse? = try? await apiClient.request("/api/whatsapp/session")

        if let inbox = await inboxTask {
            pendingAlerts = inbox.exceptions
            if let threshold = inbox.kpis.ocThresholdClp {
                ocThresholdClp = threshold
            }
            KairoSharedStore.saveSnapshot(
                KairoTreasurySnapshot(
                    companyName: companyDisplayName,
                    availableCash: inbox.kpis.availableCash,
                    approvedApTotal: inbox.kpis.approvedApTotal,
                    blockedRiskTotal: inbox.kpis.blockedRiskTotal,
                    pendingExceptionsCount: inbox.kpis.pendingExceptionsCount,
                    autoReconcileRate: inbox.kpis.autoReconcileRate,
                    isBalanceHidden: !isBalanceVisible
                )
            )
            WidgetCenter.shared.reloadAllTimelines()
        }
        if let wa = await waTask {
            waConnected = wa.session.status == "CONNECTED"
        }
    }

    public func openDocument(_ doc: DocumentDTO) {
        presentedDocument = doc
    }

    public func openDocument(id: String) async {
        isLoadingPresentedDocument = true
        defer { isLoadingPresentedDocument = false }
        do {
            let res: SingleDocumentResponse = try await apiClient.request("/api/documents/\(id)")
            presentedDocument = res.document
        } catch {
            showToast(error.localizedDescription, isError: true)
        }
    }

    public func toggleBalanceVisibility() async {
        if !isBalanceVisible && requireBiometricsForBalance {
            let ok = await BiometricAuthService.authenticate(reason: "Desbloquear saldo disponible de Kairo")
            guard ok else { return }
        }
        isBalanceVisible.toggle()
    }

    // MARK: - Unified Toast

    public func showToast(_ message: String, isError: Bool = false) {
        toastDismissTask?.cancel()
        toastMessage = message
        toastIsError = isError
        toastDismissTask = Task {
            try? await Task.sleep(for: .seconds(3.6))
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }

    public func clearToast() {
        toastDismissTask?.cancel()
        toastMessage = nil
    }

    // MARK: - Deep Links & Share Handoff (`kairo://rendiciones`, `kairo://import`, `file://`)

    public func checkPendingSharedReceipt() {
        if let staged = KairoSharedStore.consumeStagedSharedReceipt() {
            stagedSharedReceipt = staged
            isStandaloneFieldPortalPresented = true
            showToast("Comprobante recibido desde Compartir (\(staged.filename))")
        }
    }

    public func handleIncomingURL(_ url: URL) {
        if url.isFileURL {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            if let data = try? Data(contentsOf: url) {
                let ext = url.pathExtension.lowercased()
                let mime = ext == "pdf" ? "application/pdf" : (ext == "png" ? "image/png" : "image/jpeg")
                stagedSharedReceipt = (data, url.lastPathComponent, mime)
                isStandaloneFieldPortalPresented = true
                showToast("Archivo importado a Kairo OCR (\(url.lastPathComponent))")
            }
            return
        }

        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return
        }
        let host = (components.host ?? "").lowercased()
        let path = components.path.lowercased()
        let queryItems = components.queryItems ?? []

        if host == "import" {
            checkPendingSharedReceipt()
            return
        }

        if host == "home" {
            selectedDestination = .home
            return
        }

        if host == "rendiciones" || path.contains("/rendiciones") {
            let token = queryItems.first(where: { $0.name == "token" })?.value
            pendingPortalToken = token
            isStandaloneFieldPortalPresented = true
            return
        }

        if host == "payku" || path.contains("/payku/return") {
            let order = queryItems.first(where: { $0.name == "payku_order" || $0.name == "order" })?.value
            lastPaykuReturnOrderId = order
            showToast("Retorno de Payku recibido. Actualizando estado…")
            triggerRefresh()
            return
        }

        if host == "document", let docId = path.split(separator: "/").first.map(String.init), !docId.isEmpty, isAuthenticated {
            Task { await openDocument(id: docId) }
        }
    }
}
