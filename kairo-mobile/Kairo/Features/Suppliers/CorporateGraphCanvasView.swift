import KairoDomain
import KairoNetworking
import SwiftUI

/// Interactive pan/zoom Corporate Ownership Graph ("Malla Societaria") built with SwiftUI Canvas
/// and `ReservedRegionsReader` to stay clear of iPhone Duo's physical fold crease.
struct CorporateGraphCanvasView: View {
    @Environment(\.dismiss) private var dismiss

    let graph: CorporateGraphResultDTO
    let onRefresh: () -> Void

    @State private var scale: CGFloat = 1.0
    @State private var lastScale: CGFloat = 1.0
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero
    @State private var selectedNode: CorporateGraphNodeDTO?
    @State private var safariURL: URL?

    var body: some View {
        NavigationStack {
            ReservedRegionsReader { size, regions in
                let positions = computeNodePositions(canvasSize: size, divisionFrames: regions.divisionFrames)

                ZStack {
                    Color.kairoCanvas.ignoresSafeArea()

                    // Edges layer via SwiftUI Canvas
                    Canvas { context, _ in
                        for edge in graph.edges {
                            guard let fromPt = positions[edge.from], let toPt = positions[edge.to] else { continue }
                            var path = Path()
                            path.move(to: fromPt)
                            path.addLine(to: toPt)
                            context.stroke(
                                path,
                                with: .color(Color.secondary.opacity(0.45)),
                                style: StrokeStyle(lineWidth: 1.6, dash: [5, 4])
                            )
                        }
                    }
                    .scaleEffect(scale)
                    .offset(offset)

                    // Interactive Node Chips layer
                    ForEach(graph.nodes) { node in
                        if let pos = positions[node.id] {
                            graphNodeBubble(node)
                                .position(pos)
                                .scaleEffect(scale)
                                .offset(offset)
                        }
                    }

                    // Bottom-right Zoom & Reset Liquid Glass HUD
                    VStack {
                        Spacer()
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(graph.nodes.count) entidades · \(graph.edges.count) vínculos")
                                    .font(.caption.weight(.bold))
                                Text("Toca un nodo para ver detalle SII / CMF")
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .glassEffect(.regular, in: .capsule)

                            Spacer()

                            GlassEffectContainer(spacing: 8) {
                                HStack(spacing: 8) {
                                    Button {
                                        withAnimation(.spring(duration: 0.25)) {
                                            scale = min(2.4, scale + 0.25)
                                            lastScale = scale
                                        }
                                    } label: {
                                        Image(systemName: "plus.magnifyingglass")
                                    }
                                    .buttonStyle(.glass)
                                    .accessibilityLabel("Acercar malla")

                                    Button {
                                        withAnimation(.spring(duration: 0.25)) {
                                            scale = max(0.55, scale - 0.25)
                                            lastScale = scale
                                        }
                                    } label: {
                                        Image(systemName: "minus.magnifyingglass")
                                    }
                                    .buttonStyle(.glass)
                                    .accessibilityLabel("Alejar malla")

                                    Button {
                                        withAnimation(.spring(duration: 0.25)) {
                                            scale = 1.0
                                            lastScale = 1.0
                                            offset = .zero
                                            lastOffset = .zero
                                        }
                                    } label: {
                                        Image(systemName: "arrow.counterclockwise")
                                    }
                                    .buttonStyle(.glass)
                                    .accessibilityLabel("Centrar malla")
                                }
                            }
                        }
                        .padding(KairoSpacing.md)
                    }
                }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture()
                        .onChanged { value in
                            offset = CGSize(
                                width: lastOffset.width + value.translation.width,
                                height: lastOffset.height + value.translation.height
                            )
                        }
                        .onEnded { _ in
                            lastOffset = offset
                        }
                )
                .simultaneousGesture(
                    MagnifyGesture()
                        .onChanged { value in
                            scale = min(2.6, max(0.5, lastScale * value.magnification))
                        }
                        .onEnded { _ in
                            lastScale = scale
                        }
                )
            }
            .navigationTitle("Malla Societaria")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        onRefresh()
                    } label: {
                        Label("Re-explorar", systemImage: "arrow.clockwise")
                    }
                }
                .axisBehavior(.verticalPreferred)
            }
            .sheet(item: $selectedNode) { node in
                nodeDetailSheet(node)
                    .presentationDetents([.medium])
            }
            .sheet(item: $safariURL) { url in
                SafariViewerSheet(url: url)
            }
        }
    }

    private func graphNodeBubble(_ node: CorporateGraphNodeDTO) -> some View {
        let isRoot = node.depth == 0
        let riskColor: Color = {
            switch (node.riskLevel ?? "").uppercased() {
            case "HIGH": return .kairoCrimson
            case "MEDIUM": return .kairoAmber
            case "LOW": return .kairoEmerald
            default: return isRoot ? .kairoCobalt : .secondary
            }
        }()

        return Button {
            selectedNode = node
        } label: {
            VStack(spacing: 3) {
                HStack(spacing: 4) {
                    Image(systemName: node.type.uppercased().contains("PERSON") ? "person.fill" : "building.2.fill")
                        .font(.caption2)
                        .foregroundStyle(isRoot ? .white : riskColor)
                    Text(node.name)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(isRoot ? .white : .primary)
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                }

                if let rut = node.rut, !rut.isEmpty {
                    Text(rut)
                        .font(.caption2)
                        .foregroundStyle(isRoot ? .white.opacity(0.85) : .secondary)
                        .monospacedDigit()
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .frame(maxWidth: 145)
            .background(
                isRoot ? Color.kairoCobalt : Color.kairoSurface,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(riskColor, lineWidth: isRoot ? 2.2 : 1.5)
            )
            .shadow(color: .black.opacity(0.10), radius: 4, y: 2)
        }
        .buttonStyle(.plain)
    }

    private func nodeDetailSheet(_ node: CorporateGraphNodeDTO) -> some View {
        NavigationStack {
            List {
                Section("Entidad relacionada") {
                    LabeledContent("Nombre", value: node.name)
                    if let rut = node.rut {
                        LabeledContent("RUT", value: rut)
                    }
                    LabeledContent("Tipo", value: node.type)
                    LabeledContent("Nivel", value: node.depth == 0 ? "Empresa raíz" : "Nivel \(node.depth)")
                    if let risk = node.riskLevel {
                        LabeledContent("Riesgo Croma") {
                            RiskBadge(level: risk)
                        }
                    }
                }

                if let summary = node.siiSummary, !summary.isEmpty {
                    Section("Perfil SII") {
                        Text(summary)
                            .font(.subheadline)
                    }
                }

                Section("Antecedentes") {
                    LabeledContent("Sanciones CMF", value: "\(node.cmfSanctions ?? 0)")
                    LabeledContent("Causas PJUD", value: "\(node.pjudCases ?? 0)")
                }

                if let rawUrl = node.sourceUrl, let url = URL(string: rawUrl) {
                    Section {
                        Button {
                            selectedNode = nil
                            safariURL = url
                        } label: {
                            Label("Ver fuente oficial", systemImage: "safari")
                        }
                    }
                }
            }
            .navigationTitle("Nodo societario")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Listo") { selectedNode = nil }
                }
            }
        }
    }

    /// Computes radial layout while shifting the root slightly clear of any active `.division` fold crease.
    private func computeNodePositions(canvasSize: CGSize, divisionFrames: [CGRect]) -> [String: CGPoint] {
        var result: [String: CGPoint] = [:]
        var center = CGPoint(x: canvasSize.width / 2, y: canvasSize.height / 2)

        if let crease = divisionFrames.first {
            // Avoid placing root bubble directly across the active physical hinge seam
            if abs(center.x - crease.midX) < 40 && crease.height > crease.width {
                center.x = max(110, crease.minX - 90)
            } else if abs(center.y - crease.midY) < 40 && crease.width > crease.height {
                center.y = max(110, crease.minY - 80)
            }
        }

        let roots = graph.nodes.filter { $0.depth == 0 }
        let depth1 = graph.nodes.filter { $0.depth == 1 }
        let depth2 = graph.nodes.filter { $0.depth >= 2 }

        for root in roots {
            result[root.id] = center
        }

        let radius1 = max(125, min(canvasSize.width, canvasSize.height) * 0.28)
        for (idx, node) in depth1.enumerated() {
            let angle = (2.0 * .pi * Double(idx)) / Double(max(1, depth1.count)) - (.pi / 2)
            result[node.id] = CGPoint(
                x: center.x + CGFloat(cos(angle)) * radius1,
                y: center.y + CGFloat(sin(angle)) * radius1
            )
        }

        let radius2 = radius1 + 115
        for (idx, node) in depth2.enumerated() {
            let angle = (2.0 * .pi * Double(idx)) / Double(max(1, depth2.count)) - (.pi / 4)
            result[node.id] = CGPoint(
                x: center.x + CGFloat(cos(angle)) * radius2,
                y: center.y + CGFloat(sin(angle)) * radius2
            )
        }

        return result
    }
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}
