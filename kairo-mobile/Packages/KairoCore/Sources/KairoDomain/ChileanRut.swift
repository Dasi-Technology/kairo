import Foundation

public struct RutValidationResult: Equatable, Sendable {
    public let valid: Bool
    public let formatted: String
    public let reason: String?

    public init(valid: Bool, formatted: String, reason: String? = nil) {
        self.valid = valid
        self.formatted = formatted
        self.reason = reason
    }
}

public enum ChileanRut {
    /// Strips all characters except digits and K/k, returning an uppercase cleaned RUT.
    public static func clean(_ raw: String) -> String {
        raw.unicodeScalars
            .filter { scalar in
                (scalar >= "0" && scalar <= "9") || scalar == "k" || scalar == "K"
            }
            .map { String($0).uppercased() }
            .joined()
    }

    /// Formats a RUT string as `XX.XXX.XXX-X` (or returns trimmed raw if shorter than 2 chars).
    public static func format(_ raw: String) -> String {
        let cleaned = clean(raw)
        guard cleaned.count >= 2 else {
            return raw.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let dv = String(cleaned.suffix(1))
        let body = String(cleaned.dropLast())

        var reversedGrouped = ""
        for (index, ch) in body.reversed().enumerated() {
            if index > 0 && index % 3 == 0 {
                reversedGrouped.append(".")
            }
            reversedGrouped.append(ch)
        }
        let formattedBody = String(reversedGrouped.reversed())
        return "\(formattedBody)-\(dv)"
    }

    /// Deterministic Chilean RUT validation using Módulo 11 (exact parity with `validateRutMod11`).
    public static func validateMod11(_ rawRut: String) -> RutValidationResult {
        let cleaned = clean(rawRut)
        guard cleaned.count >= 7 && cleaned.count <= 9 else {
            return RutValidationResult(
                valid: false,
                formatted: rawRut,
                reason: "Largo de RUT inválido (debe tener entre 7 y 9 caracteres)."
            )
        }

        let body = String(cleaned.dropLast())
        let dv = String(cleaned.suffix(1))

        guard body.allSatisfy({ $0.isASCII && $0.isNumber }) else {
            return RutValidationResult(
                valid: false,
                formatted: rawRut,
                reason: "Cuerpo de RUT no numérico."
            )
        }

        var sum = 0
        var multiplier = 2
        for ch in body.reversed() {
            if let digit = ch.wholeNumberValue {
                sum += digit * multiplier
            }
            multiplier = multiplier == 7 ? 2 : multiplier + 1
        }

        let remainder = 11 - (sum % 11)
        let expectedDv: String
        switch remainder {
        case 11: expectedDv = "0"
        case 10: expectedDv = "K"
        default: expectedDv = String(remainder)
        }

        let formatted = format(cleaned)
        if dv != expectedDv {
            return RutValidationResult(
                valid: false,
                formatted: formatted,
                reason: "Dígito verificador inválido (esperado \(expectedDv), recibido \(dv))."
            )
        }

        return RutValidationResult(valid: true, formatted: formatted)
    }
}
