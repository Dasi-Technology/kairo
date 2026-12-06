import Foundation

public enum BackgroundJobPoller {
    /// Polls `GET /api/jobs?id=<jobId>` until the job reaches `COMPLETED` or `FAILED`, or task is cancelled.
    public static func waitForJob(
        client: APIClient,
        jobId: String,
        pollInterval: Duration = .seconds(2),
        maxAttempts: Int = 30
    ) async throws -> BackgroundJobDTO {
        var attempt = 0
        while attempt < maxAttempts {
            try Task.checkCancellation()
            let response: SingleJobResponse = try await client.request(
                "/api/jobs",
                queryItems: [URLQueryItem(name: "id", value: jobId)]
            )
            let status = response.job.status.uppercased()
            if status == "COMPLETED" || status == "FAILED" {
                return response.job
            }
            attempt += 1
            try await Task.sleep(for: pollInterval)
        }
        throw APIError.serverError(statusCode: 504, message: "El proceso en segundo plano tardó demasiado.")
    }
}
