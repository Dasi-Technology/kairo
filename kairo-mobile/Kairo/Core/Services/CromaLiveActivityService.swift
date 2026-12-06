import ActivityKit
import Foundation
import KairoDomain

/// Manages Dynamic Island & Lock Screen Live Activities during async Escudo Croma KYB and Malla Societaria jobs.
@MainActor
public final class CromaLiveActivityService {
    public static let shared = CromaLiveActivityService()

    private var activeActivityIds: [String: String] = [:]

    public func start(
        supplierId: String,
        supplierName: String,
        supplierRut: String,
        jobKind: String
    ) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        let attributes = CromaActivityAttributes(
            supplierName: supplierName,
            supplierRut: supplierRut,
            jobKind: jobKind
        )
        let initial = CromaActivityAttributes.ContentState(
            stageLabel: jobKind == "CROMA_GRAPH" ? "Explorando Malla Societaria…" : "Consultando SII, CMF y PJUD…",
            progress: 0.35
        )
        let content = ActivityContent(state: initial, staleDate: Date().addingTimeInterval(180))

        if let activity = try? Activity.request(
            attributes: attributes,
            content: content,
            pushType: nil
        ) {
            activeActivityIds[supplierId] = activity.id
        }
    }

    public func finish(
        supplierId: String,
        stageLabel: String,
        riskLevel: String? = nil,
        riskScore: Int? = nil
    ) async {
        guard let activityId = activeActivityIds.removeValue(forKey: supplierId) else { return }
        let finalState = CromaActivityAttributes.ContentState(
            stageLabel: stageLabel,
            progress: 1.0,
            riskLevel: riskLevel,
            riskScore: riskScore,
            isFinished: true
        )
        await Self.endActivity(id: activityId, finalState: finalState)
    }

    private nonisolated static func endActivity(
        id: String,
        finalState: CromaActivityAttributes.ContentState
    ) async {
        guard let activity = Activity<CromaActivityAttributes>.activities.first(where: { $0.id == id }) else {
            return
        }
        await activity.end(
            ActivityContent(state: finalState, staleDate: nil),
            dismissalPolicy: .after(Date().addingTimeInterval(20))
        )
    }
}
