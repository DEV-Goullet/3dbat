import SwiftUI
import ARKit
import RealityKit

// Mesure guidée d'un renfoncement sur place : choisir le mur sur le plan, viser, vérifier l'aperçu.
// Une niche se mesure en 3 points ; une porte ou une fenêtre déjà scannée, en 2 (le mur, puis le cadre).

// MARK: - Session AR

final class NicheARModel: ObservableObject {
    enum Mode { case niche, reveal }

    let arView = ARView(frame: .zero)
    let tracker = AimTracker()
    var mode = Mode.niche
    @Published var points: [SIMD3<Float>] = []
    @Published var live: String = ""
    @Published var error: String?
    /// Profondeur trouvée dans le relief LiDAR, une fois l'ouverture de la niche connue
    @Published var foundDepth: Float?
    /// Profondeur visée à la main, à la place de celle du relief
    @Published var aiming = false
    /// Vers le fond, à l'équerre du mur
    private var outward: SIMD3<Float>?
    private var anchors: [AnchorEntity] = []
    private let outline = NicheOutline()
    private var timer: Timer?
    private let queue = DispatchQueue(label: "bat3d.profondeur", qos: .userInitiated)
    private var searching = false

    func start(_ mode: Mode) {
        self.mode = mode
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { config.sceneReconstruction = .mesh }
        arView.session.run(config)
        if outline.anchor.scene == nil { arView.scene.addAnchor(outline.anchor) }
        tracker.start(arView) { [weak self] target in self?.drawOutline(to: target) }
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.update() }
    }

    func stop() { timer?.invalidate(); timer = nil; tracker.stop(); arView.session.pause() }

    /// Les trois points de la niche sont posés, il reste la profondeur.
    var choosingDepth: Bool { mode == .niche && points.count == 3 }

    private var aimedDepth: Float? {
        guard let p = tracker.target, let n = outward, let wall = mode == .niche ? points.dropFirst().first : points.first else { return nil }
        return simd_dot(p - wall, n)
    }

    /// Le contour suit le point visé, pour voir ce qui sera retenu avant de valider.
    private func drawOutline(to target: SIMD3<Float>?) {
        if mode == .reveal {
            guard let wall = points.first, let n = outward, let target else { outline.show([]); return }
            outline.show(NicheShape.reveal(wall: wall, outward: n, target: target))
        } else {
            let depth = aiming ? aimedDepth : foundDepth
            outline.show(NicheShape.segments(points: points, target: target, outward: outward, depth: depth))
        }
    }

    private func update() {
        if choosingDepth, !aiming { searchDepth() }
        live = liveText
    }

    private var liveText: String {
        if choosingDepth, !aiming { return "" }
        guard let p = tracker.aim()?.point else { return "" }
        let horiz: (SIMD3<Float>, SIMD3<Float>) -> Float = { a, b in hypot(b.x - a.x, b.z - a.z) }
        if mode == .reveal || choosingDepth {
            guard let d = aimedDepth, d > 0.01 else { return "" }
            return "Profondeur ≈ \(cm(d)) cm"
        }
        switch points.count {
        case 1: return "À \(cm(horiz(points[0], p))) cm du coin, \(cm(p.y - points[0].y)) cm du sol"
        case 2: return "Largeur ≈ \(cm(horiz(points[1], p))) cm, hauteur ≈ \(cm(p.y - points[1].y)) cm"
        default: return ""
        }
    }

    private func searchDepth() {
        guard !searching, points.count == 3, let n = outward, let frame = arView.session.currentFrame else { return }
        let meshes = frame.anchors.compactMap { $0 as? ARMeshAnchor }
        guard !meshes.isEmpty else { return }
        let B = points[1], C = points[2]
        let run = SIMD3(C.x - B.x, 0, C.z - B.z), w = simd_length(run), h = C.y - B.y
        guard w > 0.03, h > 0.03 else { return }
        searching = true
        let face = WallFace(id: UUID(), origin: B, along: run / w, outward: n, length: w, height: h)
        queue.async {
            let found = NicheDetector.depth(of: WallOpening(s: 0, b: 0, w: w, h: h), in: face, relief: meshes.flatMap { $0.reliefTriangles })
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.searching = false
                guard self.choosingDepth, let found, found > 0.02 else { return }
                if self.foundDepth == nil { UINotificationFeedbackGenerator().notificationOccurred(.success) }
                self.foundDepth = found
            }
        }
    }

    /// Pose le point visé. Renvoie faux si rien n'est trouvé ou si le point ne convient pas.
    func add() -> Bool {
        guard let hit = tracker.aim() else { error = "Aucune surface trouvée ici. Reculez un peu et visez à nouveau."; return false }
        let p = hit.point
        if mode == .niche, points.count == 2, hypot(p.x - points[1].x, p.z - points[1].z) < 0.03 || p.y - points[1].y < 0.03 {
            error = "Visez le coin opposé : en haut et à droite du point précédent."
            return false
        }
        if mode == .reveal, points.isEmpty {
            let flat = SIMD3(hit.normal.x, 0, hit.normal.z)
            guard simd_length(flat) > 0.9 else { error = "Visez le mur lui-même, bien à plat."; return false }
            outward = awayFromCamera(simd_normalize(flat), at: p)
        }
        error = nil
        let anchor = AnchorEntity(world: p)
        let colors: [UIColor] = [.systemGreen, .systemYellow, .systemOrange]
        let sphere = ModelEntity(mesh: .generateSphere(radius: 0.012), materials: [SimpleMaterial(color: colors[min(points.count, 2)], isMetallic: false)])
        anchor.addChild(sphere)
        arView.scene.addAnchor(anchor)
        anchors.append(anchor)
        points.append(p)
        if mode == .niche, points.count == 3 {
            let u = simd_normalize(SIMD3(p.x - points[1].x, 0, p.z - points[1].z))
            outward = awayFromCamera(SIMD3(-u.z, 0, u.x), at: p)
        }
        drawOutline(to: nil)
        return true
    }

    /// Profondeur retenue : celle du relief, ou celle du point visé maintenant.
    func confirmedDepth() -> Float? {
        if choosingDepth, !aiming { return foundDepth }
        guard let n = outward, let p = tracker.aim()?.point, let wall = mode == .niche ? points.dropFirst().first : points.first else {
            error = "Aucune surface trouvée ici. Visez le cadre plutôt que la vitre."
            return nil
        }
        let d = simd_dot(p - wall, n)
        guard d > 0.02 else { error = "Ce point est au ras du mur. Visez plus au fond."; return nil }
        error = nil
        return d
    }

    private func awayFromCamera(_ n: SIMD3<Float>, at p: SIMD3<Float>) -> SIMD3<Float> {
        let c = arView.cameraTransform.translation
        return simd_dot(n, p - c) < 0 ? -n : n
    }

    func undo() {
        error = nil
        if choosingDepth, aiming { aiming = false; return }
        guard !points.isEmpty else { return }
        points.removeLast()
        foundDepth = nil
        if let a = anchors.popLast() { arView.scene.removeAnchor(a) }
        drawOutline(to: nil)
    }

    func reset() { aiming = false; while !points.isEmpty { undo() } }
}

private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }

struct NicheARContainer: UIViewRepresentable {
    let model: NicheARModel
    func makeUIView(context: Context) -> ARView { model.arView }
    func updateUIView(_ uiView: ARView, context: Context) {}
}

// MARK: - Écran principal

struct NicheMeasureView: View {
    let project: Bat3DProject
    let onSave: (NicheData) -> Void
    /// Retrait du cadre, épaisseur du mur et ouvertures concernées
    let onSaveReveal: (Float, Float, [UUID]) -> Void
    @Environment(\.dismiss) private var dismiss
    @StateObject private var ar = NicheARModel()
    @State private var wallId: UUID?
    @State private var phase = 0 // 0 mur, 1 mesure, 2 aperçu
    @State private var opening: WallOpeningRef?
    @State private var measure: NicheMeasure?
    @State private var reveal: Float = 0
    @State private var showHelp = false

    private var wallRef: WallRef? { project.rooms.wallRef(wallId) }

    var body: some View {
        ZStack {
            if phase == 1 { measureScreen } else {
                Theme.background.ignoresSafeArea()
                Group { if phase == 0 { wallScreen } else { previewScreen } }.upright()
            }
        }
        .visualHelp(helpTopic, current: helpStep, isPresented: $showHelp)
        .tracksDeviceFlip()
        .keepsScreenAwake()
        .onDisappear { ar.stop() }
    }

    private var helpTopic: HelpTopic {
        if phase == 0 { return .recess }
        return opening.map { .reveal($0.kind) } ?? .niche
    }

    private var helpStep: Int {
        if phase == 0 { return wallId == nil ? 0 : 1 }
        return min(ar.points.count, opening == nil ? 3 : 1)
    }

    /// Titre au centre ; l'aide passe dessous, à droite, pour laisser sa place au titre.
    private var header: some View {
        HStack {
            Button { ar.stop(); dismiss() } label: { Image(systemName: "xmark").font(.headline.bold()).frame(width: 40, height: 40) }
                .buttonStyle(.candySky)
                .accessibilityLabel("Fermer")
            Spacer()
            Text(opening == nil || phase == 0 ? "Mesurer un renfoncement" : "Mur épais").font(.headline.weight(.bold)).foregroundStyle(Theme.skyInk)
            Spacer()
            Color.clear.frame(width: 40, height: 40)
        }
        .padding(.horizontal)
    }

    private var wallScreen: some View {
        ScrollView {
            VStack(spacing: 14) {
                header
                HStack { Spacer(); HelpButton(isPresented: $showHelp) }
                WallChoiceCard(rooms: project.rooms, selected: $wallId)
                if let id = wallId {
                    RecessChoiceCard(openings: project.wallOpenings.filter { $0.wallID == id }) { o in
                        opening = o
                        ar.reset()
                        phase = 1
                        ar.start(o == nil ? .niche : .reveal)
                    }
                }
            }
            .padding(.horizontal)
            .padding(.bottom, 24)
        }
    }

    private var measureScreen: some View {
        ZStack {
            NicheARContainer(model: ar).ignoresSafeArea()
            if !ar.choosingDepth || ar.aiming { ReticleOverlay(tracker: ar.tracker) }
            VStack(spacing: 10) {
                HStack {
                    Button { ar.reset(); phase = 0; ar.stop() } label: { Image(systemName: "chevron.left").font(.headline.bold()).frame(width: 40, height: 40) }
                        .buttonStyle(.candySky)
                        .accessibilityLabel("Retour")
                    Spacer()
                    HelpButton(isPresented: $showHelp)
                }
                .padding(.horizontal)
                MeasureStepCard(opening: opening, count: ar.points.count, found: ar.foundDepth, aiming: ar.aiming)
                    .padding(.horizontal)
                if let e = ar.error {
                    Text(e).font(.subheadline.bold()).foregroundStyle(.white).multilineTextAlignment(.center)
                        .padding(.horizontal, 14).padding(.vertical, 8)
                        .background(Theme.coral, in: RoundedRectangle(cornerRadius: 14))
                        .padding(.horizontal)
                }
                Spacer()
                if !ar.live.isEmpty {
                    Text(ar.live).font(.headline.monospacedDigit()).foregroundStyle(.white).padding(10).background(.black.opacity(0.45), in: Capsule())
                }
                actions
                    .controlSize(.large)
                    .padding(.horizontal).padding(.bottom, 30)
            }
            .upright()
        }
    }

    @ViewBuilder private var actions: some View {
        if ar.choosingDepth, !ar.aiming {
            VStack(spacing: 10) {
                if let d = ar.foundDepth {
                    Button { finish() } label: { Label("Garder \(cm(d)) cm", systemImage: "checkmark.circle.fill").frame(maxWidth: .infinity) }
                        .buttonStyle(.candySun)
                }
                HStack(spacing: 12) {
                    Button { ar.undo() } label: { Label("Refaire", systemImage: "arrow.uturn.backward").frame(maxWidth: .infinity) }
                    Button { ar.aiming = true } label: { Label("Viser le fond", systemImage: "scope").frame(maxWidth: .infinity) }
                }
                .buttonStyle(.candySky)
            }
        } else {
            HStack(spacing: 12) {
                Button { ar.undo() } label: { Label("Refaire", systemImage: "arrow.uturn.backward").frame(maxWidth: .infinity) }
                    .buttonStyle(.candySky).disabled(ar.points.isEmpty)
                Button {
                    if ar.choosingDepth || (opening != nil && ar.points.count == 1) { finish() } else { _ = ar.add() }
                } label: { Label("Valider ce point", systemImage: "checkmark.circle.fill").frame(maxWidth: .infinity) }
                    .buttonStyle(.candySun)
            }
        }
    }

    private func finish() {
        guard let d = ar.confirmedDepth() else { return }
        if opening != nil {
            reveal = (d * 100).rounded() / 100
        } else {
            guard let w = wallRef, let m = NicheMeasure(ar.points, depth: d, wallLength: w.length) else { return }
            measure = m
        }
        ar.stop()
        phase = 2
    }

    private func again() {
        ar.reset()
        phase = 1
        ar.start(opening == nil ? .niche : .reveal)
    }

    private var previewScreen: some View {
        ScrollView {
            VStack(spacing: 14) {
                header
                if let opening {
                    RevealReview(opening: opening, others: project.wallOpenings, reveal: reveal, onRedo: again) { depth, wall, ids in
                        onSaveReveal(depth, wall, ids)
                        dismiss()
                    }
                } else if let measure, let w = wallRef {
                    NicheReview(measure: measure, wallLength: w.length, wallHeight: w.height, onRedo: again) { m, label in
                        onSave(NicheData(id: UUID(), wallId: w.wall.id, s: w.center(left: m.left, width: m.w), w: m.w, h: m.h, b: m.b, d: m.d, label: label))
                        dismiss()
                    }
                }
            }
            .padding(.horizontal)
            .padding(.bottom, 30)
        }
    }
}
