import SwiftUI

/// Consistent skeleton placeholder modifier addressing `docs/ui-audit.md` Priority #6.
public struct KairoSkeletonModifier: ViewModifier {
    public let isLoading: Bool

    public func body(content: Content) -> some View {
        content
            .redacted(reason: isLoading ? .placeholder : [])
            .allowsHitTesting(!isLoading)
    }
}

public extension View {
    func kairoSkeleton(_ isLoading: Bool) -> some View {
        modifier(KairoSkeletonModifier(isLoading: isLoading))
    }
}

public struct KairoEmptyStateView: View {
    public let title: String
    public let systemImage: String
    public let description: String
    public let actionTitle: String?
    public let action: (() -> Void)?

    public init(
        title: String,
        systemImage: String,
        description: String,
        actionTitle: String? = nil,
        action: (() -> Void)? = nil
    ) {
        self.title = title
        self.systemImage = systemImage
        self.description = description
        self.actionTitle = actionTitle
        self.action = action
    }

    public var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: systemImage)
        } description: {
            Text(description)
        } actions: {
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.glassProminent)
                    .tint(.kairoCobalt)
            }
        }
    }
}
