import ActivityKit
import KairoDomain
import SwiftUI
import WidgetKit

@main
struct KairoWidgetsBundle: WidgetBundle {
    var body: some Widget {
        KairoCashWidget()
        CromaAuditLiveActivity()
    }
}

// MARK: - 1. Home Screen & Lock Screen Widget ("Caja Disponible Kairo")

struct KairoCashEntry: TimelineEntry {
    let date: Date
    let snapshot: KairoTreasurySnapshot
}

struct KairoCashProvider: TimelineProvider {
    func placeholder(in context: Context) -> KairoCashEntry {
        KairoCashEntry(date: Date(), snapshot: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (KairoCashEntry) -> Void) {
        let snap = KairoSharedStore.loadSnapshot() ?? .placeholder
        completion(KairoCashEntry(date: Date(), snapshot: snap))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<KairoCashEntry>) -> Void) {
        let snap = KairoSharedStore.loadSnapshot() ?? .placeholder
        let entry = KairoCashEntry(date: Date(), snapshot: snap)
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }
}

struct KairoCashWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: KairoCashEntry

    private let cobalt = Color(red: 0.149, green: 0.337, blue: 0.851)

    private var cashDisplay: String {
        entry.snapshot.isBalanceHidden
            ? "••••••••"
            : CLPFormatter.formatCLP(entry.snapshot.availableCash)
    }

    var body: some View {
        switch family {
        case .accessoryInline:
            Label("Kairo \(cashDisplay)", systemImage: "building.columns.fill")
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Image(systemName: "building.columns.fill")
                    Text("Kairo · \(entry.snapshot.pendingExceptionsCount) pend.")
                        .font(.caption2.weight(.bold))
                }
                Text(cashDisplay)
                    .font(.headline.weight(.bold))
                    .monospacedDigit()
                Text("Conciliado \(entry.snapshot.autoReconcileRate)%")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            .widgetURL(URL(string: "kairo://home"))
        case .systemSmall:
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("Kairo")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(cobalt)
                    Spacer()
                    if entry.snapshot.pendingExceptionsCount > 0 {
                        Text("\(entry.snapshot.pendingExceptionsCount)")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.red, in: Capsule())
                    }
                }
                Spacer(minLength: 2)
                Text("Caja disponible")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Text(cashDisplay)
                    .font(.headline.weight(.bold))
                    .monospacedDigit()
                    .minimumScaleFactor(0.7)
                    .lineLimit(1)
                Text(entry.snapshot.companyName)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .widgetURL(URL(string: "kairo://home"))
            .containerBackground(.fill.tertiary, for: .widget)
        default:
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("KAIRO · \(entry.snapshot.companyName.uppercased())")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(cobalt)
                        Text(cashDisplay)
                            .font(.title2.weight(.bold))
                            .monospacedDigit()
                            .minimumScaleFactor(0.75)
                            .lineLimit(1)
                    }
                    Spacer()
                    Link(destination: URL(string: "kairo://rendiciones")!) {
                        Label("Rendir", systemImage: "camera.viewfinder")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(cobalt, in: Capsule())
                    }
                }

                Divider()

                HStack(spacing: 12) {
                    statBlock(title: "Pendientes", value: "\(entry.snapshot.pendingExceptionsCount)")
                    statBlock(title: "Conciliación", value: "\(entry.snapshot.autoReconcileRate)%")
                    statBlock(
                        title: "Bloqueado",
                        value: entry.snapshot.isBalanceHidden ? "•••" : CLPFormatter.formatCLP(entry.snapshot.blockedRiskTotal)
                    )
                }
            }
            .widgetURL(URL(string: "kairo://home"))
            .containerBackground(.fill.tertiary, for: .widget)
        }
    }

    private func statBlock(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(title)
                .font(.caption2)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.caption.weight(.bold))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.75)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct KairoCashWidget: Widget {
    let kind: String = "KairoCashWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: KairoCashProvider()) { entry in
            KairoCashWidgetView(entry: entry)
        }
        .configurationDisplayName("Caja Disponible Kairo")
        .description("Consulta tu saldo en CLP, alertas pendientes y accede en 1 toque a Rendiciones.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

// MARK: - 2. Dynamic Island & Lock Screen Live Activity (Escudo Croma KYB & Malla Societaria)

struct CromaAuditLiveActivity: Widget {
    private let cobalt = Color(red: 0.149, green: 0.337, blue: 0.851)

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CromaActivityAttributes.self) { context in
            // Lock Screen / StandBy Banner
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label(
                        context.attributes.jobKind == "CROMA_GRAPH" ? "Malla Societaria" : "Escudo Croma KYB",
                        systemImage: context.attributes.jobKind == "CROMA_GRAPH" ? "point.3.connected.trianglepath.dotted" : "shield.checkered"
                    )
                    .font(.caption.weight(.bold))
                    .foregroundStyle(cobalt)
                    Spacer()
                    if let risk = context.state.riskLevel {
                        Text(risk)
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(cobalt.opacity(0.15), in: Capsule())
                    }
                }

                Text(context.attributes.supplierName)
                    .font(.subheadline.weight(.bold))
                    .lineLimit(1)

                Text(context.state.stageLabel)
                    .font(.caption)
                    .foregroundStyle(.secondary)

                ProgressView(value: context.state.progress)
                    .tint(context.state.isFinished ? .green : cobalt)
            }
            .padding(14)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Croma", systemImage: "shield.checkered")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(cobalt)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if let score = context.state.riskScore {
                        Text("\(score)/100")
                            .font(.caption.weight(.bold))
                            .monospacedDigit()
                    } else {
                        Text("\(Int((context.state.progress * 100).rounded()))%")
                            .font(.caption.weight(.bold))
                            .monospacedDigit()
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(context.attributes.supplierName) · \(context.attributes.supplierRut)")
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                        Text(context.state.stageLabel)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        ProgressView(value: context.state.progress)
                            .tint(context.state.isFinished ? .green : cobalt)
                    }
                }
            } compactLeading: {
                Image(systemName: "shield.checkered")
                    .foregroundStyle(cobalt)
            } compactTrailing: {
                if context.state.isFinished {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                } else {
                    Text("\(Int((context.state.progress * 100).rounded()))%")
                        .font(.caption2.weight(.bold))
                        .monospacedDigit()
                }
            } minimal: {
                Image(systemName: "shield.checkered")
                    .foregroundStyle(cobalt)
            }
        }
    }
}
