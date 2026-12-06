import SwiftUI

/// Adaptive split container built specifically for iPhone Duo (`ArrangementView` in iOS 27.1+).
///
/// - On `.regular` horizontal size class (iPhone Duo unfolded 7.6" Flat, Book, or Tabletop poses),
///   renders `ArrangementView` with `.split` style so primary and secondary views automatically stay
///   clear of the physical `.division` hinge crease.
/// - On `.compact` horizontal size class (iPhone Duo 5.4" outer display, Split View narrow, or standard iPhone),
///   renders only `primary` and presents `secondary` in a sheet when `isCompactSecondaryPresented` is true.
public struct DuoSplitContainer<Primary: View, Secondary: View>: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    private let splitRatio: CGFloat
    @Binding private var isCompactSecondaryPresented: Bool
    private let primary: () -> Primary
    private let secondary: () -> Secondary

    public init(
        splitRatio: CGFloat = 0.50,
        isCompactSecondaryPresented: Binding<Bool>,
        @ViewBuilder primary: @escaping () -> Primary,
        @ViewBuilder secondary: @escaping () -> Secondary
    ) {
        self.splitRatio = splitRatio
        self._isCompactSecondaryPresented = isCompactSecondaryPresented
        self.primary = primary
        self.secondary = secondary
    }

    public var body: some View {
        if horizontalSizeClass == .regular {
            ArrangementView {
                primary()
            } secondary: {
                secondary()
                    .splitArrangementLayoutRatio(splitRatio)
            }
            .arrangementViewStyle(.split)
        } else {
            primary()
                .sheet(isPresented: $isCompactSecondaryPresented) {
                    secondary()
                        .presentationDetents([.large])
                }
        }
    }
}

/// Snapshot of active iPhone Duo reserved hardware regions (`.division` fold crease & `.occlusion` camera cutouts).
public struct DuoReservedRegionsSnapshot: Equatable, Sendable {
    public let divisionFrames: [CGRect]
    public let occlusionFrames: [CGRect]

    public var hasActiveFoldDivision: Bool {
        !divisionFrames.isEmpty
    }

    public static let empty = DuoReservedRegionsSnapshot(divisionFrames: [], occlusionFrames: [])
}

/// Reads `GeometryProxy.reservedRegions(kind:)` cleanly without symmetric safe-area double-insetting.
public struct ReservedRegionsReader<Content: View>: View {
    private let includeInactive: Bool
    private let content: (CGSize, DuoReservedRegionsSnapshot) -> Content

    public init(
        includeInactive: Bool = false,
        @ViewBuilder content: @escaping (CGSize, DuoReservedRegionsSnapshot) -> Content
    ) {
        self.includeInactive = includeInactive
        self.content = content
    }

    public var body: some View {
        GeometryReader { proxy in
            let options: ReservedRegion.QueryOptions = includeInactive ? [.includeInactive] : []
            let divisions = proxy.reservedRegions(kind: .division, options: options).map(\.frame)
            let occlusions = proxy.reservedRegions(kind: .occlusion, options: options).map(\.frame)
            let snapshot = DuoReservedRegionsSnapshot(
                divisionFrames: divisions,
                occlusionFrames: occlusions
            )
            content(proxy.size, snapshot)
        }
    }
}

/// Applies a subtle visual parallax response to `onHingeChange(_:)` on iPhone Duo.
/// Strictly follows Apple HIG: hinge angle drives *effects/motion only*, never structural layout.
public struct HingeParallaxModifier: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hingeDegrees: Double = 180

    private let maxOffset: CGFloat

    public init(maxOffset: CGFloat = 10) {
        self.maxOffset = maxOffset
    }

    private var normalizedShift: CGFloat {
        guard !reduceMotion else { return 0 }
        // Maps 90°..180° fold articulation into subtle -maxOffset..0 visual depth offset.
        let clamped = min(max(hingeDegrees, 90), 180)
        let progress = (180 - clamped) / 90.0
        return -CGFloat(progress) * maxOffset
    }

    public func body(content: Content) -> some View {
        content
            .offset(y: normalizedShift)
            .onHingeChange(isEnabled: !reduceMotion) { _, newContext in
                if let degrees = newContext.hinge?.angle.degrees {
                    hingeDegrees = degrees
                }
            }
    }
}

public extension View {
    func kairoHingeParallax(maxOffset: CGFloat = 10) -> some View {
        modifier(HingeParallaxModifier(maxOffset: maxOffset))
    }
}

/// Horizontal wrapping flow layout so status badges and filter chips wrap gracefully
/// on narrow iPhone Duo outer displays (where vertical bars narrow horizontal safe width)
/// and under large Dynamic Type sizes.
public struct KairoFlowLayout: Layout {
    public var spacing: CGFloat
    public var lineSpacing: CGFloat

    public init(spacing: CGFloat = 8, lineSpacing: CGFloat = 8) {
        self.spacing = spacing
        self.lineSpacing = lineSpacing
    }

    public func sizeThatFits(
        proposal: ProposedViewSize,
        subviews: Subviews,
        cache: inout ()
    ) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var lineHeight: CGFloat = 0
        var totalWidth: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > 0 && currentX + size.width > maxWidth {
                currentX = 0
                currentY += lineHeight + lineSpacing
                lineHeight = 0
            }
            lineHeight = max(lineHeight, size.height)
            currentX += size.width
            totalWidth = max(totalWidth, currentX)
            currentX += spacing
        }

        return CGSize(
            width: min(totalWidth, maxWidth),
            height: currentY + lineHeight
        )
    }

    public func placeSubviews(
        in bounds: CGRect,
        proposal: ProposedViewSize,
        subviews: Subviews,
        cache: inout ()
    ) {
        var currentX = bounds.minX
        var currentY = bounds.minY
        var lineHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > bounds.minX && currentX + size.width > bounds.maxX {
                currentX = bounds.minX
                currentY += lineHeight + lineSpacing
                lineHeight = 0
            }
            subview.place(
                at: CGPoint(x: currentX, y: currentY),
                proposal: ProposedViewSize(size)
            )
            lineHeight = max(lineHeight, size.height)
            currentX += size.width + spacing
        }
    }
}

