import SwiftUI
import SceneKit

/// Chargement et cadrage d'un modèle scanné (USDZ), communs à la vue 3D et aux vignettes.
enum ObjectScene {
    enum Style: String, CaseIterable { case photo = "Couleurs", shape = "Forme" }

    struct Loaded {
        let scene: SCNScene
        fileprivate let camera: SCNNode
        fileprivate let center: SCNVector3
        fileprivate let radius: Float
        fileprivate let original: [(SCNGeometry, [SCNMaterial])]

        /// Couleurs scannées, ou forme seule en gris pour repérer trous et déformations.
        func apply(_ style: Style) {
            for (geometry, materials) in original {
                geometry.materials = style == .photo ? materials : [ObjectScene.clay]
            }
        }

        /// Replace la caméra de trois quarts, l'objet entier dans le cadre.
        func frameCamera(aspect: CGFloat) {
            guard let lens = camera.camera else { return }
            lens.projectionDirection = aspect < 1 ? .horizontal : .vertical
            let distance = radius / sin(Float(lens.fieldOfView) * .pi / 360) * 1.05
            let direction = simd_normalize(SIMD3<Float>(0.6, 0.45, 1))
            camera.simdPosition = SIMD3(center.x, center.y, center.z) + direction * distance
            camera.look(at: center)
        }
    }

    private static let clay: SCNMaterial = {
        let m = SCNMaterial()
        m.lightingModel = .lambert
        m.diffuse.contents = UIColor(white: 0.62, alpha: 1)
        m.isDoubleSided = true
        return m
    }()

    static func load(_ url: URL) -> Loaded? {
        guard let scene = try? SCNScene(url: url, options: nil) else { return nil }
        var original: [(SCNGeometry, [SCNMaterial])] = []
        scene.rootNode.enumerateHierarchy { node, _ in
            guard let g = node.geometry else { return }
            for m in g.materials { m.lightingModel = .lambert; m.isDoubleSided = true }
            original.append((g, g.materials))
        }
        guard !original.isEmpty else { return nil }
        let (lo, hi) = scene.rootNode.boundingBox
        let size = SIMD3<Float>(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
        guard simd_length(size) > 0 else { return nil }
        let camera = SCNNode()
        camera.camera = SCNCamera()
        camera.camera?.fieldOfView = 40
        camera.camera?.automaticallyAdjustsZRange = true
        scene.rootNode.addChildNode(camera)
        // Lumière d'ambiance, complétée par l'éclairage par défaut qui suit la caméra : un objet clair garde son relief.
        let ambient = SCNNode()
        ambient.light = SCNLight()
        ambient.light?.type = .ambient
        ambient.light?.intensity = 300
        scene.rootNode.addChildNode(ambient)
        let loaded = Loaded(scene: scene, camera: camera,
                            center: SCNVector3((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2),
                            radius: simd_length(size) / 2, original: original)
        loaded.frameCamera(aspect: 1)
        return loaded
    }
}

/// Vue SceneKit : un doigt pour tourner, deux pour déplacer, pincer pour zoomer.
private struct ObjectSceneView: UIViewRepresentable {
    let model: ObjectScene.Loaded
    let style: ObjectScene.Style
    let resetCount: Int

    final class StageView: SCNView {
        var model: ObjectScene.Loaded?
        var resetCount = 0
        private var framedSize = CGSize.zero

        func frameModel() {
            guard let model, bounds.height > 0 else { return }
            framedSize = bounds.size
            defaultCameraController.stopInertia()
            model.frameCamera(aspect: bounds.width / bounds.height)
            pointOfView = model.camera
            defaultCameraController.target = model.center
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            if bounds.size != framedSize { frameModel() }
        }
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
        v.model = model
        v.scene = model.scene
        v.resetCount = resetCount
        v.isAccessibilityElement = true
        v.accessibilityLabel = "Modèle 3D"
        return v
    }

    func updateUIView(_ v: StageView, context: Context) {
        model.apply(style)
        if v.resetCount != resetCount {
            v.resetCount = resetCount
            v.frameModel()
        }
    }
}

/// Modèle 3D manipulable, avec le choix couleurs ou forme et le recentrage.
struct ObjectModelView: View {
    let url: URL
    @State private var model: ObjectScene.Loaded?
    @State private var failed = false
    @State private var style = ObjectScene.Style.photo
    @State private var resetCount = 0

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.sand2)
            if let model {
                ObjectSceneView(model: model, style: style, resetCount: resetCount)
                    .id(url)
                VStack {
                    Text("Glissez pour tourner, pincez pour zoomer")
                        .font(.caption.weight(.semibold)).foregroundStyle(Theme.bark.opacity(0.6))
                        .allowsHitTesting(false)
                    Spacer()
                    HStack(spacing: 10) {
                        Picker("Affichage", selection: $style) {
                            ForEach(ObjectScene.Style.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        Button { resetCount += 1 } label: {
                            Image(systemName: "arrow.counterclockwise").font(.headline)
                                .foregroundStyle(Theme.skyInk).frame(width: 44, height: 44)
                                .background(.white, in: Circle())
                        }
                        .accessibilityLabel("Recentrer")
                    }
                }
                .padding(12)
            } else if failed {
                Text("Le modèle 3D ne peut pas être affiché. Refaites le scan.")
                    .font(.subheadline).foregroundStyle(Theme.bark).multilineTextAlignment(.center).padding()
            } else {
                ProgressView()
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.line, lineWidth: 1))
        .task(id: url) {
            model = nil
            failed = false
            let url = url
            let loaded = await Task.detached(priority: .userInitiated) { ObjectScene.load(url) }.value
            guard !Task.isCancelled else { return }
            model = loaded
            failed = loaded == nil
        }
    }
}

/// Fabrique les vignettes une par une et les garde à côté du modèle.
actor ObjectThumbnailer {
    static let shared = ObjectThumbnailer()
    static func imageURL(for usdz: URL) -> URL { usdz.deletingPathExtension().appendingPathExtension("png") }

    func image(for usdz: URL) -> UIImage? {
        let file = Self.imageURL(for: usdz)
        if let known = UIImage(contentsOfFile: file.path) { return known }
        guard let model = ObjectScene.load(usdz), let device = MTLCreateSystemDefaultDevice() else { return nil }
        let renderer = SCNRenderer(device: device, options: nil)
        model.scene.background.contents = UIColor(Theme.sand2)
        renderer.autoenablesDefaultLighting = true
        renderer.scene = model.scene
        renderer.pointOfView = model.scene.rootNode.childNodes.first { $0.camera != nil }
        let image = renderer.snapshot(atTime: 0, with: CGSize(width: 360, height: 360), antialiasingMode: .multisampling4X)
        try? image.pngData()?.write(to: file, options: .atomic)
        return image
    }
}

struct ObjectThumbnail: View {
    let usdz: URL
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            Theme.sand2
            if let image { Image(uiImage: image).resizable().scaledToFit() }
            else { Image(systemName: "cube.transparent").font(.title).foregroundStyle(Theme.sky) }
        }
        .task(id: usdz) { image = await ObjectThumbnailer.shared.image(for: usdz) }
    }
}
