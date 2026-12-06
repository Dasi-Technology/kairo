import Foundation
import KairoNetworking

public enum FileExportService {
    /// Writes a downloaded binary file (Payroll CSV/TXT or ERP CSV) to a clean temporary URL for `ShareLink` / `QuickLook`.
    public static func writeTemporaryExport(_ file: DownloadedFile) throws -> URL {
        let safeName = file.filename
            .replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("kairo-exports", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let targetURL = directory.appendingPathComponent(safeName)
        try file.data.write(to: targetURL, options: .atomic)
        return targetURL
    }
}
