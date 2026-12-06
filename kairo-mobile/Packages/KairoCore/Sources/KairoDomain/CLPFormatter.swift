import Foundation

public enum CLPFormatter {
    private static let monthsCL = [
        "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
        "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
    ]

    private static let shortMonthsCL = [
        "ene", "feb", "mar", "abr", "may", "jun",
        "jul", "ago", "sept", "oct", "nov", "dic",
    ]

    /// Formats an integer CLP amount with Chilean dot separators (e.g. `$1.250.000`, `-$42.990`).
    /// Never uses floating-point arithmetic.
    public static func formatCLP(_ amount: Int) -> String {
        let sign = amount < 0 ? "-" : ""
        let absValue: UInt64 = amount == Int.min
            ? UInt64(Int.max) + 1
            : UInt64(abs(amount))
        let digits = String(absValue)
        var grouped = ""
        for (index, ch) in digits.reversed().enumerated() {
            if index > 0 && index % 3 == 0 {
                grouped.append(".")
            }
            grouped.append(ch)
        }
        return "\(sign)$\(String(grouped.reversed()))"
    }

    /// Formats a `Date` in Chilean UTC short style (e.g. `06 dic 2026`).
    public static func formatDateCL(_ date: Date?) -> String {
        guard let date else { return "—" }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt
        let comps = calendar.dateComponents([.day, .month, .year], from: date)
        guard let day = comps.day, let month = comps.month, let year = comps.year,
              month >= 1 && month <= 12 else {
            return "—"
        }
        let dayStr = day < 10 ? "0\(day)" : "\(day)"
        return "\(dayStr) \(shortMonthsCL[month - 1]) \(year)"
    }

    /// Formats an ISO-8601 date or `YYYY-MM-DD` string in Chilean UTC short style.
    public static func formatDateCL(_ isoString: String?) -> String {
        guard let isoString, !isoString.isEmpty else { return "—" }
        guard let date = parseISODate(isoString) else { return "—" }
        return formatDateCL(date)
    }

    /// Parses ISO-8601 timestamps (with or without fractional seconds) and `YYYY-MM-DD`.
    public static func parseISODate(_ raw: String) -> Date? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let isoFractional = ISO8601DateFormatter()
        isoFractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = isoFractional.date(from: trimmed) {
            return d
        }

        let isoPlain = ISO8601DateFormatter()
        isoPlain.formatOptions = [.withInternetDateTime]
        if let d = isoPlain.date(from: trimmed) {
            return d
        }

        if trimmed.count >= 10 {
            let prefix = String(trimmed.prefix(10))
            let parts = prefix.split(separator: "-")
            if parts.count == 3,
               let y = Int(parts[0]),
               let m = Int(parts[1]),
               let d = Int(parts[2]) {
                var cal = Calendar(identifier: .gregorian)
                cal.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt
                return cal.date(from: DateComponents(year: y, month: m, day: d, hour: 12))
            }
        }

        return nil
    }

    /// Formats a reconciliation period key (`"2026-12"` → `"Diciembre 2026"`, `"ALL"` → `"Todos los períodos"`).
    public static func formatPeriodLabel(_ periodKey: String) -> String {
        if periodKey == "ALL" { return "Todos los períodos" }
        let parts = periodKey.split(separator: "-")
        guard parts.count == 2,
              let month = Int(parts[1]),
              month >= 1 && month <= 12 else {
            return periodKey
        }
        return "\(monthsCL[month - 1]) \(parts[0])"
    }
}
