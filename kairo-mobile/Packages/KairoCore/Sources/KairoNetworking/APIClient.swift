import Foundation

public enum HTTPMethod: String, Sendable {
    case get = "GET"
    case post = "POST"
    case patch = "PATCH"
    case delete = "DELETE"
}

public struct DownloadedFile: Sendable {
    public let data: Data
    public let filename: String
    public let mimeType: String

    public init(data: Data, filename: String, mimeType: String) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
    }
}

/// Thread-safe networking actor communicating with all 38 Kairo Next.js API routes.
public actor APIClient {
    public static let maxUploadBytes = 10 * 1024 * 1024 // 10 MB

    private var configuration: ServerConfiguration
    private let session: URLSession
    private let tokenStorage: any SessionTokenStorage
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    public init(
        configuration: ServerConfiguration = ServerConfiguration(),
        tokenStorage: any SessionTokenStorage = KeychainSessionStore(),
        session: URLSession? = nil
    ) {
        self.configuration = configuration
        self.tokenStorage = tokenStorage

        if let session {
            self.session = session
        } else {
            let urlConfig = URLSessionConfiguration.default
            urlConfig.timeoutIntervalForRequest = 35
            urlConfig.timeoutIntervalForResource = 90
            urlConfig.httpShouldSetCookies = false
            urlConfig.httpCookieAcceptPolicy = .never
            self.session = URLSession(configuration: urlConfig)
        }

        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
    }

    public func currentBaseURLString() -> String {
        configuration.baseURLString
    }

    public func updateBaseURL(_ raw: String) {
        configuration = ServerConfiguration(baseURLString: raw)
    }

    public func currentToken() -> String? {
        tokenStorage.loadToken()
    }

    public func saveToken(_ token: String) throws {
        try tokenStorage.saveToken(token)
    }

    public func clearSession() {
        tokenStorage.clearToken()
    }

    // MARK: - JSON Requests

    public func request<Response: Decodable & Sendable>(
        _ path: String,
        method: HTTPMethod = .get,
        queryItems: [URLQueryItem] = [],
        headers: [String: String] = [:],
        requiresAuth: Bool = true
    ) async throws -> Response {
        let req = try buildRequest(
            path: path,
            method: method,
            queryItems: queryItems,
            body: nil,
            contentType: nil,
            headers: headers,
            requiresAuth: requiresAuth
        )
        return try await performJSON(req)
    }

    public func request<Body: Encodable & Sendable, Response: Decodable & Sendable>(
        _ path: String,
        method: HTTPMethod = .post,
        queryItems: [URLQueryItem] = [],
        body: Body,
        headers: [String: String] = [:],
        requiresAuth: Bool = true
    ) async throws -> Response {
        let bodyData = try encoder.encode(body)
        let req = try buildRequest(
            path: path,
            method: method,
            queryItems: queryItems,
            body: bodyData,
            contentType: "application/json",
            headers: headers,
            requiresAuth: requiresAuth
        )
        return try await performJSON(req)
    }

    // MARK: - Multipart Upload (`/api/uploads?extract=true`)

    public func uploadMultipart<Response: Decodable & Sendable>(
        _ path: String,
        queryItems: [URLQueryItem] = [],
        formData: MultipartFormData,
        requiresAuth: Bool = true
    ) async throws -> Response {
        let payload = formData.encode()
        if payload.count > Self.maxUploadBytes + 65_536 {
            throw APIError.fileTooLarge(maxBytes: Self.maxUploadBytes)
        }
        let req = try buildRequest(
            path: path,
            method: .post,
            queryItems: queryItems,
            body: payload,
            contentType: formData.contentTypeHeader,
            headers: [:],
            requiresAuth: requiresAuth
        )
        return try await performJSON(req)
    }

    // MARK: - Binary File Download (Payroll CSV/TXT, ERP CSV, Private Attachments)

    public func downloadFile<Body: Encodable & Sendable>(
        _ path: String,
        method: HTTPMethod = .post,
        queryItems: [URLQueryItem] = [],
        body: Body,
        defaultFilename: String
    ) async throws -> DownloadedFile {
        let bodyData = try encoder.encode(body)
        let req = try buildRequest(
            path: path,
            method: method,
            queryItems: queryItems,
            body: bodyData,
            contentType: "application/json",
            headers: [:],
            requiresAuth: true
        )
        return try await performDownload(req, defaultFilename: defaultFilename)
    }

    public func downloadFile(
        _ path: String,
        queryItems: [URLQueryItem] = [],
        headers: [String: String] = [:],
        defaultFilename: String,
        requiresAuth: Bool = true
    ) async throws -> DownloadedFile {
        let req = try buildRequest(
            path: path,
            method: .get,
            queryItems: queryItems,
            body: nil,
            contentType: nil,
            headers: headers,
            requiresAuth: requiresAuth
        )
        return try await performDownload(req, defaultFilename: defaultFilename)
    }

    /// Resolves `/api/files/<name>` or `/uploads/<name>` attachment references with auth headers.
    public func attachmentRequest(
        for attachmentRef: String,
        portalToken: String? = nil,
        fundCode: String? = nil,
        pin: String? = nil
    ) throws -> URLRequest {
        var queryItems: [URLQueryItem] = []
        if let portalToken, !portalToken.isEmpty {
            queryItems.append(URLQueryItem(name: "token", value: portalToken))
        }
        var extraHeaders: [String: String] = [:]
        if let fundCode, let pin, !fundCode.isEmpty, !pin.isEmpty {
            extraHeaders["x-kairo-fund-code"] = fundCode
            extraHeaders["x-kairo-fund-pin"] = pin
        }

        if attachmentRef.hasPrefix("http://") || attachmentRef.hasPrefix("https://") {
            guard let url = URL(string: attachmentRef) else {
                throw APIError.invalidURL(attachmentRef)
            }
            var req = URLRequest(url: url)
            for (k, v) in extraHeaders { req.setValue(v, forHTTPHeaderField: k) }
            return req
        }

        let normalizedPath = attachmentRef.hasPrefix("/") ? attachmentRef : "/\(attachmentRef)"
        return try buildRequest(
            path: normalizedPath,
            method: .get,
            queryItems: queryItems,
            body: nil,
            contentType: nil,
            headers: extraHeaders,
            requiresAuth: true
        )
    }

    // MARK: - Internals

    private func buildRequest(
        path: String,
        method: HTTPMethod,
        queryItems: [URLQueryItem],
        body: Data?,
        contentType: String?,
        headers: [String: String],
        requiresAuth: Bool
    ) throws -> URLRequest {
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        let fullString = configuration.baseURLString + normalizedPath
        guard var components = URLComponents(string: fullString) else {
            throw APIError.invalidURL(fullString)
        }
        if !queryItems.isEmpty {
            var existing = components.queryItems ?? []
            existing.append(contentsOf: queryItems)
            components.queryItems = existing
        }
        guard let url = components.url else {
            throw APIError.invalidURL(fullString)
        }

        var req = URLRequest(url: url)
        req.httpMethod = method.rawValue
        req.httpBody = body
        req.setValue("application/json", forHTTPHeaderField: "Accept")

        if let contentType {
            req.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }

        if requiresAuth, let token = tokenStorage.loadToken(), !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            req.setValue("kairo_session=\(token)", forHTTPHeaderField: "Cookie")
        }

        for (key, value) in headers {
            req.setValue(value, forHTTPHeaderField: key)
        }

        return req
    }

    private func performJSON<Response: Decodable>(_ request: URLRequest) async throws -> Response {
        let (data, response) = try await execute(request)
        captureSessionCookieIfPresent(response)
        try validateStatus(response, data: data)
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decodingError(error.localizedDescription)
        }
    }

    private func performDownload(_ request: URLRequest, defaultFilename: String) async throws -> DownloadedFile {
        let (data, response) = try await execute(request)
        captureSessionCookieIfPresent(response)
        try validateStatus(response, data: data)

        let filename =
            response.value(forHTTPHeaderField: "X-Payroll-Filename") ??
            response.value(forHTTPHeaderField: "X-Export-Filename") ??
            Self.parseContentDispositionFilename(response.value(forHTTPHeaderField: "Content-Disposition")) ??
            defaultFilename

        let mimeType = response.mimeType ?? "application/octet-stream"
        return DownloadedFile(data: data, filename: filename, mimeType: mimeType)
    }

    private func execute(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, rawResponse) = try await session.data(for: request)
            guard let httpResponse = rawResponse as? HTTPURLResponse else {
                throw APIError.networkError("Respuesta HTTP inválida.")
            }
            return (data, httpResponse)
        } catch let error as APIError {
            throw error
        } catch {
            throw APIError.networkError(error.localizedDescription)
        }
    }

    private func validateStatus(_ response: HTTPURLResponse, data: Data) throws {
        let code = response.statusCode
        guard (200...299).contains(code) else {
            let parsed = try? decoder.decode(APIErrorPayload.self, from: data)
            let message = parsed?.error ?? parsed?.message ?? ""
            switch code {
            case 401:
                throw APIError.unauthorized(message)
            case 403:
                throw APIError.forbidden(message)
            case 404:
                throw APIError.notFound(message)
            case 400, 409, 422:
                throw APIError.validationError(message.isEmpty ? "Datos inválidos (HTTP \(code))." : message)
            default:
                throw APIError.serverError(statusCode: code, message: message)
            }
        }
    }

    /// Fallback: captures `Set-Cookie: kairo_session=...` even when talking to an unpatched backend.
    private func captureSessionCookieIfPresent(_ response: HTTPURLResponse) {
        guard let url = response.url,
              let fields = response.allHeaderFields as? [String: String] else {
            return
        }
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: url)
        if let sessionCookie = cookies.first(where: { $0.name == "kairo_session" }) {
            if sessionCookie.value.isEmpty {
                tokenStorage.clearToken()
            } else {
                try? tokenStorage.saveToken(sessionCookie.value)
            }
        }
    }

    private static func parseContentDispositionFilename(_ header: String?) -> String? {
        guard let header else { return nil }
        let parts = header.split(separator: ";")
        for part in parts {
            let trimmed = part.trimmingCharacters(in: .whitespaces)
            if trimmed.lowercased().hasPrefix("filename=") {
                return trimmed
                    .dropFirst("filename=".count)
                    .trimmingCharacters(in: CharacterSet(charactersIn: "\"' "))
            }
        }
        return nil
    }
}
