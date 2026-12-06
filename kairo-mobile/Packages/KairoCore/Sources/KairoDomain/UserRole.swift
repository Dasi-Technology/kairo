import Foundation

public enum UserRole: String, Codable, CaseIterable, Equatable, Sendable {
    case admin = "ADMIN"
    case approver = "APPROVER"
    case treasurer = "TREASURER"
    case submitter = "SUBMITTER"

    public var displayLabel: String {
        switch self {
        case .admin: "Administrador"
        case .approver: "Aprobador / Gerencia"
        case .treasurer: "Tesorero / Contador"
        case .submitter: "Rendidor / Colaborador"
        }
    }

    public var shortLabel: String {
        switch self {
        case .admin: "Admin"
        case .approver: "Gerencia"
        case .treasurer: "Tesorería"
        case .submitter: "Terreno"
        }
    }

    public var permissions: RolePermissions {
        switch self {
        case .admin:
            RolePermissions(
                canApproveDocuments: true,
                canExportPayroll: true,
                canReconcile: true,
                canClosePeriods: true,
                canManageUsers: true,
                canManageSettings: true,
                canManageAccounting: true,
                canManageReceivables: true,
                canCreateDocuments: true
            )
        case .approver:
            RolePermissions(
                canApproveDocuments: true,
                canExportPayroll: false,
                canReconcile: false,
                canClosePeriods: true,
                canManageUsers: false,
                canManageSettings: false,
                canManageAccounting: false,
                canManageReceivables: true,
                canCreateDocuments: true
            )
        case .treasurer:
            RolePermissions(
                canApproveDocuments: false,
                canExportPayroll: true,
                canReconcile: true,
                canClosePeriods: true,
                canManageUsers: false,
                canManageSettings: false,
                canManageAccounting: true,
                canManageReceivables: true,
                canCreateDocuments: true
            )
        case .submitter:
            RolePermissions(
                canApproveDocuments: false,
                canExportPayroll: false,
                canReconcile: false,
                canClosePeriods: false,
                canManageUsers: false,
                canManageSettings: false,
                canManageAccounting: false,
                canManageReceivables: false,
                canCreateDocuments: true
            )
        }
    }

    public var canSeeFundSecrets: Bool {
        self != .submitter
    }
}

public struct RolePermissions: Codable, Equatable, Sendable {
    public let canApproveDocuments: Bool
    public let canExportPayroll: Bool
    public let canReconcile: Bool
    public let canClosePeriods: Bool
    public let canManageUsers: Bool
    public let canManageSettings: Bool
    public let canManageAccounting: Bool
    public let canManageReceivables: Bool
    public let canCreateDocuments: Bool

    public init(
        canApproveDocuments: Bool,
        canExportPayroll: Bool,
        canReconcile: Bool,
        canClosePeriods: Bool,
        canManageUsers: Bool,
        canManageSettings: Bool,
        canManageAccounting: Bool,
        canManageReceivables: Bool,
        canCreateDocuments: Bool
    ) {
        self.canApproveDocuments = canApproveDocuments
        self.canExportPayroll = canExportPayroll
        self.canReconcile = canReconcile
        self.canClosePeriods = canClosePeriods
        self.canManageUsers = canManageUsers
        self.canManageSettings = canManageSettings
        self.canManageAccounting = canManageAccounting
        self.canManageReceivables = canManageReceivables
        self.canCreateDocuments = canCreateDocuments
    }
}

public struct ApprovalCheckResult: Equatable, Sendable {
    public let allowed: Bool
    public let reason: String?

    public init(allowed: Bool, reason: String? = nil) {
        self.allowed = allowed
        self.reason = reason
    }
}

public enum RoleAccessGuard {
    /// Mirrors `canUserApproveDocument` from `src/lib/auth.ts` including Segregation of Duties.
    public static func canApproveDocument(
        role: UserRole,
        userId: String,
        createdByUserId: String?,
        enforceSegregation: Bool
    ) -> ApprovalCheckResult {
        guard role.permissions.canApproveDocuments else {
            return ApprovalCheckResult(
                allowed: false,
                reason: "El rol \(role.displayLabel) no tiene permisos de aprobación."
            )
        }
        if enforceSegregation,
           role != .admin,
           let creator = createdByUserId,
           creator == userId {
            return ApprovalCheckResult(
                allowed: false,
                reason: "Segregación de funciones: no puedes aprobar un documento que tú mismo ingresaste."
            )
        }
        return ApprovalCheckResult(allowed: true)
    }
}
