import SwiftUI

/// Precision Fintech color tokens aligned with Kairo web (`globals.css`) and WCAG AA contrast.
public extension Color {
    /// Primary brand accent — Kairo Cobalt (`#2656D9` light / elevated blue dark)
    static let kairoCobalt = Color("AccentColor")

    /// Semantic success / reconciled / low risk (`#217654`)
    static let kairoEmerald = Color(red: 0.129, green: 0.463, blue: 0.329)

    /// Semantic warning / review / medium risk (`#AA6923`)
    static let kairoAmber = Color(red: 0.667, green: 0.412, blue: 0.137)

    /// Semantic danger / blocked / high risk / Ley 19.983 (`#A44130`)
    static let kairoCrimson = Color(red: 0.643, green: 0.255, blue: 0.188)

    /// Charcoal primary ink (`#1A1B20`) for dark-on-light accents
    static let kairoInk = Color(red: 0.102, green: 0.106, blue: 0.125)

    /// Solid content canvas (Layer 0 — never apply Liquid Glass to dense financial tables)
    static let kairoCanvas = Color(.systemGroupedBackground)

    /// Solid card surface (Layer 0)
    static let kairoSurface = Color(.secondarySystemGroupedBackground)

    /// Subtle hairline border
    static let kairoSeparator = Color(.separator)
}

public enum KairoSpacing {
    public static let xs: CGFloat = 6
    public static let sm: CGFloat = 10
    public static let md: CGFloat = 16
    public static let lg: CGFloat = 24
    public static let minTouchTarget: CGFloat = 44
}

public enum KairoRadius {
    public static let sm: CGFloat = 10
    public static let md: CGFloat = 14
    public static let lg: CGFloat = 20
}
