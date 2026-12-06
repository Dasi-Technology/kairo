import KairoDomain
import KairoNetworking
import SwiftUI

struct SettingsView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel = SettingsViewModel()

    @State private var isNewUserPresented = false

    let wrapInNavigationStack: Bool

    init(wrapInNavigationStack: Bool = true) {
        self.wrapInNavigationStack = wrapInNavigationStack
    }

    private var isAdmin: Bool {
        appState.user?.role == .admin
    }

    var body: some View {
        Group {
            if wrapInNavigationStack {
                NavigationStack {
                    settingsBody
                }
            } else {
                settingsBody
            }
        }
        .sheet(isPresented: $isNewUserPresented) {
            NewTeamUserSheet(appState: appState, viewModel: viewModel)
        }
        .task(id: appState.refreshVersion) {
            await viewModel.load(appState: appState)
        }
        .task(id: viewModel.activeTab) {
            if viewModel.activeTab == .whatsapp {
                await viewModel.pollWhatsApp(appState: appState)
            }
        }
    }

    private var settingsBody: some View {
        VStack(spacing: 0) {
            Picker("Sección", selection: $viewModel.activeTab) {
                ForEach(SettingsViewModel.SubTab.allCases, id: \.self) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, KairoSpacing.md)
            .padding(.vertical, 10)
            .background(Color.kairoCanvas)

            switch viewModel.activeTab {
            case .company:
                companyForm
            case .whatsapp:
                whatsappSection
            case .team:
                teamSection
            }
        }
        .background(Color.kairoCanvas)
        .navigationTitle("Configuración")
        .toolbar {
            if viewModel.activeTab == .company && isAdmin {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await viewModel.saveSettings(appState: appState) }
                    } label: {
                        if viewModel.isSaving {
                            ProgressView()
                        } else {
                            Label("Guardar", systemImage: "checkmark")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                    .disabled(viewModel.isSaving)
                }
                .axisBehavior(.verticalPreferred)
            }

            if viewModel.activeTab == .team && isAdmin {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isNewUserPresented = true
                    } label: {
                        Label("Agregar", systemImage: "person.badge.plus")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }

    // MARK: - Tab 1: Company & Policies

    private var companyForm: some View {
        Form {
            Section("Identidad de la empresa") {
                TextField("Razón social", text: $viewModel.legalName)
                    .disabled(!isAdmin)
                TextField("RUT Empresa", text: $viewModel.rut)
                    .disabled(!isAdmin)
            }

            Section("Políticas de control y cumplimiento") {
                HStack {
                    Text("Umbral Orden de Compra (CLP)")
                        .font(.subheadline)
                    Spacer()
                    TextField("2500000", text: $viewModel.ocThresholdText)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .monospacedDigit()
                        .disabled(!isAdmin)
                }

                HStack {
                    Text("Tope automático Alimentación")
                        .font(.subheadline)
                    Spacer()
                    TextField("35000", text: $viewModel.foodPolicyLimitText)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .monospacedDigit()
                        .disabled(!isAdmin)
                }

                Toggle("Segregación de funciones (SoD)", isOn: $viewModel.enforceSegregation)
                    .disabled(!isAdmin)
            }

            Section("Nómina bancaria predeterminada") {
                Picker("Banco", selection: $viewModel.defaultPayrollBank) {
                    Text("BancoEstado").tag("banco_estado")
                    Text("Banco de Chile CSV").tag("banco_chile")
                    Text("Banco de Chile TXT").tag("banco_chile_txt")
                    Text("Santander").tag("santander")
                    Text("BCI").tag("bci")
                }
                .disabled(!isAdmin)

                TextField("Cuenta de cargo", text: $viewModel.payerAccountNumber)
                    .monospacedDigit()
                    .disabled(!isAdmin)

                Picker("Separador CSV", selection: $viewModel.payrollDelimiter) {
                    Text("Punto y coma (;)").tag(";")
                    Text("Coma (,)").tag(",")
                }
                .disabled(!isAdmin)

                Picker("Formato RUT", selection: $viewModel.payrollRutFormat) {
                    Text("Sin formato").tag("clean")
                    Text("Con puntos y guión").tag("formatted")
                }
                .disabled(!isAdmin)
            }

            Section("Privacidad en este dispositivo") {
                Toggle(
                    "Pedir \(BiometricAuthService.biometryLabel()) para revelar saldo",
                    isOn: Binding(
                        get: { appState.requireBiometricsForBalance },
                        set: { appState.requireBiometricsForBalance = $0 }
                    )
                )
            }
        }
    }

    // MARK: - Tab 2: WhatsApp Live QR Linker (2.5s polling)

    private var whatsappSection: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                let status = viewModel.waSession?.status ?? "DISCONNECTED"
                let isConnected = status == "CONNECTED"

                VStack(spacing: 12) {
                    HStack {
                        Label("Bot WhatsApp Kairo", systemImage: "message.badge.filled.fill")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(isConnected ? Color.kairoEmerald : Color.kairoCobalt)
                        Spacer()
                        Text(status)
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(isConnected ? Color.kairoEmerald : Color.kairoAmber)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background((isConnected ? Color.kairoEmerald : Color.kairoAmber).opacity(0.14), in: Capsule())
                    }

                    if isConnected {
                        VStack(spacing: 4) {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.largeTitle)
                                .foregroundStyle(Color.kairoEmerald)
                            Text(viewModel.waSession?.accountName ?? "Cuenta vinculada")
                                .font(.subheadline.weight(.bold))
                            if let phone = viewModel.waSession?.phoneNumber {
                                Text("+\(phone)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                            }
                        }
                        .padding(.vertical, 8)
                    } else if let qrImage = viewModel.qrImage {
                        VStack(spacing: 8) {
                            Text("Escanea este QR desde WhatsApp → Dispositivos vinculados")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                            Image(uiImage: qrImage)
                                .interpolation(.none)
                                .resizable()
                                .scaledToFit()
                                .frame(width: 220, height: 220)
                                .padding(12)
                                .background(Color.white, in: RoundedRectangle(cornerRadius: KairoRadius.md))
                        }
                    } else {
                        Text("Esperando al worker local de WhatsApp (`npm run whatsapp`). La vista se actualiza cada 2,5 s automáticamente.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                            .padding(.vertical, 12)
                    }

                    KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                        if isConnected {
                            Button(role: .destructive) {
                                Task { await viewModel.sendWhatsAppAction("DISCONNECT", appState: appState) }
                            } label: {
                                Label("Desvincular", systemImage: "xmark.circle")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.glass)
                        }

                        Button {
                            Task { await viewModel.sendWhatsAppAction("CLEAR_LOGS", appState: appState) }
                        } label: {
                            Label("Limpiar registros", systemImage: "trash")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glass)
                    }
                }
                .padding(KairoSpacing.md)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))

                if let logs = viewModel.waSession?.logs, !logs.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Registro en vivo (\(logs.count))")
                            .font(.subheadline.weight(.bold))
                        ForEach(Array(logs.prefix(20).enumerated()), id: \.offset) { _, entry in
                            HStack(alignment: .top, spacing: 8) {
                                Text(entry.time)
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                                    .monospacedDigit()
                                Text(entry.message)
                                    .font(.caption)
                                    .foregroundStyle(entry.level == "error" ? Color.kairoCrimson : .primary)
                            }
                        }
                    }
                    .padding(KairoSpacing.md)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
                }
            }
            .padding(KairoSpacing.md)
        }
    }

    // MARK: - Tab 3: Team RBAC

    private var teamSection: some View {
        List {
            ForEach(viewModel.users) { member in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(member.name)
                                .font(.subheadline.weight(.semibold))
                            Text(member.email)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            if let rut = member.rut {
                                Text("RUT \(rut)")
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                                    .monospacedDigit()
                            }
                        }
                        Spacer()
                        RolePill(role: member.role)
                    }

                    if isAdmin && member.id != appState.user?.id {
                        HStack {
                            Menu {
                                ForEach(UserRole.allCases, id: \.self) { role in
                                    Button(role.displayLabel) {
                                        Task { await viewModel.updateUser(member, role: role, appState: appState) }
                                    }
                                }
                            } label: {
                                Label("Cambiar rol", systemImage: "person.badge.key")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.glass)

                            Spacer()

                            Button {
                                Task { await viewModel.updateUser(member, active: !member.active, appState: appState) }
                            } label: {
                                Text(member.active ? "Desactivar" : "Reactivar")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(member.active ? Color.kairoCrimson : Color.kairoEmerald)
                            }
                            .buttonStyle(.glass)
                        }
                    }
                }
                .padding(.vertical, 3)
            }
        }
    }
}

// MARK: - New Team User Sheet

private struct NewTeamUserSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: SettingsViewModel

    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var rut = ""
    @State private var role: UserRole = .submitter

    private var rutCheck: RutValidationResult? {
        let trimmed = rut.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return ChileanRut.validateMod11(trimmed)
    }

    private var canSubmit: Bool {
        !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && email.contains("@")
            && password.count >= 6
            && (rutCheck?.valid ?? true)
            && !viewModel.isSaving
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Nuevo integrante") {
                    TextField("Nombre completo", text: $name)
                    TextField("Correo corporativo", text: $email)
                        .keyboardType(.emailAddress)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                    SecureField("Contraseña (mín. 6 caracteres)", text: $password)

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("RUT personal (opcional)", text: $rut)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.characters)
                        if let check = rutCheck {
                            Text(check.valid ? "RUT válido: \(check.formatted)" : (check.reason ?? "RUT inválido"))
                                .font(.caption2)
                                .foregroundStyle(check.valid ? Color.kairoEmerald : Color.kairoCrimson)
                        }
                    }

                    Picker("Rol RBAC", selection: $role) {
                        ForEach(UserRole.allCases, id: \.self) { r in
                            Text(r.displayLabel).tag(r)
                        }
                    }
                }
            }
            .navigationTitle("Agregar miembro")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Crear") {
                        Task {
                            if await viewModel.createUser(
                                name: name, email: email, password: password, role: role, rut: rut, appState: appState
                            ) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(!canSubmit)
                }
            }
        }
    }
}
