import SwiftUI
import ARKit
import RealityKit

/// Mesure point à point : viser avec le réticule, ajouter des points.
final class MeasureModel: ObservableObject {
    let arView = ARView(frame: .zero)
    let tracker = AimTracker()
    @Published var points: [SIMD3<Float>] = []
    @Published var message = "Visez un point, puis ajoutez-le"
    private var anchors: [AnchorEntity] = []
    /// Trait tendu entre le dernier point posé et le point visé.
    private var liveLine: (anchor: AnchorEntity, line: ModelEntity)?

    func start() {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) {
            config.sceneReconstruction = .mesh
        }
        arView.session.run(config)
        tracker.start(arView) { [weak self] target in self?.updateLiveLine(to: target) }
    }

    func stop() {
        tracker.stop()
        arView.session.pause()
    }

    var lastSegment: Float? {
        guard points.count >= 2 else { return nil }
        return simd_distance(points[points.count - 2], points[points.count - 1])
    }

    var total: Float {
        guard points.count >= 2 else { return 0 }
        return (1..<points.count).reduce(0) { $0 + simd_distance(points[$1 - 1], points[$1]) }
    }

    func addPoint() {
        guard let p = tracker.aim()?.point else {
            message = "Aucune surface détectée, bougez un peu l'iPhone"
            return
        }
        let anchor = AnchorEntity(world: p)
        let sphere = ModelEntity(mesh: .generateSphere(radius: 0.008),
                                 materials: [SimpleMaterial(color: .systemYellow, isMetallic: false)])
        anchor.addChild(sphere)
        if let last = points.last {
            let line = Self.makeLine(color: .systemYellow)
            Self.stretch(line, from: last - p, to: .zero)
            anchor.addChild(line)
        }
        arView.scene.addAnchor(anchor)
        anchors.append(anchor)
        points.append(p)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        if let d = lastSegment {
            message = "Segment : \(fmt(d * 100, "cm", digits: 1))   Total : \(fmt(total, "m"))"
        } else {
            message = "Premier point posé"
        }
    }

    func reset() {
        anchors.forEach { arView.scene.removeAnchor($0) }
        anchors.removeAll()
        points.removeAll()
        updateLiveLine(to: nil)
        message = "Visez un point, puis ajoutez-le"
    }

    private func updateLiveLine(to target: SIMD3<Float>?) {
        guard let last = points.last, let target else {
            liveLine?.anchor.isEnabled = false
            return
        }
        if liveLine == nil {
            let anchor = AnchorEntity(world: .zero)
            let line = Self.makeLine(color: .white)
            anchor.addChild(line)
            arView.scene.addAnchor(anchor)
            liveLine = (anchor, line)
        }
        liveLine?.anchor.isEnabled = true
        if let line = liveLine?.line { Self.stretch(line, from: last, to: target) }
    }

    private static func makeLine(color: UIColor) -> ModelEntity {
        ModelEntity(mesh: .generateBox(size: 1), materials: [UnlitMaterial(color: color)])
    }

    /// Étire un cube unité en un trait de 3 mm d'épaisseur entre deux points.
    private static func stretch(_ line: ModelEntity, from a: SIMD3<Float>, to b: SIMD3<Float>) {
        let length = simd_distance(a, b)
        line.isEnabled = length > 0.005
        guard line.isEnabled else { return }
        var direction = (b - a) / length
        if direction.z < 0 { direction = -direction } // évite la rotation indéfinie à 180°
        line.position = (a + b) / 2
        line.orientation = simd_quatf(from: SIMD3<Float>(0, 0, 1), to: direction)
        line.scale = SIMD3<Float>(0.003, 0.003, length)
    }
}

struct ARViewContainer: UIViewRepresentable {
    let model: MeasureModel
    func makeUIView(context: Context) -> ARView { model.arView }
    func updateUIView(_ uiView: ARView, context: Context) {}
}

struct MeasureView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var model = MeasureModel()
    @State private var showHelp = false

    var body: some View {
        ZStack {
            ARViewContainer(model: model).ignoresSafeArea()
            ReticleOverlay(tracker: model.tracker, origin: model.points.last)
            VStack {
                HStack {
                    Button { model.stop(); dismiss() } label: { Image(systemName: "xmark").font(.headline.bold()).frame(width: 40, height: 40) }
                        .buttonStyle(.candySky)
                        .accessibilityLabel("Fermer")
                    Spacer()
                    HelpButton(isPresented: $showHelp)
                }
                .padding()
                Text(model.message)
                    .font(.headline)
                    .foregroundStyle(Theme.skyInk)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    .padding(.horizontal)
                Spacer()
                HStack(spacing: 16) {
                    Button("Effacer") { model.reset() }
                        .buttonStyle(.candySky)
                    Button("Ajouter un point") { model.addPoint() }
                        .buttonStyle(.candySun)
                }
                .controlSize(.large)
                .padding(.bottom, 40)
            }
            .upright()
        }
        .visualHelp(.measure, current: min(model.points.count, 2), isPresented: $showHelp)
        .tracksDeviceFlip()
        .keepsScreenAwake()
        .onAppear { model.start() }
        .onDisappear { model.stop() }
    }
}
