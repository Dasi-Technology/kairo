import KairoDomain
import KairoNetworking
import SwiftUI

struct ServerConfigSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Bindable var appState: AppState

    @State private var urlInput: String = ""
    @State private var testing: Bool = false
    @State private var statusMessage: String?
    @State private var statusIsError: Bool = false

    private let presets: [(label: String, url: String)] = [
        ("Simulador local", "http://localhost:3000"),
        ("Loopback IP", "http://127.0.0.1:3000"),
    ]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://tu-servidor-kairo.cl", text: $urlInput)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .monospacedDigit()
                } header: {
                    Text("URL del Backend Kairo")
                } footer: {
                    Text("Para demos en iPhone físico, usa la IP de tu Mac en la red local (ej. http://192.168.1.20:3000) o un túnel HTTPS.")
                }

                Section("Accesos rápidos") {
                    ForEach(presets, id: \.url) { preset in
                        Button {
                            urlInput = preset.url
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(preset.label)
                                        .foregroundStyle(.primary)
                                    Text(preset.url)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                        .monospacedDigit()
                                }
                                Spacer()
                                if ServerConfiguration.normalize(urlInput) == preset.url {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(Color.kairoCobalt)
                                }
                            }
                        }
                    }
                }

                Section {
                    Button {
                        Task { await testConnection() }
                    } label: {
                        HStack {
                            Label("Probar conexión", systemImage: "antenna.radiowaves.left.and.right")
                            Spacer()
                            if testing {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(testing)

                    if let statusMessage {
                        Label(
                            statusMessage,
                            systemImage: statusIsError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill"
                        )
                        .font(.subheadline)
                        .foregroundStyle(statusIsError ? Color.kairoCrimson : Color.kairoEmerald)
                    }
                }
            }
            .navigationTitle("Servidor Kairo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        appState.updateServerURL(urlInput)
                        appState.showToast("Servidor actualizado")
                        dismiss()
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
            }
            .onAppear {
                urlInput = appState.serverURLString
            }
        }
    }

    private func testConnection() async {
        testing = true
        statusMessage = nil
        defer { testing = false }

        let normalized = ServerConfiguration.normalize(urlInput)
        appState.updateServerURL(normalized)

        do {
            let _: AuthResponse = try await appState.apiClient.request("/api/auth/me", requiresAuth: false)
            statusIsError = false
            statusMessage = "Conexión exitosa con \(normalized)."
        } catch APIError.unauthorized {
            // 401 from /api/auth/me confirms backend is live and responding!
            statusIsError = false
            statusMessage = "Servidor Kairo activo y respondiendo en \(normalized)."
        } catch {
            statusIsError = true
            statusMessage = error.localizedDescription
        }
    }
}
