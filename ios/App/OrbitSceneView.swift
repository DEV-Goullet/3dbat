import SwiftUI
import SceneKit

/// Scène à regarder de l'extérieur, avec sa caméra et son cadrage. Sert aux objets scannés et au logement.
final class OrbitStage {
    let scene: SCNScene
    let camera = SCNNode()
    /// Point autour duquel on tourne, au centre de l'image après un cadrage.
    private(set) var target: SIMD3<Float>
    private let center: SIMD3<Float>
    private let radius: Float
    private let directions: [SIMD3<Float>]
    private let points: [SIMD3<Float>]
    /// Hauteur du regard au-dessus de l'horizon, en radians : bornée, la vue ne passe jamais à l'envers.
    private let pitchRange: ClosedRange<Float>
    private var yaw: Float = 0
    private var pitch: Float = 0
    private var distance: Float = 1
    /// La vue a été tournée, déplacée ou zoomée depuis le dernier cadrage.
    private(set) var moved = false

    private static let slope = tan(Float.pi / 9)

    /// `directions` : points de vue possibles, celui qui montre le sujet le plus grand est retenu selon l'écran.
    /// `points` : contour à cadrer au plus près ; vide, on garde la marge pour tourner sans rien couper.
    init(scene: SCNScene, min lo: SIMD3<Float>, max hi: SIMD3<Float>, directions: [SIMD3<Float>], points: [SIMD3<Float>] = [],
         pitchRange: ClosedRange<Float> = -1.5...1.5) {
        self.pitchRange = pitchRange
        self.scene = scene
        center = (lo + hi) / 2
        target = center
        radius = simd_length(hi - lo) / 2
        self.directions = directions.map { simd_normalize($0) }
        self.points = points
        camera.camera = SCNCamera()
        camera.camera?.automaticallyAdjustsZRange = true
        scene.rootNode.addChildNode(camera)
        frameCamera(aspect: 1)
    }

    /// Replace la caméra pour que le sujet entier tienne dans le cadre.
    func frameCamera(aspect: CGFloat) {
        setLens(aspect: aspect)
        moved = false
        let views = directions.map { fit(from: $0, aspect: Float(aspect)) }
        guard let best = views.min(by: { $0.distance < $1.distance }) else { return }
        target = best.target
        yaw = atan2(best.direction.x, best.direction.z)
        pitch = asin(best.direction.y)
        distance = best.distance
        placeCamera()
    }

    /// Adapte l'objectif à la forme de l'écran, sans toucher au point de vue.
    func setLens(aspect: CGFloat) {
        camera.camera?.fieldOfView = 40
        camera.camera?.projectionDirection = aspect < 1 ? .horizontal : .vertical
    }

    /// Tourne autour du sujet, qui suit le doigt. `move` en points d'écran.
    func orbit(_ move: CGPoint) {
        moved = true
        yaw -= Float(move.x) * 0.008
        pitch = min(max(pitch + Float(move.y) * 0.008, pitchRange.lowerBound), pitchRange.upperBound)
        placeCamera()
    }

    /// Fait glisser le sujet dans le plan de l'écran, sans jamais le perdre de vue.
    func pan(_ move: CGPoint, in size: CGSize) {
        let side = Float(min(size.width, size.height))
        guard side > 0 else { return }
        slide(move, meters: 2 * distance * Self.slope / side)
    }

    /// `meters` : mètres par point d'écran.
    private func slide(_ move: CGPoint, meters: Float) {
        moved = true
        let direction = self.direction
        let right = simd_normalize(simd_cross(SIMD3(0, 1, 0), direction))
        let up = simd_cross(direction, right)
        var offset = target - center
        offset -= right * (Float(move.x) * meters)
        offset += up * (Float(move.y) * meters)
        let length = simd_length(offset)
        target = center + (length > radius ? offset * (radius / length) : offset)
        placeCamera()
    }

    /// `scale` > 1 rapproche. Ce qui se trouve sous `point` y reste : on zoome vers l'endroit visé.
    func zoom(_ scale: CGFloat, at point: CGPoint, in size: CGSize) {
        let side = Float(min(size.width, size.height))
        guard scale > 0, side > 0 else { return }
        let before = distance
        distance = min(max(distance / Float(scale), radius * 0.15), radius * 10)
        slide(CGPoint(x: size.width / 2 - point.x, y: size.height / 2 - point.y), meters: 2 * (before - distance) * Self.slope / side)
    }

    private var direction: SIMD3<Float> {
        SIMD3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
    }

    private func placeCamera() {
        camera.simdPosition = target + direction * distance
        camera.simdOrientation = simd_quatf(angle: yaw, axis: SIMD3(0, 1, 0)) * simd_quatf(angle: -pitch, axis: SIMD3(1, 0, 0))
    }

    private func fit(from direction: SIMD3<Float>, aspect: Float) -> (direction: SIMD3<Float>, target: SIMD3<Float>, distance: Float) {
        guard !points.isEmpty else { return (direction, center, radius / sin(Float.pi / 9) * 1.05) }
        let slopeX = aspect < 1 ? Self.slope : Self.slope * aspect
        let slopeY = aspect < 1 ? Self.slope / aspect : Self.slope
        let right = simd_normalize(simd_cross(SIMD3(0, 1, 0), direction))
        let up = simd_cross(direction, right)
        var aim = center, distance = radius * 3
        // La perspective décale le sujet : on recentre puis on ajuste la distance, quelques fois suffisent.
        for _ in 0..<6 {
            var lo = SIMD2<Float>(repeating: .greatestFiniteMagnitude), hi = -lo
            for p in points {
                let v = p - aim
                let depth = max(distance - simd_dot(v, direction), 0.1)
                let q = SIMD2<Float>(simd_dot(v, right) / depth, simd_dot(v, up) / depth)
                lo = simd_min(lo, q); hi = simd_max(hi, q)
            }
            let mid = (lo + hi) / 2 * distance
            aim += right * mid.x + up * mid.y
            distance = points.reduce(0) { d, p in
                let v = p - aim
                return max(d, abs(simd_dot(v, right)) / slopeX + simd_dot(v, direction), abs(simd_dot(v, up)) / slopeY + simd_dot(v, direction))
            }
        }
        return (direction, aim, distance * 1.12)
    }
}

/// Vue SceneKit : un doigt pour tourner, deux pour déplacer, pincer ou toucher deux fois pour zoomer.
struct OrbitSceneView: UIViewRepresentable {
    let stage: OrbitStage
    let resetCount: Int
    var zoomStep = ZoomStep()
    var label = "Modèle 3D"
    var delegate: SCNSceneRendererDelegate?
    var onResize: (CGSize) -> Void = { _ in }
    var onReady: (SCNView) -> Void = { _ in }
    var onTap: ((SCNView, CGPoint) -> Void)?

    /// Dernier appui sur un bouton de zoom.
    struct ZoomStep: Equatable {
        private(set) var count = 0
        private(set) var factor: CGFloat = 1
        mutating func advance(by factor: CGFloat) { count += 1; self.factor = factor }
    }

    final class StageView: SCNView, UIGestureRecognizerDelegate {
        var stage: OrbitStage?
        var resetCount = 0
        var zoomStep = ZoomStep()
        var onResize: (CGSize) -> Void = { _ in }
        var onTap: ((SCNView, CGPoint) -> Void)?
        private var framedSize = CGSize.zero
        private let glide = ZoomGlide()

        func frameModel() {
            glide.stop()
            guard let stage, bounds.width > 0, bounds.height > 0 else { return }
            framedSize = bounds.size
            onResize(bounds.size)
            stage.frameCamera(aspect: bounds.width / bounds.height)
            pointOfView = stage.camera
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard bounds.size != framedSize else { return }
            guard let stage, stage.moved, bounds.width > 0, bounds.height > 0 else { return frameModel() }
            // Le cadre change (panneau qui s'agrandit, écran tourné) : on garde le point de vue choisi.
            framedSize = bounds.size
            onResize(bounds.size)
            stage.setLens(aspect: bounds.width / bounds.height)
        }

        func zoom(by factor: CGFloat, at point: CGPoint) {
            glide.run(factor) { [weak self] step in
                guard let self else { return }
                stage?.zoom(step, at: point, in: bounds.size)
            }
        }

        private var turn = UIPanGestureRecognizer()
        private var slide = UIPanGestureRecognizer()
        private var pinch = UIPinchGestureRecognizer()

        func addGestures() {
            turn = UIPanGestureRecognizer(target: self, action: #selector(turned))
            turn.maximumNumberOfTouches = 1
            slide = UIPanGestureRecognizer(target: self, action: #selector(slid))
            slide.minimumNumberOfTouches = 2
            slide.maximumNumberOfTouches = 2
            pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched))
            for g in [turn, slide, pinch] as [UIGestureRecognizer] {
                g.delegate = self
                addGestureRecognizer(g)
            }
            let double = UITapGestureRecognizer(target: self, action: #selector(doubleTapped))
            double.numberOfTapsRequired = 2
            addGestureRecognizer(double)
        }

        /// Déplacer et zoomer se font dans le même geste, et un second doigt peut se poser pendant une rotation.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            other.view === self && other.delegate === self
        }

        @objc private func turned(_ g: UIPanGestureRecognizer) {
            let twoFingers = ([slide, pinch] as [UIGestureRecognizer]).contains { $0.state == .began || $0.state == .changed }
            if !twoFingers { stage?.orbit(g.translation(in: self)) }
            g.setTranslation(.zero, in: self)
        }

        @objc private func slid(_ g: UIPanGestureRecognizer) {
            stage?.pan(g.translation(in: self), in: bounds.size)
            g.setTranslation(.zero, in: self)
        }

        @objc private func pinched(_ g: UIPinchGestureRecognizer) {
            glide.stop()
            // Un doigt levé avant l'autre : le milieu du geste saute, on ne le suit plus.
            if g.numberOfTouches >= 2 { stage?.zoom(g.scale, at: g.location(in: self), in: bounds.size) }
            g.scale = 1
        }

        @objc private func doubleTapped(_ g: UITapGestureRecognizer) { zoom(by: ZoomGlide.step, at: g.location(in: self)) }

        @objc func tapped(_ g: UITapGestureRecognizer) { onTap?(self, g.location(in: self)) }
    }

    func makeUIView(context: Context) -> StageView {
        let v = StageView()
        v.backgroundColor = .clear
        v.antialiasingMode = .multisampling4X
        v.autoenablesDefaultLighting = true
        v.addGestures()
        // La première image peut manquer tant que les matériaux se préparent : on redessine sans attendre un geste.
        v.rendersContinuously = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak v] in v?.rendersContinuously = false }
        v.stage = stage
        v.onResize = onResize
        v.delegate = delegate
        v.scene = stage.scene
        v.resetCount = resetCount
        v.zoomStep = zoomStep
        if onTap != nil {
            v.addGestureRecognizer(UITapGestureRecognizer(target: v, action: #selector(StageView.tapped)))
        }
        v.isAccessibilityElement = true
        v.accessibilityLabel = label
        onReady(v)
        return v
    }

    func updateUIView(_ v: StageView, context: Context) {
        v.onTap = onTap
        if v.resetCount != resetCount {
            v.resetCount = resetCount
            v.frameModel()
        }
        if v.zoomStep != zoomStep {
            v.zoomStep = zoomStep
            v.zoom(by: zoomStep.factor, at: CGPoint(x: v.bounds.midX, y: v.bounds.midY))
        }
    }
}
