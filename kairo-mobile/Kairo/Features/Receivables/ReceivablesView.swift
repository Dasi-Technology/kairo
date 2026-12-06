import Charts
import KairoDomain
import KairoNetworking
import SwiftUI
import UIKit

private struct AgingBarPoint: Identifiable {
    let id: String
    let label: String
    let amount: Int
    let color: Color
}

struct ReceivablesView: View {
    @Environment(AppState.self) private var appState
    @State private var viewModel = ReceivablesViewModel()

    @State private var isNewInvoicePresented = false
    @State private var isDunningExpanded = false
    @State private var promiseTarget: ArItemDTO?
    @State private var paymentTarget: ArItemDTO?

    let wrapInNavigationStack: Bool

    init(wrapInNavigationStack: Bool = true) {
        self.wrapInNavigationStack = wrapInNavigationStack
    }

    private var canEditAr: Bool {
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
        .sheet(isPresented: $isNewInvoicePresented) {
            NewArInvoiceSheet(appState: appState, viewModel: viewModel)
        }
        .sheet(item: $viewModel.activeCheckout) { checkout in
            PaykuCheckoutSheet(appState: appState, viewModel: viewModel, checkout: checkout)
        }
        .sheet(item: $viewModel.reminderPreview) { preview in
            ReminderPreviewSheet(appState: appState, payload: preview)
        }
        .sheet(item: $promiseTarget) { item in
            PromiseToPaySheet(appState: appState, viewModel: viewModel, item: item)
        }
        .sheet(item: $paymentTarget) { item in
            RegisterArPaymentSheet(appState: appState, viewModel: viewModel, item: item)
        }
        .task(id: appState.refreshVersion) {
            await viewModel.load(appState: appState)
        }
        .onChange(of: appState.lastPaykuReturnOrderId) { _, orderId in
            guard let orderId, !orderId.isEmpty else { return }
            Task {
                await viewModel.syncPayku(orderId: orderId, appState: appState)
                appState.lastPaykuReturnOrderId = nil
            }
        }
    }

    private var mainScroll: some View {
        ScrollView {
            VStack(spacing: KairoSpacing.md) {
                if let err = viewModel.errorMessage {
                    HStack(spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(Color.kairoCrimson)
                        Text(err)
                            .font(.footnote)
                            .foregroundStyle(Color.kairoCrimson)
                        Spacer()
                    }
                    .padding(12)
                    .background(Color.kairoCrimson.opacity(0.10), in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }

                if let summary = viewModel.summary {
                    kpiGrid(summary)
                    agingChartCard(summary.aging)
                } else if viewModel.isLoading {
                    VStack(spacing: 10) {
                        RoundedRectangle(cornerRadius: KairoRadius.md).fill(Color.kairoSurface).frame(height: 110)
                        RoundedRectangle(cornerRadius: KairoRadius.md).fill(Color.kairoSurface).frame(height: 160)
                    }
                    .kairoSkeleton(true)
                }

                if let plan = viewModel.dunningPlan, canEditAr {
                    smartDunningCard(plan)
                }

                // Filters + Search
                VStack(spacing: 10) {
                    Picker("Estado", selection: $viewModel.statusFilter) {
                        ForEach(ReceivablesViewModel.StatusFilter.allCases, id: \.self) { f in
                            Text(f.rawValue).tag(f)
                        }
                    }
                    .pickerStyle(.segmented)

                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(.secondary)
                        TextField("Cliente, RUT o folio", text: $viewModel.searchQuery)
                            .font(.subheadline)
                            .autocorrectionDisabled()
                        if viewModel.selectedAgingBucket != nil {
                            Button("Quitar tramo") {
                                viewModel.selectedAgingBucket = nil
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.kairoCobalt)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.sm))
                }

                if viewModel.filteredItems.isEmpty && !viewModel.isLoading {
                    KairoEmptyStateView(
                        title: "Sin facturas por cobrar",
                        systemImage: "arrow.down.left.circle",
                        description: "No hay documentos en cartera para los filtros seleccionados."
                    )
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(viewModel.filteredItems) { item in
                            arInvoiceCard(item)
                        }
                    }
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
        .navigationTitle("Cobranzas (AR)")
        .toolbar {
            if canEditAr {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isNewInvoicePresented = true
                    } label: {
                        Label("Nueva factura AR", systemImage: "plus")
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
                .axisBehavior(.verticalPreferred)

                ToolbarSpacer(.fixed, placement: .topBarTrailing)

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await viewModel.syncPayku(appState: appState) }
                    } label: {
                        Label("Verificar Payku", systemImage: "arrow.clockwise")
                    }
                    .disabled(viewModel.isSyncingPayku)
                }
                .axisBehavior(.verticalPreferred)
            }
        }
    }

    // MARK: - 4 KPI Cards

    private func kpiGrid(_ summary: ReceivablesSummaryDTO) -> some View {
        let cols = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]
        return LazyVGrid(columns: cols, spacing: 10) {
            arKpiTile(title: "Por cobrar", amount: summary.totalReceivable, accent: .kairoCobalt)
            arKpiTile(title: "Vencido", amount: summary.overdueTotal, accent: summary.overdueTotal > 0 ? .kairoCrimson : .kairoEmerald)
            arKpiTile(title: "Promesas pago", amount: summary.promisedTotal, accent: .kairoAmber)
            VStack(alignment: .leading, spacing: 4) {
                Text("DSO promedio")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Text("\(summary.dsoDays) días")
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.primary)
                    .monospacedDigit()
                Text("Cobrado: \(CLPFormatter.formatCLP(summary.collectedTotal))")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .monospacedDigit()
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        }
    }

    private func arKpiTile(title: String, amount: Int, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            CLPAmountText(amount: amount)
                .font(.headline.weight(.bold))
                .foregroundStyle(accent)
                .minimumScaleFactor(0.75)
                .lineLimit(1)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Interactive Swift Charts Aging Bars

    private func agingChartCard(_ aging: ArAgingDTO) -> some View {
        let points: [AgingBarPoint] = [
            AgingBarPoint(id: "CURRENT", label: "Al día", amount: aging.current, color: .kairoEmerald),
            AgingBarPoint(id: "1_30", label: "1–30 d", amount: aging.days1to30, color: .kairoCobalt),
            AgingBarPoint(id: "31_60", label: "31–60 d", amount: aging.days31to60, color: .kairoAmber),
            AgingBarPoint(id: "60_PLUS", label: "60+ d", amount: aging.days60plus, color: .kairoCrimson),
        ]

        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Antigüedad de cartera (Aging)")
                    .font(.subheadline.weight(.bold))
                Spacer()
                if viewModel.selectedAgingBucket != nil {
                    Button("Ver todos") {
                        viewModel.selectedAgingBucket = nil
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.kairoCobalt)
                }
            }

            Chart(points) { point in
                BarMark(
                    x: .value("Tramo", point.label),
                    y: .value("Monto", point.amount)
                )
                .foregroundStyle(
                    viewModel.selectedAgingBucket == nil || viewModel.selectedAgingBucket == point.id
                        ? point.color
                        : point.color.opacity(0.28)
                )
                .cornerRadius(6)
            }
            .chartYAxis(.hidden)
            .frame(height: 120)

            KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                ForEach(points) { point in
                    let active = viewModel.selectedAgingBucket == point.id
                    Button {
                        viewModel.selectedAgingBucket = active ? nil : point.id
                    } label: {
                        Text("\(point.label): \(CLPFormatter.formatCLP(point.amount))")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(active ? .white : point.color)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(active ? point.color : point.color.opacity(0.12), in: Capsule())
                            .monospacedDigit()
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }

    // MARK: - Smart Dunning (Anti-Papelón)

    private func smartDunningCard(_ plan: DunningPlanDTO) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Label("Cobranza Automática Inteligente", systemImage: "bolt.shield.fill")
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(Color.kairoCobalt)
                    Text("\(plan.eligibleCount) elegible(s) (\(CLPFormatter.formatCLP(plan.eligibleAmount))) · \(plan.pausedCount) pausada(s) anti-papelón")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                Spacer()
                Button {
                    withAnimation { isDunningExpanded.toggle() }
                } label: {
                    Image(systemName: isDunningExpanded ? "chevron.up" : "chevron.down")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glass)
            }

            if plan.pausedByNettingCount > 0 || plan.pausedByPromiseCount > 0 {
                KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                    if plan.pausedByNettingCount > 0 {
                        Label("\(plan.pausedByNettingCount) pausada(s) por Netting AP", systemImage: "pause.circle.fill")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Color.kairoAmber)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(Color.kairoAmber.opacity(0.14), in: Capsule())
                    }
                    if plan.pausedByPromiseCount > 0 {
                        Label("\(plan.pausedByPromiseCount) con promesa vigente", systemImage: "calendar.badge.clock")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Color.kairoEmerald)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(Color.kairoEmerald.opacity(0.12), in: Capsule())
                    }
                }
            }

            Toggle("Generar links de pago Payku automáticamente", isOn: $viewModel.autoGeneratePaykuInDunning)
                .font(.caption)

            Button {
                Task { await viewModel.runSmartDunning(appState: appState) }
            } label: {
                HStack {
                    if viewModel.isRunningDunning {
                        ProgressView().tint(.white)
                    } else {
                        Image(systemName: "paperplane.fill")
                    }
                    Text("Ejecutar cobranza (\(plan.eligibleCount))")
                        .font(.subheadline.weight(.semibold))
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .tint(.kairoCobalt)
            .disabled(viewModel.isRunningDunning || plan.eligibleCount == 0)

            if isDunningExpanded && !plan.candidates.isEmpty {
                Divider()
                ForEach(plan.candidates) { cand in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: cand.eligible ? "checkmark.circle.fill" : "pause.circle.fill")
                            .foregroundStyle(cand.eligible ? Color.kairoEmerald : Color.kairoAmber)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(cand.customerName) #\(cand.folio ?? "S/N")")
                                .font(.caption.weight(.semibold))
                            Text(cand.eligible ? cand.stageLabel : (cand.pauseExplanation ?? "Pausada automáticamente"))
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        CLPAmountText(amount: cand.remainingAmount)
                            .font(.caption.weight(.bold))
                    }
                }
            }

            if let result = viewModel.dunningResult, let dispatched = result.dispatched, !dispatched.isEmpty {
                Divider()
                Text("Última ejecución: \(result.summary.sentCount) mensaje(s) · \(result.summary.paykuLinksCreated) link(s) Payku")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.kairoEmerald)

                ForEach(dispatched) { item in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(item.customerName) #\(item.folio ?? "S/N")")
                                .font(.caption.weight(.semibold))
                            Text(item.stageLabel)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        ShareLink(item: item.message) {
                            Label("Enviar", systemImage: "square.and.arrow.up")
                                .font(.caption2.weight(.semibold))
                        }
                        .buttonStyle(.glass)
                    }
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous)
                .stroke(Color.kairoCobalt.opacity(0.22), lineWidth: 1)
        )
    }

    // MARK: - AR Invoice Card

    private func arInvoiceCard(_ item: ArItemDTO) -> some View {
        let isPaid = item.status == "PAID" || item.remainingAmount <= 0
        let pendingPayku = item.paykuPayments?.first(where: { $0.kind == "CHECKOUT" && $0.status == "PENDING" })

        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.counterparty.name)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(2)
                    Text("Fact. #\(item.folio ?? "S/N") · \(item.counterparty.rut)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 2) {
                    CLPAmountText(amount: isPaid ? item.totalAmount : item.remainingAmount)
                        .font(.subheadline.weight(.bold))
                    if item.paidAmount > 0 && !isPaid {
                        Text("Abonado \(CLPFormatter.formatCLP(item.paidAmount))")
                            .font(.caption2)
                            .foregroundStyle(Color.kairoEmerald)
                            .monospacedDigit()
                    }
                }
            }

            KairoFlowLayout(spacing: 6, lineSpacing: 6) {
                StatusBadge(status: item.status)

                if !isPaid && item.daysOverdue > 0 {
                    Text("\(item.daysOverdue)d vencida")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(Color.kairoCrimson)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.kairoCrimson.opacity(0.12), in: Capsule())
                        .monospacedDigit()
                }

                if let promised = item.promisedPayDate {
                    Label("Promesa \(CLPFormatter.formatDateCL(promised))", systemImage: "calendar.badge.clock")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Color.kairoAmber)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.kairoAmber.opacity(0.14), in: Capsule())
                }

                if item.reminderCount > 0 {
                    Text("\(item.reminderCount) recordatorio(s)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }

            if !isPaid && canEditAr {
                KairoFlowLayout(spacing: 8, lineSpacing: 8) {
                    Button {
                        if let existing = pendingPayku, let url = existing.paymentUrl {
                            viewModel.activeCheckout = ActivePaykuCheckout(
                                customerName: item.counterparty.name,
                                folio: item.folio ?? "S/N",
                                amount: existing.amount,
                                paymentId: existing.id,
                                orderId: existing.orderId,
                                paymentUrl: url,
                                reminderMessage: "Link de pago Payku para Factura #\(item.folio ?? "S/N") (\(CLPFormatter.formatCLP(existing.amount))):\n\(url)"
                            )
                        } else {
                            Task { await viewModel.generatePaykuCheckout(for: item, appState: appState) }
                        }
                    } label: {
                        if viewModel.paykuLoadingDocId == item.id {
                            ProgressView().controlSize(.small)
                        } else {
                            Label(
                                pendingPayku != nil ? "Ver link Payku" : "Cobrar Payku",
                                systemImage: "creditcard.fill"
                            )
                            .font(.caption.weight(.semibold))
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                    .disabled(viewModel.paykuLoadingDocId == item.id)

                    Button {
                        Task { await viewModel.sendReminder(for: item, appState: appState) }
                    } label: {
                        Label("Recordatorio", systemImage: "bell.badge")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)

                    Button {
                        promiseTarget = item
                    } label: {
                        Label("Promesa", systemImage: "calendar")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)

                    Button {
                        paymentTarget = item
                    } label: {
                        Label("Abono", systemImage: "dollarsign.circle")
                            .font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.glass)
                }
            }
        }
        .padding(12)
        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md, style: .continuous))
    }
}

// MARK: - Receivables Sheets

private struct PaykuCheckoutSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReceivablesViewModel
    let checkout: ActivePaykuCheckout

    @State private var isOpeningCheckout = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Link de cobro Payku") {
                    LabeledContent("Cliente", value: checkout.customerName)
                    LabeledContent("Factura", value: "#\(checkout.folio)")
                    LabeledContent("Orden", value: checkout.orderId)
                    LabeledContent("Monto") {
                        CLPAmountText(amount: checkout.amount)
                            .font(.headline.weight(.bold))
                            .foregroundStyle(Color.kairoCobalt)
                    }
                }

                Section("Acciones") {
                    Button {
                        Task { await openNativeCheckout() }
                    } label: {
                        HStack {
                            if isOpeningCheckout {
                                ProgressView()
                            } else {
                                Image(systemName: "safari.fill")
                            }
                            Text("Abrir Checkout Payku (Webpay / TEF)")
                                .fontWeight(.semibold)
                        }
                    }
                    .disabled(isOpeningCheckout)

                    Button {
                        UIPasteboard.general.string = checkout.paymentUrl
                        appState.showToast("URL de pago Payku copiada")
                    } label: {
                        Label("Copiar enlace de pago", systemImage: "doc.on.doc")
                    }

                    ShareLink(item: checkout.reminderMessage) {
                        Label("Compartir cobro por WhatsApp / Mail", systemImage: "square.and.arrow.up")
                    }

                    Button {
                        Task {
                            await viewModel.syncPayku(paymentId: checkout.paymentId, orderId: checkout.orderId, appState: appState)
                            dismiss()
                        }
                    } label: {
                        Label("Verificar pago ahora", systemImage: "arrow.clockwise")
                    }
                }
            }
            .navigationTitle("Cobro Payku")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }

    private func openNativeCheckout() async {
        guard let url = URL(string: checkout.paymentUrl) else { return }
        isOpeningCheckout = true
        let callbackURL = await WebAuthSessionService.shared.openCheckout(url: url, callbackScheme: "kairo")
        isOpeningCheckout = false

        // Always sync status after returning from Payku checkout
        let orderFromCallback = callbackURL.flatMap {
            URLComponents(url: $0, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "payku_order" })?.value
        }
        await viewModel.syncPayku(
            paymentId: checkout.paymentId,
            orderId: orderFromCallback ?? checkout.orderId,
            appState: appState
        )
        dismiss()
    }
}

private struct ReminderPreviewSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let payload: ReminderPreviewPayload

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 14) {
                Text("Mensaje de cobranza para \(payload.customerName)")
                    .font(.headline.weight(.bold))

                ScrollView {
                    Text(payload.message)
                        .font(.subheadline)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Color.kairoSurface, in: RoundedRectangle(cornerRadius: KairoRadius.md))
                }

                HStack(spacing: 10) {
                    Button {
                        UIPasteboard.general.string = payload.message
                        appState.showToast("Recordatorio copiado")
                    } label: {
                        Label("Copiar texto", systemImage: "doc.on.doc")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.glass)

                    ShareLink(item: payload.message) {
                        Label("Enviar", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
                }
            }
            .padding(KairoSpacing.md)
            .background(Color.kairoCanvas)
            .navigationTitle("Recordatorio generado")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
            }
        }
    }
}

private struct PromiseToPaySheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReceivablesViewModel
    let item: ArItemDTO

    @State private var promiseDate = Calendar.current.date(byAdding: .day, value: 7, to: Date()) ?? Date()
    @State private var notes = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("Factura \(item.counterparty.name) #\(item.folio ?? "S/N")") {
                    DatePicker("Fecha comprometida", selection: $promiseDate, displayedComponents: .date)
                    TextField("Notas de gestión (ej. Confirmado por gerente)", text: $notes)
                }
            }
            .navigationTitle("Promesa de pago")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Guardar") {
                        Task {
                            if await viewModel.recordPromise(for: item, date: promiseDate, notes: notes, appState: appState) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(viewModel.isBusy)
                }
            }
        }
    }
}

private struct RegisterArPaymentSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReceivablesViewModel
    let item: ArItemDTO

    @State private var amountText: String
    @State private var notes = ""

    init(appState: AppState, viewModel: ReceivablesViewModel, item: ArItemDTO) {
        self.appState = appState
        self.viewModel = viewModel
        self.item = item
        self._amountText = State(initialValue: String(item.remainingAmount))
    }

    private var amount: Int {
        Int(amountText.filter(\.isNumber)) ?? 0
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Saldo pendiente: \(CLPFormatter.formatCLP(item.remainingAmount))") {
                    TextField("Monto abonado CLP", text: $amountText)
                        .keyboardType(.numberPad)
                        .monospacedDigit()
                    TextField("Referencia / Nota (opcional)", text: $notes)
                }
            }
            .navigationTitle("Registrar abono AR")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Registrar") {
                        Task {
                            if await viewModel.registerPayment(for: item, amount: amount, notes: notes, appState: appState) {
                                dismiss()
                            }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(amount <= 0 || viewModel.isBusy)
                }
            }
        }
    }
}

private struct NewArInvoiceSheet: View {
    @Environment(\.dismiss) private var dismiss

    let appState: AppState
    let viewModel: ReceivablesViewModel

    @State private var rut = ""
    @State private var customerName = ""
    @State private var contactEmail = ""
    @State private var folio = ""
    @State private var totalText = ""
    @State private var dueDate = Calendar.current.date(byAdding: .day, value: 30, to: Date()) ?? Date()

    private var rutCheck: RutValidationResult {
        ChileanRut.validateMod11(rut)
    }

    private var totalAmount: Int {
        Int(totalText.filter(\.isNumber)) ?? 0
    }

    private var canSubmit: Bool {
        rutCheck.valid && !customerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && totalAmount > 0 && !viewModel.isBusy
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Cliente") {
                    VStack(alignment: .leading, spacing: 4) {
                        TextField("RUT Cliente (ej. 76.543.210-K)", text: $rut)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.characters)
                        if !rut.isEmpty {
                            Text(rutCheck.valid ? "RUT válido: \(rutCheck.formatted)" : (rutCheck.reason ?? "RUT inválido"))
                                .font(.caption2)
                                .foregroundStyle(rutCheck.valid ? Color.kairoEmerald : Color.kairoCrimson)
                        }
                    }
                    TextField("Razón social cliente", text: $customerName)
                    TextField("Correo cobranza (opcional)", text: $contactEmail)
                        .keyboardType(.emailAddress)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                }

                Section("Factura de venta") {
                    TextField("Folio (ej. 1045)", text: $folio)
                        .keyboardType(.numberPad)
                    TextField("Monto total CLP", text: $totalText)
                        .keyboardType(.numberPad)
                        .monospacedDigit()
                    DatePicker("Vencimiento", selection: $dueDate, displayedComponents: .date)
                }
            }
            .navigationTitle("Nueva factura de venta")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Emitir") {
                        Task {
                            let ok = await viewModel.createInvoice(
                                rut: rut,
                                customerName: customerName,
                                contactEmail: contactEmail,
                                folio: folio,
                                totalAmount: totalAmount,
                                dueDate: dueDate,
                                appState: appState
                            )
                            if ok { dismiss() }
                        }
                    }
                    .fontWeight(.semibold)
                    .disabled(!canSubmit)
                }
            }
        }
    }
}
