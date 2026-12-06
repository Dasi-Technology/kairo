import SwiftUI

/// Exact 3-polygon vector reproduction of Kairo's `.brand-mark` / `kairo.svg`.
public struct KairoBrandMarkShape: Shape {
    public init() {}

    public func path(in rect: CGRect) -> Path {
        let w = rect.width
        let h = rect.height
        var path = Path()

        // Vertical stem: polygon(0 96%, 0 6%, 25% 6%, 25% 96%)
        path.move(to: CGPoint(x: 0.00 * w, y: 0.96 * h))
        path.addLine(to: CGPoint(x: 0.00 * w, y: 0.06 * h))
        path.addLine(to: CGPoint(x: 0.25 * w, y: 0.06 * h))
        path.addLine(to: CGPoint(x: 0.25 * w, y: 0.96 * h))
        path.closeSubpath()

        // Upper diagonal: polygon(29% 46%, 63% 6%, 99% 6%, 54% 58%)
        path.move(to: CGPoint(x: 0.29 * w, y: 0.46 * h))
        path.addLine(to: CGPoint(x: 0.63 * w, y: 0.06 * h))
        path.addLine(to: CGPoint(x: 0.99 * w, y: 0.06 * h))
        path.addLine(to: CGPoint(x: 0.54 * w, y: 0.58 * h))
        path.closeSubpath()

        // Lower diagonal: polygon(29% 56%, 50% 32%, 100% 96%, 65% 96%)
        path.move(to: CGPoint(x: 0.29 * w, y: 0.56 * h))
        path.addLine(to: CGPoint(x: 0.50 * w, y: 0.32 * h))
        path.addLine(to: CGPoint(x: 1.00 * w, y: 0.96 * h))
        path.addLine(to: CGPoint(x: 0.65 * w, y: 0.96 * h))
        path.closeSubpath()

        return path
    }
}

public struct KairoBrandBadge: View {
    public let size: CGFloat

    public init(size: CGFloat = 32) {
        self.size = size
    }

    public var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
                .fill(Color.kairoCobalt)
            KairoBrandMarkShape()
                .fill(.white)
                .padding(size * 0.22)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

public struct KairoBrandLockup: View {
    public let compact: Bool

    public init(compact: Bool = false) {
        self.compact = compact
    }

    public var body: some View {
        HStack(spacing: compact ? 8 : 10) {
            KairoBrandBadge(size: compact ? 28 : 34)
            Text("Kairo")
                .font(compact ? .title3.weight(.bold) : .title2.weight(.bold))
                .tracking(-0.8)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Kairo")
    }
}
