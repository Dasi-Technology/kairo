import AuthenticationServices
import Foundation
import UIKit

/// Launches external Payku Checkout URLs inside `ASWebAuthenticationSession` and intercepts
/// the custom `kairo://payku/return?payku_order=...` callback cleanly.
@MainActor
public final class WebAuthSessionService: NSObject, ASWebAuthenticationPresentationContextProviding {
    public static let shared = WebAuthSessionService()

    private var activeSession: ASWebAuthenticationSession?

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        if let keyWindow = scenes.flatMap(\.windows).first(where: \.isKeyWindow) {
            return keyWindow
        }
        if let anyWindow = scenes.flatMap(\.windows).first {
            return anyWindow
        }
        return UIWindow(windowScene: scenes[0])
    }

    /// Opens a URL and waits for callback on `callbackScheme` (e.g. `"kairo"`).
    /// Returns the callback `URL` if redirected, or `nil` if the user closed the sheet manually.
    public func openCheckout(url: URL, callbackScheme: String = "kairo") async -> URL? {
        await withCheckedContinuation { continuation in
            let session = ASWebAuthenticationSession(
                url: url,
                callback: .customScheme(callbackScheme)
            ) { [weak self] callbackURL, _ in
                Task { @MainActor in
                    self?.activeSession = nil
                    continuation.resume(returning: callbackURL)
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.activeSession = session
            if !session.start() {
                self.activeSession = nil
                continuation.resume(returning: nil)
            }
        }
    }
}
