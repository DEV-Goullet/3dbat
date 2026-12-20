import SwiftUI
import ARKit
import RealityKit

/// Mesure point à point : viser avec la croix, ajouter des points.
final class MeasureModel: ObservableObject {
    let arView = ARView(frame: .zero)
    @Published var points: [SIMD3<Float>] = []
    @Published var message = "Visez un point et touchez « Ajouter un point »"
    private var anchors: [AnchorEntity] = []

    func start() {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) {
            config.sceneReconstruction = .mesh
        }
        arView.session.run(config)
    }

    func stop() { arView.session.pause() }

    var lastSegment: Float? {
        guard points.count >= 2 else { return nil }
        return simd_distance(points[points.count - 2], points[points.count - 1])
    }

    var total: Float {
        guard points.count >= 2 else { return 0 }
        return (1..<points.count).reduce(0) { $0 + simd_distance(points[$1 - 1], points[$1]) }
    }

    func addPoint() {
        let center = CGPoint(x: arView.bounds.midX, y: arView.bounds.midY)
        guard let hit = arView.raycast(from: center, allowing: .estimatedPlane, alignment: .any).first else {
            message = "Aucune surface détectée, bougez un peu l'iPhone"
            return
        }
        let c = hit.worldTransform.columns.3
        let p = SIMD3<Float>(c.x, c.y, c.z)
        let anchor = AnchorEntity(world: p)
        let sphere = ModelEntity(mesh: .generateSphere(radius: 0.008),
                                 materials: [SimpleMaterial(color: .systemYellow, isMetallic: false)])
        anchor.addChild(sphere)
        arView.scene.addAnchor(anchor)
        anchors.append(anchor)
        points.append(p)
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
        message = "Visez un point et touchez « Ajouter un point »"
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

    var body: some View {
        ZStack {
            ARViewContainer(model: model).ignoresSafeArea()
            Image(systemName: "plus")
                .font(.system(size: 28, weight: .light))
                .foregroundStyle(.yellow)
            VStack {
                HStack {
                    Button("Fermer") { model.stop(); dismiss() }
                        .buttonStyle(.bordered)
                    Spacer()
                }
                .padding()
                Text(model.message)
                    .font(.headline)
                    .padding(10)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 10))
                Spacer()
                HStack(spacing: 16) {
                    Button("Effacer") { model.reset() }
                        .buttonStyle(.bordered)
                    Button("Ajouter un point") { model.addPoint() }
                        .buttonStyle(.borderedProminent)
                }
                .controlSize(.large)
                .padding(.bottom, 40)
            }
        }
        .onAppear { model.start() }
    }
}
