import KairoDomain
import SwiftUI

/// Morphing Liquid Glass floating action bar for bulk AP invoice selection.
/// Strictly follows Apple HIG: Liquid Glass lives on the floating control layer, never on list rows.
public struct KairoGlassBatchBar: View {
    public let selectedCount: Int
    public let selectedTotalClp: Int
    public let canPay: Bool
    public let canApprove: Bool
    public let onPayku: () -> Void
    public let onPayroll: () -> Void
    public let onApprove: () -> Void
    public let onClear: () -> Void

    @Namespace private var batchNamespace

    public init(
        selectedCount: Int,
        selectedTotalClp: Int,
        canPay: Bool,
        canApprove: Bool,
        onPayku: @escaping () -> Void,
        onPayroll: @escaping () -> Void,
        onApprove: @escaping () -> Void,
        onClear: @escaping () -> Void
    ) {
        self.selectedCount = selectedCount
        self.selectedTotalClp = selectedTotalClp
        self.canPay = canPay
        self.canApprove = canApprove
        self.onPayku = onPayku
        self.onPayroll = onPayroll
        self.onApprove = onApprove
        self.onClear = onClear
    }

    public var body: some View {
        GlassEffectContainer(spacing: 8) {
            ViewThatFits(in: .horizontal) {
                fullBar
                compactBar
            }
            .padding(.horizontal, KairoSpacing.md)
        }
        .animation(.spring(duration: 0.30, bounce: 0.16), value: selectedCount)
    }

    private var summaryPill: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text("\(selectedCount) sel.")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            CLPAmountText(amount: selectedTotalClp)
                .font(.subheadline.weight(.bold))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .glassEffect(.regular, in: .capsule)
        .glassEffectID("batch-summary", in: batchNamespace)
    }

    private var clearButton: some View {
        Button(action: onClear) {
            Image(systemName: "xmark")
                .font(.subheadline.weight(.semibold))
                .frame(minWidth: 28, minHeight: 28)
        }
        .buttonStyle(.glass)
        .accessibilityLabel("Limpiar selección")
        .glassEffectID("batch-clear", in: batchNamespace)
    }

    private var fullBar: some View {
        HStack(spacing: 8) {
            summaryPill

            if canPay {
                Button(action: onPayku) {
                    Label("Payku", systemImage: "paperplane.fill")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoCobalt)
                .glassEffectID("batch-payku", in: batchNamespace)

                Button(action: onPayroll) {
                    Label("Nómina", systemImage: "arrow.down.doc")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.glass)
                .glassEffectID("batch-payroll", in: batchNamespace)
            }

            if canApprove {
                Button(action: onApprove) {
                    Label("Aprobar", systemImage: "checkmark")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoEmerald)
                .glassEffectID("batch-approve", in: batchNamespace)
            }

            clearButton
        }
    }

    /// Compact layout for iPhone Duo 5.4" outer display (when vertical tab bar narrows width).
    private var compactBar: some View {
        HStack(spacing: 6) {
            summaryPill

            if canPay {
                Button(action: onPayku) {
                    Label("Payku", systemImage: "paperplane.fill")
                        .font(.caption.weight(.semibold))
                }
                .buttonStyle(.glassProminent)
                .tint(.kairoCobalt)
                .glassEffectID("batch-payku", in: batchNamespace)
            }

            if canPay || canApprove {
                Menu {
                    if canPay {
                        Button("Exportar nómina CSV", systemImage: "arrow.down.doc", action: onPayroll)
                    }
                    if canApprove {
                        Button("Aprobar lote", systemImage: "checkmark.circle", action: onApprove)
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.subheadline.weight(.semibold))
                        .frame(minWidth: 28, minHeight: 28)
                }
                .buttonStyle(.glass)
                .accessibilityLabel("Más acciones de lote")
                .glassEffectID("batch-more", in: batchNamespace)
            }

            clearButton
        }
    }
}

/// Morphing Liquid Glass Reconciliation live `$0` difference HUD.
public struct KairoGlassDiffHUD: View {
    public let bankAbsAmount: Int
    public let docsSum: Int
    public let isActionEnabled: Bool
    public let onConfirm: () -> Void

    @Namespace private var diffNamespace

    public init(
        bankAbsAmount: Int,
        docsSum: Int,
        isActionEnabled: Bool,
        onConfirm: @escaping () -> Void
    ) {
        self.bankAbsAmount = bankAbsAmount
        self.docsSum = docsSum
        self.isActionEnabled = isActionEnabled
        self.onConfirm = onConfirm
    }

    private var diff: Int { bankAbsAmount - docsSum }
    private var isBalanced: Bool { docsSum > 0 && diff == 0 }

    public var body: some View {
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: isBalanced ? "checkmark.circle.fill" : "equal.circle.fill")
                        .foregroundStyle(isBalanced ? Color.kairoEmerald : Color.kairoAmber)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(isBalanced ? "Cuadrado exacto" : "Diferencia")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        CLPAmountText(amount: diff)
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(isBalanced ? Color.kairoEmerald : Color.primary)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .glassEffect(
                    isBalanced ? .regular.tint(.kairoEmerald.opacity(0.22)) : .regular,
                    in: .capsule
                )
                .glassEffectID("diff-pill", in: diffNamespace)

                Button(action: onConfirm) {
                    Label("Confirmar cruce", systemImage: "checkmark.circle")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.glassProminent)
                .tint(isBalanced ? .kairoEmerald : .kairoCobalt)
                .disabled(!isActionEnabled)
                .glassEffectID("diff-confirm", in: diffNamespace)
            }
            .padding(.horizontal, KairoSpacing.md)
        }
        .sensoryFeedback(.success, trigger: isBalanced)
        .animation(.spring(duration: 0.28, bounce: 0.14), value: isBalanced)
    }
}

/// Unified Liquid Glass toast banner with VoiceOver announcement support.
public struct KairoGlassToast: View {
    public let message: String
    public let isError: Bool

    public init(message: String, isError: Bool = false) {
        self.message = message
        self.isError = isError
    }

    public var body: some View {
        HStack(spacing: 8) {
            Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .foregroundStyle(isError ? Color.kairoCrimson : Color.kairoEmerald)
            Text(message)
                .font(.footnote.weight(.semibold))
                .lineLimit(2)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .glassEffect(
            isError ? .regular.tint(.kairoCrimson.opacity(0.2)) : .regular,
            in: .capsule
        )
        .accessibilityAddTraits(.isStaticText)
        .onAppear {
            AccessibilityNotification.Announcement(message).post()
        }
    }
}
