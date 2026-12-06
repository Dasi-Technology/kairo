import KairoDomain
import SwiftUI

public struct StatusBadge: View {
    public let status: String

    public init(status: String) {
        self.status = status
    }

    private var presentation: (label: String, tint: Color, icon: String) {
        let upper = status.uppercased()
        switch upper {
        case "APPROVED":
            return ("Aprobada", .kairoEmerald, "checkmark.circle.fill")
        case "OPEN":
            return ("Abierto", .kairoEmerald, "checkmark.circle.fill")
        case "PAID":
            return ("Pagada", .kairoEmerald, "checkmark.seal.fill")
        case "MATCHED":
            return ("Conciliado", .kairoEmerald, "checkmark.seal.fill")
        case "CONNECTED":
            return ("Conectado", .kairoEmerald, "checkmark.seal.fill")
        case "LINKED":
            return ("Vinculado", .kairoEmerald, "checkmark.seal.fill")
        case "SCHEDULED":
            return ("En nómina", .kairoCobalt, "calendar.badge.clock")
        case "PROMISED_TO_PAY":
            return ("Promesa", .kairoCobalt, "calendar.badge.clock")
        case "REVIEW":
            return ("Revisar", .kairoAmber, "exclamationmark.circle.fill")
        case "PARTIAL":
            return ("Parcial", .kairoAmber, "exclamationmark.circle.fill")
        case "SUGGESTED":
            return ("Sugerido", .kairoAmber, "exclamationmark.circle.fill")
        case "PENDING":
            return ("Pendiente", .kairoAmber, "exclamationmark.circle.fill")
        case "BLOCKED":
            return ("Bloqueada", .kairoCrimson, "xmark.octagon.fill")
        case "REJECTED":
            return ("Rechazada", .kairoCrimson, "xmark.octagon.fill")
        case "FAILED":
            return ("Error", .kairoCrimson, "xmark.octagon.fill")
        case "CLOSED":
            return ("Cerrado", .secondary, "lock.fill")
        default:
            return (status, .secondary, "circle.fill")
        }
    }

    public var body: some View {
        let info = presentation
        HStack(spacing: 4) {
            Image(systemName: info.icon)
                .font(.caption2)
                .accessibilityHidden(true)
            Text(info.label)
                .font(.caption.weight(.semibold))
        }
        .foregroundStyle(info.tint)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(info.tint.opacity(0.14), in: Capsule())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Estado: \(info.label)")
    }
}

public struct RiskBadge: View {
    public let level: String?

    public init(level: String?) {
        self.level = level
    }

    private var presentation: (label: String, tint: Color, icon: String) {
        switch (level ?? "").uppercased() {
        case "HIGH":
            ("Riesgo alto", .kairoCrimson, "exclamationmark.shield.fill")
        case "MEDIUM":
            ("Riesgo medio", .kairoAmber, "shield.lefthalf.filled")
        case "LOW":
            ("Riesgo bajo", .kairoEmerald, "checkmark.shield.fill")
        default:
            ("Sin auditar", .secondary, "shield")
        }
    }

    public var body: some View {
        let info = presentation
        HStack(spacing: 4) {
            Image(systemName: info.icon)
                .font(.caption2)
                .accessibilityHidden(true)
            Text(info.label)
                .font(.caption.weight(.semibold))
        }
        .foregroundStyle(info.tint)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(info.tint.opacity(0.14), in: Capsule())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Croma \(info.label)")
    }
}

public struct RolePill: View {
    public let role: UserRole

    public init(role: UserRole) {
        self.role = role
    }

    private var tint: Color {
        switch role {
        case .admin: .kairoCobalt
        case .approver: .kairoEmerald
        case .treasurer: .kairoAmber
        case .submitter: .secondary
        }
    }

    public var body: some View {
        Text(role.shortLabel)
            .font(.caption.weight(.semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(tint.opacity(0.14), in: Capsule())
            .accessibilityLabel("Rol: \(role.displayLabel)")
    }
}
