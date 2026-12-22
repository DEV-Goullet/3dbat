import SwiftUI
import SceneKit

/// Scène à regarder de l'extérieur, avec sa caméra et son cadrage. Sert aux objets scannés et au logement.
struct OrbitStage {
    let scene: SCNScene
    let camera: SCNNode
    let center: SIMD3<Float>
    private let half: SIMD3<Float>
    private let directions: [SIMD3<Float>]
    private let tight: Bool

    /// `directions` : points de vue possibles, le plus proche du sujet est retenu selon la forme de l'écran.
    /// `tight` : cadre au plus près la boîte vue de cet angle, sinon garde la marge pour tourner sans rien couper.
    init(scene: SCNScene, min lo: SIMD3<Float>, max hi: SIMD3<Float>, directions: [SIMD3<Float>], tight: Bool = false) {
        self.scene = scene
        center = (lo + hi) / 2
        half = (hi - lo) / 2
        self.directions = directions.map { simd_normalize($0) }
        self.tight = tight
        camera = SCNNode()
        camera.camera = SCNCamera()
        camera.camera?.fieldOfView = 40
        camera.camera?.automaticallyAdjustsZRange = true
        scene.rootNode.addChildNode(camera)
        frameCamera(aspect: 1)
    }

    /// Replace la caméra pour que le sujet entier tienne dans le cadre.
    func frameCamera(aspect: CGFloat) {
        guard let lens = camera.camera else { return }
        lens.fieldOfView = 40
        lens.projectionDirection = aspect < 1 ? .horizontal : .vertical
        let views = directions.map { ($0, distance(from: $0, aspect: Float(aspect))) }
        guard let (direction, distance) = views.min(by: { $0.1 < $1.1 }) else { return }
        camera.simdPosition = center + direction * distance
        camera.look(at: SCNVector3(center))
    }

    private func distance(from direction: SIMD3<Float>, aspect: Float) -> Float {
        let slope = tan(Float.pi / 9)
        guard tight else { return simd_length(half) / sin(Float.pi / 9) * 1.05 }
        let slopeX = aspect < 1 ? slope : slope * aspect
        let slopeY = aspect < 1 ? slope / aspect : slope
        let right = simd_normalize(simd_cross(SIMD3(0, 1, 0), direction))
        let up = simd_cross(direction, right)
        var d: Float = 0
        for sx in [Float(-1), 1] { for sy in [Float(-1), 1] { for sz in [Float(-1), 1] {
            let v = half * SIMD3(sx, sy, sz)
            let toward = simd_dot(v, direction)
            d = max(d, abs(simd_dot(v, right)) / slopeX + toward, abs(simd_dot(v, up)) / slopeY + toward)
        } } }
        return d * 1.06
    }
}

/// Vue SceneKit : un doigt pour tourner, deux pour déplacer, pincer pour zoomer.
struct OrbitSceneView: UIViewRepresentable {
    let stage: OrbitStage
    let resetCount: Int
    var label = "Modèle 3D"
    var delegate: SCNSceneRendererDelegate?
    var onResize: (CGSize) -> Void = { _ in }
    var onReady: (SCNView) -> Void = { _ in }
    var onTap: ((SCNView, CGPoint) -> Void)?

    final class StageView: SCNView {
        var stage: OrbitStage?
        var resetCount = 0
        var onResize: (CGSize) -> Void = { _ in }
        var onTap: ((SCNView, CGPoint) -> Void)?
        private var framedSize = CGSize.zero

        func frameModel() {
            guard let stage, bounds.width > 0, bounds.height > 0 else { return }
            framedSize = bounds.size
            onResize(bounds.size)
            defaultCameraController.stopInertia()
            stage.frameCamera(aspect: bounds.width / bounds.height)
            pointOfView = stage.camera
            defaultCameraController.target = SCNVector3(stage.center)
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            if bounds.size != framedSize { frameModel() }
        }

        @objc func tapped(_ g: UITapGestureRecognizer) { onTap?(self, g.location(in: self)) }
    }

    func makeUIView(context: Context) -> StageView {
        let v = StageView()
        v.backgroundColor = .clear
        v.antialiasingMode = .multisampling4X
        v.autoenablesDefaultLighting = true
        v.allowsCameraControl = true
        v.defaultCameraController.interactionMode = .orbitTurntable
        v.defaultCameraController.minimumVerticalAngle = -89
        v.defaultCameraController.maximumVerticalAngle = 89
        v.stage = stage
        v.onResize = onResize
        v.delegate = delegate
        v.scene = stage.scene
        v.resetCount = resetCount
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
    }
}
