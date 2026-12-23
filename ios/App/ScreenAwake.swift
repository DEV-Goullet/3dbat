import SwiftUI

// iOS verrouille l'iPhone quand personne ne touche l'écran, même si la caméra scanne.

/// Garde l'écran allumé tant qu'au moins un écran de scan ou de mesure est ouvert, puis rend la main à iOS.
@MainActor
enum ScreenAwake {
    private static var users = 0

    static func begin() {
        users += 1
        UIApplication.shared.isIdleTimerDisabled = true
    }

    static func end() {
        users = max(0, users - 1)
        UIApplication.shared.isIdleTimerDisabled = users > 0
    }
}

private struct KeepsScreenAwake: ViewModifier {
    @State private var active = false

    func body(content: Content) -> some View {
        content
            .onAppear {
                guard !active else { return }
                active = true
                ScreenAwake.begin()
            }
            .onDisappear {
                guard active else { return }
                active = false
                ScreenAwake.end()
            }
    }
}

extension View {
    /// À poser sur un écran de scan entier.
    func keepsScreenAwake() -> some View { modifier(KeepsScreenAwake()) }
}
