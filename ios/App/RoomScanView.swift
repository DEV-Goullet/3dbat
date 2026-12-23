import SwiftUI
import RoomPlan
import ARKit
import RealityKit

/// Pilote RoomCaptureView. Les pièces sont scannées une par une dans la même session AR
/// (même repère), pour que StructureBuilder puisse les assembler. Entre deux pièces,
/// un passage « détails » enregistre le maillage LiDAR brut (niches, corniches).
final class RoomScanController: NSObject, ObservableObject, RoomCaptureViewDelegate {
    enum Phase { case scanning, processing, reviewing, details }

    @Published var phase: Phase = .scanning
    @Published var rooms: [CapturedRoom] = []
    @Published var names: [String] = []
    @Published var errorMessage: String?
    /// Creux et niches repérés dans le relief, en coordonnées monde
    @Published var nicheScan = NicheScan()
    @Published var tipIndex = 0
    /// Largeur / hauteur de l'image de la caméra, en portrait
    @Published var cameraAspect: CGFloat = 3 / 4

    let arSession = ARSession()
    private var meshAnchors: [UUID: ARMeshAnchor] = [:]
    private var meshTimer: Timer?
    private let detectQueue = DispatchQueue(label: "bat3d.niches", qos: .userInitiated)
    private var detecting = false
    private var tipTimer: Timer?
    private var aspectTimer: Timer?

    lazy var captureView: RoomCaptureView = {
        let v = RoomCaptureView(frame: .zero, arSession: arSession)
        v.delegate = self
        return v
    }()

    static let tips = [
        "Faites lentement le tour de la pièce, l'iPhone à hauteur de poitrine.",
        "Visez aussi le haut des murs et le plafond.",
        "Approchez-vous des fenêtres et des portes une seconde.",
        "Une pièce à la fois : touchez « Terminer cette pièce » avant de changer de pièce.",
    ]

    override init() { super.init() }
    required init?(coder: NSCoder) { super.init() }
    func encode(with coder: NSCoder) {}

    func startRoom() {
        errorMessage = nil
        captureView.captureSession.run(configuration: RoomCaptureSession.Configuration())
        phase = .scanning
        tipIndex = 0
        tipTimer?.invalidate()
        tipTimer = Timer.scheduledTimer(withTimeInterval: 6, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.tipIndex = (self.tipIndex + 1) % Self.tips.count
        }
        readCameraAspect()
    }

    /// RoomPlan choisit lui-même le format vidéo : on lit ses proportions sur la première image.
    private func readCameraAspect() {
        aspectTimer?.invalidate()
        aspectTimer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] timer in
            guard let self else { timer.invalidate(); return }
            guard let size = self.arSession.currentFrame?.camera.imageResolution, size.width > 0 else { return }
            timer.invalidate()
            let aspect = size.height / size.width // image livrée en paysage
            if abs(aspect - self.cameraAspect) > 0.01 { self.cameraAspect = aspect }
        }
    }

    func finishRoom() {
        tipTimer?.invalidate()
        phase = .processing
        captureView.captureSession.stop(pauseARSession: false)
    }

    func cancel() {
        tipTimer?.invalidate()
        aspectTimer?.invalidate()
        meshTimer?.invalidate()
        captureView.captureSession.stop()
        arSession.pause()
    }

    /// Passage « détails » : relance la même session AR avec la reconstruction du maillage,
    /// sans réinitialiser le suivi, donc dans le même repère que les pièces.
    func startDetails() {
        guard ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) else {
            errorMessage = "Cet iPhone n'a pas de LiDAR."
            return
        }
        let config = ARWorldTrackingConfiguration()
        config.sceneReconstruction = .mesh
        config.planeDetection = [.horizontal, .vertical]
        arSession.run(config, options: [])
        phase = .details
        meshTimer?.invalidate()
        meshTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in self?.collectMesh() }
    }

    /// Murs des pièces déjà scannées, pour les retracer pendant le passage « détails ».
    var wallFaces: [WallFace] { rooms.flatMap { WallFace.all(in: RoomData($0, name: "")) } }

    func finishDetails() {
        collectMesh()
        meshTimer?.invalidate()
        phase = .reviewing
    }

    private func collectMesh() {
        guard let anchors = arSession.currentFrame?.anchors else { return }
        for a in anchors { if let m = a as? ARMeshAnchor { meshAnchors[m.identifier] = m } }
        guard !detecting, !meshAnchors.isEmpty else { return }
        detecting = true
        let anchorList = Array(meshAnchors.values)
        let captured = rooms
        detectQueue.async {
            let faces = captured.flatMap { WallFace.all(in: RoomData($0, name: "")) }
            let scan = NicheDetector.scan(faces: faces, relief: anchorList.flatMap { $0.reliefTriangles })
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.detecting = false
                if scan.niches.count > self.nicheScan.niches.count { UINotificationFeedbackGenerator().notificationOccurred(.success) }
                self.nicheScan = scan
            }
        }
    }

    /// Maillage fusionné en coordonnées monde, sommets regroupés sur une grille de 2 cm.
    func exportMesh() -> MeshData? {
        guard !meshAnchors.isEmpty else { return nil }
        var positions: [Float] = []
        var indices: [UInt32] = []
        var grid: [SIMD3<Int32>: UInt32] = [:]
        let cell: Float = 0.02
        for anchor in meshAnchors.values {
            let g = anchor.geometry
            let vs = g.vertices
            var local: [UInt32] = []
            local.reserveCapacity(vs.count)
            for i in 0..<vs.count {
                let ptr = vs.buffer.contents().advanced(by: vs.offset + vs.stride * i)
                let w = anchor.transform * SIMD4<Float>(ptr.load(as: Float.self), ptr.load(fromByteOffset: 4, as: Float.self), ptr.load(fromByteOffset: 8, as: Float.self), 1)
                let key = SIMD3<Int32>(Int32((w.x / cell).rounded()), Int32((w.y / cell).rounded()), Int32((w.z / cell).rounded()))
                if let idx = grid[key] { local.append(idx); continue }
                let idx = UInt32(positions.count / 3)
                positions.append(contentsOf: [w.x, w.y, w.z])
                grid[key] = idx
                local.append(idx)
            }
            let f = g.faces
            guard f.indexCountPerPrimitive == 3 else { continue }
            for t in 0..<f.count {
                var tri: [UInt32] = []
                for k in 0..<3 {
                    let ptr = f.buffer.contents().advanced(by: (t * 3 + k) * f.bytesPerIndex)
                    let i = f.bytesPerIndex == 4 ? Int(ptr.load(as: UInt32.self)) : Int(ptr.load(as: UInt16.self))
                    if i < local.count { tri.append(local[i]) }
                }
                if tri.count == 3 && tri[0] != tri[1] && tri[1] != tri[2] && tri[0] != tri[2] { indices.append(contentsOf: tri) }
            }
        }
        let pData = positions.withUnsafeBufferPointer { Data(buffer: $0) }
        let iData = indices.withUnsafeBufferPointer { Data(buffer: $0) }
        return MeshData(vertexCount: positions.count / 3, triangleCount: indices.count / 3,
                        positions: pData.base64EncodedString(), indices: iData.base64EncodedString())
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        true
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        DispatchQueue.main.async {
            if let error { self.errorMessage = error.localizedDescription }
            self.rooms.append(processedResult)
            let guess = processedResult.sections.first.map { SectionData($0).frenchName } ?? "Pièce"
            self.names.append(guess == "Pièce" ? "Pièce \(self.rooms.count)" : guess)
            self.phase = .reviewing
        }
    }
}

struct RoomCaptureRepresentable: UIViewRepresentable {
    let controller: RoomScanController
    func makeUIView(context: Context) -> RoomCaptureView { controller.captureView }
    func updateUIView(_ uiView: RoomCaptureView, context: Context) {}
}

/// Image de la caméra pendant le passage « détails », avec les murs, les creux et les niches repérés.
/// La vue de RoomPlan reste dessous : une fois la pièce terminée, elle n'affiche plus que la maquette.
struct DetailsCameraView: UIViewRepresentable {
    let session: ARSession
    let walls: [WallFace]
    let scan: NicheScan

    final class Coordinator {
        let walls = NicheOutline()
        let niches = NicheOutline()
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> ARView {
        let view = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
        view.session = session
        view.scene.addAnchor(context.coordinator.walls.anchor)
        view.scene.addAnchor(context.coordinator.niches.anchor)
        context.coordinator.walls.show(walls.flatMap { NicheShape.loop($0.corners, width: 0.004) })
        return view
    }

    func updateUIView(_ uiView: ARView, context: Context) {
        context.coordinator.niches.show(scan.niches.flatMap { NicheShape.segments($0) })
        context.coordinator.niches.show(tiles: scan.tiles)
    }

    /// La session sert encore aux pièces suivantes : la vue la rend avant de disparaître.
    static func dismantleUIView(_ uiView: ARView, coordinator: Coordinator) {
        uiView.session = ARSession()
    }
}

struct ScanResult {
    var rooms: [CapturedRoom]
    var names: [String]
    var mesh: MeshData?
    var niches: [FoundNiche] = []
}

struct RoomScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller = RoomScanController()
    @State private var saving = false
    @State private var showHelp = true
    @FocusState private var typing: Bool
    let onSave: (ScanResult) async -> Void

    private let presets = ["Séjour", "Cuisine", "Chambre", "Salle de bain", "WC", "Entrée", "Couloir", "Bureau", "Buanderie"]

    var body: some View {
        ZStack {
            FullCameraFrame(aspect: controller.cameraAspect) {
                ZStack {
                    RoomCaptureRepresentable(controller: controller)
                    if controller.phase == .details {
                        DetailsCameraView(session: controller.arSession, walls: controller.wallFaces, scan: controller.nicheScan)
                    }
                }
            }
            .ignoresSafeArea(.keyboard)

            VStack(spacing: 12) {
                HStack {
                    Button {
                        controller.cancel()
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline.bold())
                            .frame(width: 44, height: 44)
                            .background(.white, in: Circle())
                            .foregroundStyle(Theme.bark)
                    }
                    Spacer()
                    HStack(spacing: 6) {
                        Text("🏠")
                        Text(counterText).font(.subheadline.bold())
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(.white, in: Capsule())
                    .foregroundStyle(Theme.skyInk)
                }
                .padding(.horizontal)

                if !coachBelow { coaching }
                if let msg = controller.errorMessage {
                    Text(msg).font(.footnote.bold()).padding(10)
                        .background(Theme.coral, in: RoundedRectangle(cornerRadius: 14))
                        .foregroundStyle(.white)
                }

                Spacer()

                if coachBelow { coaching }
                Group {
                    switch controller.phase {
                    case .scanning:
                        Button { controller.finishRoom() } label: {
                            Label("Terminer cette pièce", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candySun)
                    case .processing:
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Je dessine la pièce…").font(.headline)
                        }
                        .padding(18)
                        .background(.white, in: RoundedRectangle(cornerRadius: 22))
                        .foregroundStyle(Theme.bark)
                    case .details:
                        Button { controller.finishDetails() } label: {
                            Label("Détails terminés", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candyLeaf)
                    case .reviewing:
                        reviewCard
                    }
                }
                .controlSize(.large)
                .padding(.bottom, coachBelow ? 12 : 30)
                .padding(.horizontal)
            }
            .upright()
        }
        .tracksDeviceFlip(paused: typing)
        .keepsScreenAwake()
        .onAppear { controller.startRoom() }
        .sheet(isPresented: $showHelp) { ScanHelpSheet() }
    }

    /// Sur iPhone, les conseils vont dans la bande libre sous l'image, pour ne rien masquer.
    private var coachBelow: Bool { UIDevice.current.userInterfaceIdiom == .phone }

    @ViewBuilder private var coaching: some View {
        if controller.phase == .scanning {
            coach(icon: "lightbulb.fill", text: RoomScanController.tips[controller.tipIndex])
                .animation(.easeInOut, value: controller.tipIndex)
        }
        if controller.phase == .details {
            NicheScanCoach(niches: controller.nicheScan.niches, hasTiles: !controller.nicheScan.tiles.isEmpty)
        }
    }

    private var counterText: String {
        let n = controller.rooms.count
        switch controller.phase {
        case .scanning, .processing: return "Pièce \(n + 1) en cours"
        default: return n <= 1 ? "\(n) pièce scannée" : "\(n) pièces scannées"
        }
    }

    private func coach(icon: String, text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).foregroundStyle(Theme.sunDeep)
            Text(text).font(.subheadline.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.94), in: RoundedRectangle(cornerRadius: 20))
        .foregroundStyle(Theme.bark)
        .padding(.horizontal)
    }

    private var reviewCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let i = controller.rooms.indices.last {
                HStack {
                    Text("✅").font(.title2)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Pièce \(i + 1) enregistrée").font(.headline)
                        Text("Comment s'appelle-t-elle ?").font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                TextField("Nom de la pièce", text: Binding(get: { controller.names[i] }, set: { controller.names[i] = $0 }))
                    .focused($typing)
                    .padding(10)
                    .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(presets, id: \.self) { p in
                            Button("\(roomEmoji(p)) \(p)") { controller.names[i] = p }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(controller.names[i] == p ? Theme.sun : Theme.sand2, in: Capsule())
                                .foregroundStyle(Theme.bark)
                        }
                    }
                }
            }
            if !controller.nicheScan.niches.isEmpty {
                let n = controller.nicheScan.niches.count
                Label(n > 1 ? "\(n) niches repérées, ajoutées au plan" : "1 niche repérée, ajoutée au plan", systemImage: "checkmark.circle.fill")
                    .font(.subheadline.bold()).foregroundStyle(Theme.leaf)
            }
            Button { controller.startDetails() } label: {
                Label("Ajouter les détails (niches, corniches)", systemImage: "sparkles")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySky)
            HStack(spacing: 12) {
                Button { controller.startRoom() } label: {
                    Label("Pièce suivante", systemImage: "plus")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candySun)
                Button {
                    saving = true
                    Task {
                        await onSave(ScanResult(rooms: controller.rooms, names: controller.names, mesh: controller.exportMesh(), niches: controller.nicheScan.niches))
                        controller.cancel()
                        dismiss()
                    }
                } label: {
                    Label(saving ? "…" : "Terminer", systemImage: "checkmark")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candyLeaf)
                .disabled(saving || controller.rooms.isEmpty)
            }
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 26))
        .foregroundStyle(Theme.bark)
    }
}

/// Mode d'emploi du scan, montré au début.
struct ScanHelpSheet: View {
    @Environment(\.dismiss) private var dismiss
    private let steps: [(String, String, String)] = [
        ("1", "Une pièce à la fois", "Placez-vous dans la pièce, faites-en lentement le tour, puis touchez « Terminer cette pièce »."),
        ("2", "Nommez-la", "Choisissez son nom d'un toucher : Séjour, Chambre, Cuisine…"),
        ("3", "Les détails si besoin", "« Ajouter les détails » enregistre les niches et les corniches que le scan simple ignore."),
        ("4", "Pièce suivante", "Passez dans la pièce voisine sans couper : l'app les assemble toutes seules."),
    ]
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Comment scanner").font(.system(size: 30, weight: .bold)).foregroundStyle(Theme.skyInk)
            ForEach(steps, id: \.0) { n, t, d in
                HStack(alignment: .top, spacing: 14) {
                    Text(n).font(.headline.weight(.bold)).frame(width: 36, height: 36).background(Theme.sun, in: Circle()).foregroundStyle(Theme.bark)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(t).font(.headline).foregroundStyle(Theme.bark)
                        Text(d).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                    }
                }
            }
            Spacer()
            Button { dismiss() } label: { Text("C'est parti !").frame(maxWidth: .infinity) }
                .buttonStyle(.candyLeaf)
        }
        .padding(24)
        .background(Theme.sand.ignoresSafeArea())
        .presentationDetents([.large])
    }
}
