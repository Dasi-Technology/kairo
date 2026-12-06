import KairoDomain
import KairoNetworking
import SwiftUI

private struct DemoRoleAccount: Identifiable {
    let id: String
    let email: String
    let label: String
    let role: UserRole
    let subtitle: String
}

private let kairoDemoUsers: [DemoRoleAccount] = [
    DemoRoleAccount(
        id: "admin",
        email: "admin@constructoraandes.cl",
        label: "Admin",
        role: .admin,
        subtitle: "Acceso total + usuarios"
    ),
    DemoRoleAccount(
        id: "approver",
        email: "gerencia@constructoraandes.cl",
        label: "Gerencia",
        role: .approver,
        subtitle: "Aprueba facturas"
    ),
    DemoRoleAccount(
        id: "treasurer",
        email: "tesoreria@constructoraandes.cl",
        label: "Tesorería",
        role: .treasurer,
        subtitle: "Concilia y nóminas"
    ),
    DemoRoleAccount(
        id: "submitter",
        email: "terreno@constructoraandes.cl",
        label: "Terreno",
        role: .submitter,
        subtitle: "Sube y rinde boletas"
    ),
]

struct AuthView: View {
    private enum AuthMode: String, CaseIterable {
        case login = "Iniciar sesión"
        case register = "Crear empresa"
    }

    @Bindable var appState: AppState

    @State private var mode: AuthMode = .login
    @State private var email = "admin@constructoraandes.cl"
    @State private var password = "kairo123"
    @State private var showPassword = false

    @State private var fullName = ""
    @State private var companyName = ""
    @State private var companyRut = ""

    @State private var isSubmitting = false
    @State private var errorMessage: String?
    @State private var isServerConfigPresented = false

    private var rutCheck: RutValidationResult {
        ChileanRut.validateMod11(companyRut)
    }

    private var canSubmit: Bool {
        guard !isSubmitting else { return false }
        let hasCreds = !email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && password.count >= 6
        if mode == .login { return hasCreds }
        return hasCreds
            && !companyName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !fullName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && rutCheck.valid
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: KairoSpacing.lg) {
                    heroHeader

                    VStack(spacing: KairoSpacing.md) {
                        Picker("Modo de acceso", selection: $mode) {
                            ForEach(AuthMode.allCases, id: \.self) { m in
                                Text(m.rawValue).tag(m)
                            }
                        }
                        .pickerStyle(.segmented)
                        .onChange(of: mode) { _, _ in
                            errorMessage = nil
                        }

                        if mode == .register {
                            registerFields
                        }

                        credentialsFields

                        if let errorMessage {
                            HStack(alignment: .top, spacing: 8) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .foregroundStyle(Color.kairoCrimson)
                                Text(errorMessage)
                                    .font(.footnote.weight(.medium))
                                    .foregroundStyle(Color.kairoCrimson)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.kairoCrimson.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                        }

                        Button {
                            Task { await submit() }
                        } label: {
                            HStack(spacing: 8) {
                                if isSubmitting {
                                    ProgressView()
                                        .tint(.white)
                                } else {
                                    Text(mode == .login ? "Entrar a Kairo" : "Crear empresa y entrar")
                                        .font(.body.weight(.semibold))
                                    Image(systemName: "arrow.right")
                                        .font(.subheadline.weight(.semibold))
                                }
                            }
                            .frame(maxWidth: .infinity, minHeight: 48)
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.kairoCobalt)
                        .disabled(!canSubmit)

                        if mode == .login {
                            demoRolePicker
                        }
                    }
                    .padding(KairoSpacing.md)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.lg, style: .continuous))

                    Button {
                        appState.isStandaloneFieldPortalPresented = true
                    } label: {
                        Label("¿Eres colaborador en terreno? Portal de Rendiciones", systemImage: "receipt")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Color.kairoCobalt)
                            .multilineTextAlignment(.center)
                    }
                    .frame(minHeight: KairoSpacing.minTouchTarget)
                }
                .padding(KairoSpacing.md)
                .frame(maxWidth: 500)
                .frame(maxWidth: .infinity)
            }
            .background(Color.kairoCanvas)
            .scrollDismissesKeyboard(.interactively)
            .scrollEdgeEffectStyle(.soft, for: .all)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isServerConfigPresented = true
                    } label: {
                        Label("Servidor", systemImage: "server.rack")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
            .sheet(isPresented: $isServerConfigPresented) {
                ServerConfigSheet(appState: appState)
            }
        }
    }

    // MARK: - Subviews

    private var heroHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                KairoBrandLockup(compact: true)
                    .foregroundStyle(.white)
                Spacer()
                Text("iOS · Duo")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.9))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .glassEffect(.clear, in: .capsule)
            }

            Spacer(minLength: 10)

            Text("Sistema operativo financiero")
                .font(.headline.weight(.semibold))
                .foregroundStyle(.white)

            Text("Tesorería, conciliación bancaria, cobranza Payku, escudo Croma y puente ERP.")
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.88))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(KairoSpacing.md)
        .frame(maxWidth: .infinity, minHeight: 150, alignment: .bottomLeading)
        .background {
            Image("cordillera")
                .resizable()
                .scaledToFill()
                .kairoHingeParallax(maxOffset: 8)
                .overlay(
                    LinearGradient(
                        colors: [.black.opacity(0.30), .black.opacity(0.78)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )
        }
        .clipShape(RoundedRectangle(cornerRadius: KairoRadius.lg, style: .continuous))
    }

    private var registerFields: some View {
        VStack(spacing: 12) {
            labeledField("Razón social de la empresa") {
                TextField("Ej. Ingeniería del Sur SpA", text: $companyName)
                    .textContentType(.organizationName)
            }

            VStack(alignment: .leading, spacing: 6) {
                labeledField("RUT Empresa (validación Módulo 11)") {
                    TextField("76.123.456-K", text: $companyRut)
                        .monospacedDigit()
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                }

                if !companyRut.trimmingCharacters(in: .whitespaces).isEmpty {
                    HStack(spacing: 5) {
                        Image(systemName: rutCheck.valid ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                        Text(rutCheck.valid ? "RUT válido (\(rutCheck.formatted))" : (rutCheck.reason ?? "RUT inválido"))
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(rutCheck.valid ? Color.kairoEmerald : Color.kairoCrimson)
                }
            }

            labeledField("Tu nombre completo") {
                TextField("Ej. María González", text: $fullName)
                    .textContentType(.name)
            }
        }
    }

    private var credentialsFields: some View {
        VStack(spacing: 12) {
            labeledField("Correo electrónico") {
                TextField("correo@empresa.cl", text: $email)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }

            labeledField("Contraseña") {
                HStack(spacing: 8) {
                    Group {
                        if showPassword {
                            TextField("Mínimo 6 caracteres", text: $password)
                        } else {
                            SecureField("Mínimo 6 caracteres", text: $password)
                        }
                    }
                    .textContentType(mode == .login ? .password : .newPassword)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    Button {
                        showPassword.toggle()
                    } label: {
                        Image(systemName: showPassword ? "eye.slash" : "eye")
                            .foregroundStyle(.secondary)
                            .frame(minWidth: 32, minHeight: 32)
                    }
                    .accessibilityLabel(showPassword ? "Ocultar contraseña" : "Mostrar contraseña")
                }
            }
        }
    }

    private var demoRolePicker: some View {
        VStack(alignment: .leading, spacing: 10) {
            Divider()
                .padding(.vertical, 4)

            HStack(spacing: 6) {
                Image(systemName: "checkmark.shield.fill")
                    .foregroundStyle(Color.kairoCobalt)
                    .font(.caption)
                Text("Accesos rápidos por rol (Constructora Andes · clave: kairo123)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(kairoDemoUsers) { demo in
                    let isSelected = email.lowercased() == demo.email.lowercased()
                    Button {
                        email = demo.email
                        password = "kairo123"
                        errorMessage = nil
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(demo.label)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.primary)
                                Spacer(minLength: 4)
                                if isSelected {
                                    Image(systemName: "checkmark.circle.fill")
                                        .font(.caption)
                                        .foregroundStyle(Color.kairoCobalt)
                                }
                            }
                            Text(demo.subtitle)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, minHeight: 62, alignment: .topLeading)
                        .background(
                            isSelected ? Color.kairoCobalt.opacity(0.10) : Color.kairoCanvas,
                            in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                                .stroke(isSelected ? Color.kairoCobalt : Color.kairoSeparator.opacity(0.45), lineWidth: isSelected ? 1.5 : 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func labeledField<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(.footnote.weight(.medium))
                .foregroundStyle(.secondary)
            content()
                .padding(.horizontal, 12)
                .padding(.vertical, 11)
                .background(Color.kairoCanvas, in: RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: KairoRadius.sm, style: .continuous)
                        .stroke(Color.kairoSeparator.opacity(0.5), lineWidth: 1)
                )
        }
    }

    private func submit() async {
        errorMessage = nil
        isSubmitting = true
        defer { isSubmitting = false }

        do {
            if mode == .login {
                try await appState.login(email: email, password: password)
            } else {
                try await appState.registerCompany(
                    companyName: companyName,
                    companyRut: rutCheck.formatted,
                    name: fullName,
                    email: email,
                    password: password
                )
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
