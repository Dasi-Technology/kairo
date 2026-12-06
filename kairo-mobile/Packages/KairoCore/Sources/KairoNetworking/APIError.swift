import Foundation

public enum APIError: Error, LocalizedError, Equatable, Sendable {
    case invalidURL(String)
    case unauthorized(String)
    case forbidden(String)
    case notFound(String)
    case validationError(String)
    case serverError(statusCode: Int, message: String)
    case decodingError(String)
    case networkError(String)
    case fileTooLarge(maxBytes: Int)

    public var errorDescription: String? {
        switch self {
        case .invalidURL(let url):
            "URL inválida: \(url)"
        case .unauthorized(let msg):
            msg.isEmpty ? "Sesión expirada. Inicia sesión nuevamente." : msg
        case .forbidden(let msg):
            msg.isEmpty ? "No tienes permisos para realizar esta acción." : msg
        case .notFound(let msg):
            msg.isEmpty ? "Recurso no encontrado." : msg
        case .validationError(let msg):
            msg
        case .serverError(let code, let msg):
            msg.isEmpty ? "Error del servidor (HTTP \(code))." : msg
        case .decodingError(let detail):
            "Error al procesar respuesta del servidor: \(detail)"
        case .networkError(let detail):
            "Error de conexión: \(detail)"
        case .fileTooLarge(let maxBytes):
            "El archivo supera el límite permitido (\(maxBytes / (1024 * 1024)) MB)."
        }
    }
}

public struct APIErrorPayload: Decodable, Sendable {
    public let error: String?
    public let message: String?
}
