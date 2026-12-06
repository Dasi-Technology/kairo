import Foundation

public struct MultipartPart: Sendable {
    public let name: String
    public let filename: String?
    public let mimeType: String?
    public let data: Data

    public init(name: String, value: String) {
        self.name = name
        self.filename = nil
        self.mimeType = nil
        self.data = Data(value.utf8)
    }

    public init(name: String, filename: String, mimeType: String, data: Data) {
        self.name = name
        self.filename = filename
        self.mimeType = mimeType
        self.data = data
    }
}

public struct MultipartFormData: Sendable {
    public let boundary: String
    private var parts: [MultipartPart] = []

    public init(boundary: String = "KairoBoundary-\(UUID().uuidString)") {
        self.boundary = boundary
    }

    public var contentTypeHeader: String {
        "multipart/form-data; boundary=\(boundary)"
    }

    public mutating func append(name: String, value: String) {
        parts.append(MultipartPart(name: name, value: value))
    }

    public mutating func appendFile(name: String, filename: String, mimeType: String, data: Data) {
        parts.append(MultipartPart(name: name, filename: filename, mimeType: mimeType, data: data))
    }

    public func encode() -> Data {
        var body = Data()
        let lineBreak = "\r\n"

        for part in parts {
            body.append(Data("--\(boundary)\(lineBreak)".utf8))
            if let filename = part.filename {
                let safeFilename = filename.replacingOccurrences(of: "\"", with: "_")
                body.append(
                    Data("Content-Disposition: form-data; name=\"\(part.name)\"; filename=\"\(safeFilename)\"\(lineBreak)".utf8)
                )
                if let mimeType = part.mimeType {
                    body.append(Data("Content-Type: \(mimeType)\(lineBreak)".utf8))
                }
            } else {
                body.append(Data("Content-Disposition: form-data; name=\"\(part.name)\"\(lineBreak)".utf8))
            }
            body.append(Data(lineBreak.utf8))
            body.append(part.data)
            body.append(Data(lineBreak.utf8))
        }

        body.append(Data("--\(boundary)--\(lineBreak)".utf8))
        return body
    }
}
