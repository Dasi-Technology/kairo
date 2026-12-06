import KairoDomain
import SwiftUI

/// Displays integer CLP amounts strictly with `monospacedDigit()` (tabular-nums) for vertical alignment.
public struct CLPAmountText: View {
    public let amount: Int
    public let showPlusSign: Bool
    public let showCurrencySuffix: Bool

    public init(
        amount: Int,
        showPlusSign: Bool = false,
        showCurrencySuffix: Bool = false
    ) {
        self.amount = amount
        self.showPlusSign = showPlusSign
        self.showCurrencySuffix = showCurrencySuffix
    }

    private var formatted: String {
        let base = CLPFormatter.formatCLP(amount)
        let signed = (showPlusSign && amount > 0) ? "+\(base)" : base
        return showCurrencySuffix ? "\(signed) CLP" : signed
    }

    public var body: some View {
        Text(formatted)
            .monospacedDigit()
            .accessibilityLabel("\(formatted) pesos chilenos")
    }
}

/// Balance hero value with animated blur/dots privacy mask matching web `BalanceCard`.
public struct MaskedCLPBalanceText: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    public let amount: Int?
    public let isVisible: Bool

    public init(amount: Int?, isVisible: Bool) {
        self.amount = amount
        self.isVisible = isVisible
    }

    public var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            ZStack(alignment: .leading) {
                if let amount {
                    Text(CLPFormatter.formatCLP(amount))
                        .monospacedDigit()
                        .opacity(isVisible ? 1 : 0)
                        .blur(radius: isVisible || reduceMotion ? 0 : 10)
                        .accessibilityHidden(!isVisible)

                    HStack(spacing: 5) {
                        ForEach(0..<8, id: \.self) { _ in
                            Circle()
                                .fill(.white.opacity(0.85))
                                .frame(width: 9, height: 9)
                        }
                    }
                    .opacity(isVisible ? 0 : 1)
                    .blur(radius: !isVisible || reduceMotion ? 0 : 6)
                    .accessibilityLabel("Saldo oculto")
                    .accessibilityHidden(isVisible)
                } else {
                    Text("—")
                }
            }
            .font(.system(.largeTitle, design: .default, weight: .bold))
            .minimumScaleFactor(0.75)
            .lineLimit(1)

            Text("CLP")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white.opacity(isVisible ? 0.85 : 0.55))
        }
        .animation(reduceMotion ? .none : .spring(duration: 0.34, bounce: 0.12), value: isVisible)
    }
}
