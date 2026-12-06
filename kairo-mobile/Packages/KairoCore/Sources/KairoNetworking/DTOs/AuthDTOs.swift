import Foundation
import KairoDomain

public struct AuthUserDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let email: String
    public let name: String
    public let rut: String?
    public let role: UserRole
    public let organizationId: String?
}

public struct OrganizationDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let rut: String
    public let slug: String?
}

public struct LoginRequest: Encodable, Sendable {
    public let email: String
    public let password: String

    public init(email: String, password: String) {
        self.email = email
        self.password = password
    }
}

public struct RegisterCompanyRequest: Encodable, Sendable {
    public let companyName: String
    public let companyRut: String
    public let name: String
    public let email: String
    public let password: String

    public init(companyName: String, companyRut: String, name: String, email: String, password: String) {
        self.companyName = companyName
        self.companyRut = companyRut
        self.name = name
        self.email = email
        self.password = password
    }
}

public struct AuthResponse: Decodable, Sendable {
    public let token: String?
    public let authenticated: Bool?
    public let user: AuthUserDTO?
    public let organization: OrganizationDTO?
    public let permissions: RolePermissions?
}

public struct OKResponse: Decodable, Sendable {
    public let ok: Bool
}

public struct TeamUserDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let email: String
    public let name: String
    public let rut: String?
    public let role: UserRole
    public let active: Bool
    public let createdAt: String?
}

public struct UsersListResponse: Decodable, Sendable {
    public let users: [TeamUserDTO]
}

public struct CompanySettingsDTO: Codable, Equatable, Sendable {
    public let id: String?
    public let legalName: String
    public let rut: String
    public let activeUserName: String
    public let defaultPayrollBank: String
    public let payerAccountNumber: String
    public let payrollDelimiter: String
    public let payrollRutFormat: String
    public let initialCashBalance: Int
    public let ocThresholdClp: Int
    public let foodPolicyLimitClp: Int
    public let enforceSegregation: Bool?
}

public struct SettingsResponse: Decodable, Sendable {
    public let settings: CompanySettingsDTO
}

public struct WhatsAppLogEntryDTO: Codable, Equatable, Sendable {
    public let time: String
    public let level: String
    public let message: String
}

public struct WhatsAppSessionDTO: Codable, Equatable, Sendable {
    public let status: String
    public let phoneNumber: String?
    public let accountName: String?
    public let qrDataUrl: String?
    public let logs: [WhatsAppLogEntryDTO]
    public let updatedAt: String
}

public struct WhatsAppSessionResponse: Decodable, Sendable {
    public let session: WhatsAppSessionDTO
}

public struct AuditLogDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let userId: String?
    public let userName: String
    public let userRole: String
    public let action: String
    public let entityType: String
    public let entityId: String?
    public let summary: String
    public let createdAt: String
}

public struct AuditLogsResponse: Decodable, Sendable {
    public let logs: [AuditLogDTO]
}

public struct BackgroundJobDTO: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let type: String
    public let status: String
    public let payloadJson: String?
    public let resultJson: String?
    public let attempts: Int?
    public let lastError: String?
    public let createdBy: String?
    public let createdAt: String
    public let completedAt: String?
}

public struct SingleJobResponse: Decodable, Sendable {
    public let job: BackgroundJobDTO
}

public struct QueuedJobResponse: Decodable, Sendable {
    public let queued: Bool
    public let job: BackgroundJobDTO
}
