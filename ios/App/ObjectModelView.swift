import SwiftUI
import SceneKit

/// Chargement et cadrage d'un modèle scanné (USDZ), communs à la vue 3D et aux vignettes.
enum ObjectScene {
    enum Style: String, CaseIterable { case photo = "Couleurs", shape = "Forme" }

    struct Loaded {
        let stage: OrbitStage
        fileprivate let original: [(SCNGeometry, [SCNMaterial])]

        /// Couleurs scannées, ou forme seule en gris pour repérer trous et déformations.
        func apply(_ style: Style) {
            for (geometry, materials) in original {
                geometry.materials = style == .photo ? materials : [ObjectScene.clay]
            }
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
        // Lumière d'ambiance, complétée par l'éclairage par défaut qui suit la caméra : un objet clair garde son relief.
        let ambient = SCNNode()
        ambient.light = SCNLight()
        ambient.light?.type = .ambient
        ambient.light?.intensity = 300
        scene.rootNode.addChildNode(ambient)
        // Vue de trois quarts, avec la marge pour tourner autour sans rien couper.
        let stage = OrbitStage(scene: scene, min: SIMD3(lo.x, lo.y, lo.z), max: SIMD3(hi.x, hi.y, hi.z),
                               directions: [SIMD3(0.6, 0.45, 1)])
        return Loaded(stage: stage, original: original)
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
                OrbitSceneView(stage: model.stage, resetCount: resetCount)
                    .id(url)
                    .onChange(of: style) { _, new in model.apply(new) }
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
            loaded?.apply(style)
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
        model.stage.scene.background.contents = UIColor(Theme.sand2)
        renderer.autoenablesDefaultLighting = true
        renderer.scene = model.stage.scene
        renderer.pointOfView = model.stage.camera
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
