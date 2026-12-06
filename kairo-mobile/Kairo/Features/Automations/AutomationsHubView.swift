import KairoDomain
import KairoNetworking
import SwiftUI

struct AutomationsHubView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel = AutomationsViewModel()

    @State private var editingRule: AutomationShortcutDTO?
    @State private var isCreatingNew = false
    @State private var presentedTrace: RunExecutionResultDTO?

    let wrapInNavigationStack: Bool

    init(wrapInNavigationStack: Bool = true) {
        self.wrapInNavigationStack = wrapInNavigationStack
    }

    private var canEditAutomations: Bool {
        appState.user?.role != .submitter
    }

    var body: some View {
        Group {
            if wrapInNavigationStack {
                NavigationStack {
                    mainScroll
                }
            } else {
                mainScroll
            }
        }
        .sheet(isPresented: $isCreatingNew) {
            ShortcutFlowEditorSheet(appState: appState, viewModel: viewModel, existingRule: nil)
        }
        .sheet(item: $editingRule) { rule in
            ShortcutFlowEditorSheet(appState: appState, viewModel: viewModel, existingRule: rule)
        }
        .sheet(item: $presentedTrace) { trace in
            NavigationStack {
                StepTraceTrayView(result: trace)
                    .navigationTitle("Traza de ejecución")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cerrar") { presentedTrace = nil }
                        }
                    }
            }
        }
        .task(id: appState.refreshVersion) {
            await viewModel.load(appState: appState)
        }
    }

    private var mainScroll: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                Picker("Vista", selection: $viewModel.activeTab) {
                    ForEach(AutomationsViewModel.SubTab.allCases, id: \.self) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .pickerStyle(.segmented)

                switch viewModel.activeTab {
                case .shortcuts:
                    shortcutsSection
                case .gallery:
                    gallerySection
                case .history:
                    historySection
                }
            }
            .padding(KairoSpacing.md)
            .frame(maxWidth: .infinity)
        }
        .background(Color.kairoCanvas)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .refreshable {
            await viewModel.load(appState: appState)
        }
        .navigationTitle("Automatizaciones")
        .toolbar {
            if canEditAutomations {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isCreatingNew = true
                    } label: {
                        Label("Nuevo atajo", systemImage: "plus")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }

    // MARK: - Tab 1: Mis Atajos

    private var shortcutsSection: some View {
        Group {
            if viewModel.isLoading && viewModel.rules.isEmpty {
                VStack(spacing: 10) {
                    ForEach(0..<3, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: KairoRadius.md)
                            .fill(Color.kairoSurface)
                            .frame(height: 110)
                    }
                }
                .kairoSkeleton(true)
            } else if viewModel.rules.isEmpty {
                KairoEmptyStateView(
                    title: "Sin atajos configurados",
                    systemImage: "bolt.slash",
                    description: "Crea un flujo visual Cuando → Si → Entonces o instala una plantilla desde la Galería."
                )
            } else {
                LazyVStack(spacing: 12) {
                    ForEach(viewModel.rules) { rule in
                        shortcutCard(rule)
                    }
                }
            }
        }
    }

    private func shortcutCard(_ rule: AutomationShortcutDTO) -> some View {
        let tint = colorForShortcut(rule.color)
        let isRunning = viewModel.runningRuleId == rule.id

        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: rule.icon.sfSymbol)
                    .font(.title3)
                    .foregroundStyle(.white)
                    .frame(width: 38, height: 38)
                    .background(tint.gradient, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                VStack(alignment: .leading, spacing: 3) {
                    Text(rule.name)
                        .font(.subheadline.weight(.bold))
                    if let desc = rule.description, !desc.isEmpty {
                        Text(desc)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 4)

                if canEditAutomations {
                    Toggle("", isOn: Binding(
                        get: { rule.enabled },
                        set: { _ in Task { await viewModel.toggleEnabled(rule, appState: appState) } }
                    ))
                    .labelsHidden()
                }
            }

            // Visual flow summary chips (Cuando → Si → Entonces)
            KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                Label("Cuando: \(rule.triggerType.shortLabel)", systemImage: "bolt.fill")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(tint)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(tint.opacity(0.12), in: Capsule())

                if !rule.conditions.isEmpty {
                    Label("\(rule.conditions.count) filtro(s)", systemImage: "line.3.horizontal.decrease")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.kairoCanvas, in: Capsule())
                }

                Label("\(rule.actions.count) acción(es)", systemImage: "play.fill")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color.kairoEmerald)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.kairoEmerald.opacity(0.12), in: Capsule())
            }

            if let summary = rule.lastRunSummary {
                Text("Última ejecución (\(rule.runCount)×): \(summary)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }

            if canEditAutomations {
                KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                    Button {
                        Task {
                            if let trace = await viewModel.runRule(rule, dryRun: true, appState: appState) {
                                presentedTrace = trace
                            }
                        }
                    } label: {
                        if isRunning {
                            ProgressView().controlSize(.small)
                        } else {
                            Label("Probar", systemImage: "flask")
                                .font(.caption.weight(.semibold))
                        }
                    }
                    .buttonStyle(.glass)
                    .disabled(isRunning)

                    Button {
                        Task {
                            if let trace = await viewModel.runRule(rule, dryRun: false, appState: appState) {
                                presentedTrace = trace
                            }
                        }
                    } label: {
                        Label("Ejecutar", systemImage: "play.fill")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glassProminent)
                    .tint(tint)
                    .disabled(isRunning)

                    Button {
                        editingRule = rule
                    } label: {
                        Label("Editar", systemImage: "slider.horizontal.3")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)

                    Button(role: .destructive) {
                        Task { await viewModel.deleteRule(rule, appState: appState) }
                    } label: {
                        Image(systemName: "trash")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                    .accessibilityLabel("Eliminar atajo \(rule.name)")
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Tab 2: Galería

    private var gallerySection: some View {
        LazyVStack(spacing: 12) {
            ForEach(AutomationsViewModel.templates) { preset in
                let tint = colorForShortcut(preset.color)
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 10) {
                        Image(systemName: preset.icon.sfSymbol)
                            .font(.title3)
                            .foregroundStyle(.white)
                            .frame(width: 38, height: 38)
                            .background(tint.gradient, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                        VStack(alignment: .leading, spacing: 2) {
                            Text(preset.name)
                                .font(.subheadline.weight(.bold))
                            Text(preset.description)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                    }

                    if canEditAutomations {
                        Button {
                            Task { await viewModel.installTemplate(preset, appState: appState) }
                        } label: {
                            Label("Instalar atajo", systemImage: "plus.circle.fill")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.glassProminent)
                        .tint(tint)
                        .disabled(viewModel.isBusy)
                    }
                }
                .padding(12)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
            }
        }
    }

    // MARK: - Tab 3: Historial

    private var historySection: some View {
        Group {
            if viewModel.recentRuns.isEmpty {
                KairoEmptyStateView(
                    title: "Sin ejecuciones recientes",
                    systemImage: "clock",
                    description: "Ejecuta un atajo para registrar su historial de auditoría."
                )
            } else {
                LazyVStack(spacing: 8) {
                    ForEach(viewModel.recentRuns) { run in
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(run.type.replacingOccurrences(of: "SHORTCUT:", with: ""))
                                    .font(.caption.weight(.bold))
                                Text("\(run.createdBy ?? "Sistema") · \(CLPFormatter.formatDateCL(run.createdAt))")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            StatusBadge(status: run.status)
                        }
                        .padding(10)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                    }
                }
            }
        }
    }

    private func colorForShortcut(_ c: ShortcutColor) -> Color {
        switch c {
        case .blue: return .kairoCobalt
        case .emerald: return .kairoEmerald
        case .amber: return .kairoAmber
        case .rose: return .kairoCrimson
        case .cyan: return .cyan
        case .slate: return .secondary
        }
    }
}

// MARK: - Visual `Cuando → Si → Entonces` Editor + Live Duo `StepTraceTray`

struct ShortcutFlowEditorSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    let appState: AppState
    let viewModel: AutomationsViewModel
    let existingRule: AutomationShortcutDTO?

    @State private var name: String
    @State private var description: String
    @State private var icon: ShortcutIcon
    @State private var color: ShortcutColor
    @State private var enabled: Bool
    @State private var triggerType: AutomationTriggerType
    @State private var conditions: [AutomationConditionBlockDTO]
    @State private var actions: [AutomationActionBlockDTO]

    @State private var dryRunResult: RunExecutionResultDTO?
    @State private var isCompactTracePresented = false

    init(appState: AppState, viewModel: AutomationsViewModel, existingRule: AutomationShortcutDTO?) {
        self.appState = appState
        self.viewModel = viewModel
        self.existingRule = existingRule
        self._name = State(initialValue: existingRule?.name ?? "")
        self._description = State(initialValue: existingRule?.description ?? "")
        self._icon = State(initialValue: existingRule?.icon ?? .zap)
        self._color = State(initialValue: existingRule?.color ?? .blue)
        self._enabled = State(initialValue: existingRule?.enabled ?? true)
        self._triggerType = State(initialValue: existingRule?.triggerType ?? .arInvoiceDue)
        self._conditions = State(initialValue: existingRule?.conditions ?? [])
        self._actions = State(initialValue: existingRule?.actions ?? [AutomationActionBlockDTO(type: .createAuditAlert)])
    }

    var body: some View {
        NavigationStack {
            DuoSplitContainer(
                splitRatio: 0.46,
                isCompactSecondaryPresented: $isCompactTracePresented
            ) {
                editorForm
            } secondary: {
                if let dryRunResult {
                    StepTraceTrayView(result: dryRunResult)
                } else {
                    KairoEmptyStateView(
                        title: "Traza en vivo (Dry Run)",
                        systemImage: "flask",
                        description: "Guarda y ejecuta una prueba en seco para inspeccionar cada paso Cuando → Si → Entonces sin modificar datos."
                    )
                    .background(Color.kairoCanvas)
                }
            }
            .navigationTitle(existingRule == nil ? "Nuevo atajo" : "Editar atajo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                if let rule = existingRule {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            Task {
                                if let res = await viewModel.runRule(rule, dryRun: true, appState: appState) {
                                    dryRunResult = res
                                    if horizontalSizeClass != .regular {
                                        isCompactTracePresented = true
                                    }
                                }
                            }
                        } label: {
                            Label("Probar", systemImage: "flask")
                        }
                    }
                    .axisBehavior(.verticalPreferred)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        Task { await save() }
                    }
                    .fontWeight(.semibold)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || actions.isEmpty || viewModel.isBusy)
                }
            }
        }
    }

    private var editorForm: some View {
        Form {
            Section("Identidad") {
                TextField("Nombre del atajo", text: $name)
                TextField("Descripción breve", text: $description)
                Picker("Ícono", selection: $icon) {
                    ForEach(ShortcutIcon.allCases, id: \.self) { ic in
                        Label(ic.rawValue, systemImage: ic.sfSymbol).tag(ic)
                    }
                }
                Picker("Color", selection: $color) {
                    ForEach(ShortcutColor.allCases, id: \.self) { c in
                        Text(c.rawValue.capitalized).tag(c)
                    }
                }
                Toggle("Atajo activo", isOn: $enabled)
            }

            Section("1. Cuando (Disparador)") {
                Picker("Evento", selection: $triggerType) {
                    ForEach(AutomationTriggerType.allCases, id: \.self) { t in
                        Text(t.label).tag(t)
                    }
                }
            }

            Section("2. Si (Condiciones · \(conditions.count))") {
                ForEach(conditions) { cond in
                    HStack {
                        Label(cond.type.shortLabel, systemImage: "line.3.horizontal.decrease.circle")
                            .font(.subheadline)
                        Spacer()
                        Button(role: .destructive) {
                            conditions.removeAll { $0.id == cond.id }
                        } label: {
                            Image(systemName: "minus.circle.fill")
                                .foregroundStyle(Color.kairoCrimson)
                        }
                        .buttonStyle(.plain)
                    }
                }

                Menu {
                    ForEach(AutomationConditionType.allCases, id: \.self) { type in
                        Button(type.shortLabel) {
                            conditions.append(AutomationConditionBlockDTO(type: type))
                        }
                    }
                } label: {
                    Label("Agregar condición", systemImage: "plus.circle")
                }
            }

            Section("3. Entonces (Acciones · \(actions.count))") {
                ForEach(actions) { act in
                    HStack {
                        Label(act.type.shortLabel, systemImage: "play.circle.fill")
                            .font(.subheadline)
                            .foregroundStyle(Color.kairoCobalt)
                        Spacer()
                        Button(role: .destructive) {
                            actions.removeAll { $0.id == act.id }
                        } label: {
                            Image(systemName: "minus.circle.fill")
                                .foregroundStyle(Color.kairoCrimson)
                        }
                        .buttonStyle(.plain)
                    }
                }

                Menu {
                    ForEach(AutomationActionType.allCases, id: \.self) { type in
                        Button(type.shortLabel) {
                            actions.append(AutomationActionBlockDTO(type: type))
                        }
                    }
                } label: {
                    Label("Agregar acción", systemImage: "plus.circle")
                }
            }
        }
    }

    private func save() async {
        let body = SaveAutomationRuleBody(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            description: description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : description,
            icon: icon,
            color: color,
            enabled: enabled,
            triggerType: triggerType,
            triggerConfig: [:],
            conditions: conditions,
            actions: actions
        )
        if await viewModel.saveRule(existingId: existingRule?.id, body: body, appState: appState) != nil {
            dismiss()
        }
    }
}

struct StepTraceTrayView: View {
    let result: RunExecutionResultDTO

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(result.ruleName)
                        .font(.headline.weight(.bold))
                    Text(result.summary)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 12) {
                        Label("\(result.matchedCount) elemento(s)", systemImage: "checkmark.circle")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.kairoCobalt)
                        if result.totalAmount > 0 {
                            CLPAmountText(amount: result.totalAmount)
                                .font(.caption.weight(.bold))
                        }
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md))

                ForEach(result.steps) { step in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("\(step.kind) · \(step.title)")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(Color.kairoCobalt)
                            Spacer()
                            Text("\(step.countBefore) → \(step.countAfter)")
                                .font(.caption2.weight(.bold))
                                .monospacedDigit()
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.kairoCanvas, in: Capsule())
                        }
                        Text(step.summary)
                            .font(.caption)
                            .foregroundStyle(.secondary)

                        if let items = step.items, !items.isEmpty {
                            ForEach(items.prefix(5)) { item in
                                HStack {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(item.label)
                                            .font(.caption2.weight(.semibold))
                                        Text(item.detail)
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    if let amt = item.amount {
                                        CLPAmountText(amount: amt)
                                            .font(.caption2.weight(.bold))
                                    }
                                }
                                .padding(.top, 2)
                            }
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }
            }
            .padding(KairoSpacing.md)
        }
        .background(Color.kairoCanvas)
    }
}

