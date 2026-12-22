import SwiftUI
import ARKit
import RealityKit
import Combine

/// Suit à chaque image la surface visée au centre de l'écran et anime le réticule.
final class AimTracker: ObservableObject {
    @Published private(set) var state = ReticleState()
    @Published private(set) var spin: Float = 0
    /// Point visé, dans le repère du monde. `nil` si aucune surface n'est trouvée.
    @Published private(set) var target: SIMD3<Float>?

    private weak var arView: ARView?
    private var subscription: Cancellable?
    private var onUpdate: ((SIMD3<Float>?) -> Void)?
    private var worldNormal: SIMD3<Float>?
    private var smoothNormal: SIMD3<Float>?
    private var worldAxis: SIMD3<Float>?
    private var lostTime: Float = 0
    private var frameCount = 0
    private let haptic = UISelectionFeedbackGenerator()

    func start(_ arView: ARView, onUpdate: ((SIMD3<Float>?) -> Void)? = nil) {
        stop()
        self.arView = arView
        self.onUpdate = onUpdate
        subscription = arView.scene.subscribe(to: SceneEvents.Update.self) { [weak self] event in
            self?.update(dt: Float(event.deltaTime))
        }
    }

    func stop() {
        subscription?.cancel()
        subscription = nil
        onUpdate = nil
        worldNormal = nil
        smoothNormal = nil
        worldAxis = nil
        target = nil
        lostTime = 0
        state = ReticleState()
    }

    /// Point et normale de la surface au centre exact de l'écran.
    func aim() -> (point: SIMD3<Float>, normal: SIMD3<Float>)? {
        guard let arView, !arView.bounds.isEmpty else { return nil }
        let center = CGPoint(x: arView.bounds.midX, y: arView.bounds.midY)
        guard let hit = arView.raycast(from: center, allowing: .estimatedPlane, alignment: .any).first else { return nil }
        let point = hit.worldTransform.position
        var normal = hit.worldTransform.yAxis
        // Près d'un plan déjà reconnu (mur, sol), sa normale est plus stable que l'estimation locale.
        if let plane = arView.raycast(from: center, allowing: .existingPlaneGeometry, alignment: .any).first,
           simd_distance(plane.worldTransform.position, point) < 0.03 {
            normal = plane.worldTransform.yAxis
        }
        guard simd_length(normal) > 0.5 else { return nil }
        return (point, simd_normalize(normal))
    }

    private func update(dt: Float) {
        guard let arView, let camera = arView.session.currentFrame?.camera else { return }
        let orientation = arView.window?.windowScene?.interfaceOrientation ?? .portrait
        let view = camera.viewMatrix(for: orientation)
        let toScreen = simd_float3x3(view.columns.0.xyz, view.columns.1.xyz, view.columns.2.xyz)

        // Une visée toutes les deux images suffit, le lissage se fait à chaque image.
        frameCount += 1
        if frameCount % 2 == 0 {
            if let hit = aim() {
                // La normale doit pointer vers l'iPhone.
                let toCamera = camera.transform.position - hit.point
                worldNormal = simd_dot(hit.normal, toCamera) < 0 ? -hit.normal : hit.normal
                target = hit.point
                lostTime = 0
            } else {
                // Perte brève tolérée, pour que le cercle ne clignote pas.
                lostTime += dt * 2
                if lostTime > 0.25 { worldNormal = nil; target = nil }
            }
            onUpdate?(target)
        }

        var next = state
        let ease = 1 - exp(-dt / 0.08)
        if let goal = worldNormal {
            var n = smoothNormal ?? toScreen.transpose * SIMD3<Float>(0, 0, 1)
            n += (goal - n) * ease
            n = simd_length(n) > 0.05 ? simd_normalize(n) : goal
            smoothNormal = n
            // L'axe précédent est reporté dans la nouvelle surface : aucun saut entre mur et sol.
            var axis = worldAxis ?? toScreen.transpose * SIMD3<Float>(1, 0, 0)
            axis -= n * simd_dot(axis, n)
            if simd_length(axis) < 0.05 {
                axis = simd_cross(n, abs(n.y) < 0.9 ? SIMD3<Float>(0, 1, 0) : SIMD3<Float>(1, 0, 0))
            }
            axis = simd_normalize(axis)
            worldAxis = axis
            next.normal = toScreen * n
            next.axis = toScreen * axis
            next.phase = ReticleState.phase(tilt: ReticleState.tilt(of: next.normal), previous: state.phase)
        } else {
            // Aucune surface : le cercle revient à plat face à l'écran et tourne lentement.
            smoothNormal = nil
            worldAxis = nil
            next.normal = SIMD3(0, 0, 1)
            next.axis = SIMD3(1, 0, 0)
            next.phase = .searching
        }
        let searching = next.phase == .searching
        next.presence += ((searching ? 0 : 1) - next.presence) * ease
        next.closure += ((next.phase == .aligned ? 1 : 0) - next.closure) * ease
        if searching {
            if !UIAccessibility.isReduceMotionEnabled { spin = (spin + dt * 1.2).truncatingRemainder(dividingBy: 2 * .pi) }
        } else if spin != 0 {
            spin = 0
        }
        if next.phase == .aligned, state.phase != .aligned { haptic.selectionChanged() }
        if next != state { state = next }
    }
}

/// Réticule branché sur la visée, centré sur l'écran entier comme le rayon de mesure.
struct ReticleOverlay: View {
    @ObservedObject var tracker: AimTracker
    /// Dernier point posé, pour afficher la distance en direct.
    var origin: SIMD3<Float>?

    var body: some View {
        ReticleHUD(state: tracker.state, spin: tracker.spin, liveDistance: distance)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ignoresSafeArea()
            .allowsHitTesting(false)
    }

    private var distance: Float? {
        guard let origin, let target = tracker.target else { return nil }
        return simd_distance(origin, target)
    }
}

private extension SIMD4 where Scalar == Float {
    var xyz: SIMD3<Float> { SIMD3(x, y, z) }
}

private extension simd_float4x4 {
    var position: SIMD3<Float> { columns.3.xyz }
    var yAxis: SIMD3<Float> { columns.1.xyz }
}
