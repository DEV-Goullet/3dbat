import SwiftUI
import CoreMotion

// Interface lisible quand l'appareil est tenu tête en bas.
// iOS ne propose pas l'orientation « portrait inversé » sur les iPhone sans bouton principal : on lit donc la
// gravité et on tourne nous-mêmes les textes et les boutons. L'image de la caméra, elle, ne doit pas tourner :
// capteur et écran sont solidaires, elle reste toujours alignée avec la réalité.

/// Indique si l'interface doit être retournée de 180° pour rester lisible.
final class DeviceFlip: ObservableObject {
    static let shared = DeviceFlip()

    @Published var flipped = false
    private let motion = CMMotionManager()
    private var users = 0
    private var upsideDown = false
    private var streak = 0

    func begin() {
        users += 1
        guard users == 1, motion.isDeviceMotionAvailable else { return }
        motion.deviceMotionUpdateInterval = 0.1
        motion.startDeviceMotionUpdates(to: .main) { [weak self] m, _ in
            if let g = m?.gravity { self?.update(x: g.x, y: g.y) }
        }
    }

    func end() {
        users = max(0, users - 1)
        guard users == 0 else { return }
        motion.stopDeviceMotionUpdates()
        streak = 0
    }

    /// Appareil tête en bas ? Presque à plat (visée vers le sol) ou de côté, on garde l'état précédent.
    static func isUpsideDown(x: Double, y: Double, previous: Bool) -> Bool {
        guard abs(y) > 0.3, abs(y) > abs(x) else { return previous }
        return y > 0
    }

    private func update(x: Double, y: Double) {
        // Le changement doit durer 0,3 s, pour ne pas basculer sur un geste brusque.
        if Self.isUpsideDown(x: x, y: y, previous: upsideDown) != upsideDown {
            streak += 1
            if streak >= 3 { upsideDown.toggle(); streak = 0 }
        } else {
            streak = 0
        }
        // Sur iPad, le système peut avoir déjà tourné l'interface.
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        let next: Bool
        switch scene?.interfaceOrientation {
        case .portraitUpsideDown: next = !upsideDown
        case .landscapeLeft, .landscapeRight: next = false
        default: next = upsideDown
        }
        if next != flipped { flipped = next }
    }
}

private struct UprightAngleKey: EnvironmentKey { static let defaultValue: Double = 0 }

extension EnvironmentValues {
    /// Rotation à appliquer aux éléments d'interface, en degrés : 0 ou 180.
    var uprightAngle: Double {
        get { self[UprightAngleKey.self] }
        set { self[UprightAngleKey.self] = newValue }
    }
}

private struct TracksDeviceFlip: ViewModifier {
    let paused: Bool
    @ObservedObject private var flip = DeviceFlip.shared

    func body(content: Content) -> some View {
        content
            .environment(\.uprightAngle, flip.flipped && !paused ? 180 : 0)
            .animation(.easeInOut(duration: 0.3), value: flip.flipped)
            .onAppear { flip.begin() }
            .onDisappear { flip.end() }
    }
}

private struct Upright: ViewModifier {
    @Environment(\.uprightAngle) private var angle
    func body(content: Content) -> some View { content.rotationEffect(.degrees(angle)) }
}

extension View {
    /// À poser sur l'écran entier : suit la position de l'appareil.
    /// `paused` pendant une saisie, car le clavier d'iOS ne se retourne pas.
    func tracksDeviceFlip(paused: Bool = false) -> some View { modifier(TracksDeviceFlip(paused: paused)) }

    /// À poser sur les textes et boutons, jamais sur l'image de la caméra.
    func upright() -> some View { modifier(Upright()) }
}
