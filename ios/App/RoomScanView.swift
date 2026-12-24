import SwiftUI
import RoomPlan
import ARKit
import RealityKit

/// Pilote RoomCaptureView. Les pièces sont scannées une par une dans la même session AR
/// (même repère), pour que StructureBuilder puisse les assembler. Entre deux pièces,
/// un passage « détails » enregistre le maillage LiDAR brut (niches, corniches).
final class RoomScanController: NSObject, ObservableObject, RoomCaptureViewDelegate, RoomCaptureSessionDelegate {
    enum Phase { case locating, scanning, checking, processing, reviewing, details }

    @Published var phase: Phase = .scanning
    /// Pièces validées pendant ce scan
    @Published var rooms: [ScannedRoom] = []
    /// Ce que RoomPlan reconnaît dans la pièce en cours
    @Published var progress = RoomProgress()
    @Published var restarting = false
    @Published var errorMessage: String?
    /// Creux et niches repérés dans le relief, en coordonnées monde
    @Published var nicheScan = NicheScan()
    @Published var tipIndex = 0
    /// Largeur / hauteur de l'image de la caméra, en portrait
    @Published var cameraAspect: CGFloat = 3 / 4

    let resume: ScanResume?
    let arSession = ARSession()
    /// L'iPhone s'est repéré dans les pièces déjà scannées
    private(set) var located = false
    private var locateTimer: Timer?
    private var meshAnchors: [UUID: ARMeshAnchor] = [:]
    private var meshTimer: Timer?
    private let detectQueue = DispatchQueue(label: "bat3d.niches", qos: .userInitiated)
    private var detecting = false
    private var tipTimer: Timer?
    private var aspectTimer: Timer?

    lazy var captureView: RoomCaptureView = {
        let v = RoomCaptureView(frame: .zero, arSession: arSession)
        v.delegate = self
        v.captureSession.delegate = self
        return v
    }()

    static let tips = [
        "Faites lentement le tour de la pièce, l'iPhone à hauteur de poitrine.",
        "Visez aussi le haut des murs et le plafond.",
        "Approchez-vous des fenêtres et des portes une seconde.",
        "Une pièce à la fois : touchez « Pièce terminée » avant de changer de pièce.",
    ]

    init(resume: ScanResume? = nil) {
        self.resume = resume
        super.init()
    }
    required init?(coder: NSCoder) { resume = nil; super.init() }
    func encode(with coder: NSCoder) {}

    /// Premier scan, ou reprise : avec la carte des lieux, l'iPhone doit d'abord reconnaître l'endroit.
    func begin() {
        guard phase == .scanning, locateTimer == nil, tipTimer == nil else { return }
        guard let map = resume?.map else { startRoom(); return }
        phase = .locating
        let config = ARWorldTrackingConfiguration()
        config.initialWorldMap = map
        config.planeDetection = [.horizontal, .vertical]
        arSession.run(config, options: [.resetTracking, .removeExistingAnchors])
        locateTimer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] timer in
            guard let self else { timer.invalidate(); return }
            // Suivi normal : ARKit a retrouvé le repère de la carte.
            guard let camera = self.arSession.currentFrame?.camera, case .normal = camera.trackingState else { return }
            timer.invalidate()
            self.located = true
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            self.startRoom()
        }
        readCameraAspect()
    }

    /// Reprise sans repère commun : nouvelle origine, les pièces seront placées à la main.
    func skipLocating() {
        locateTimer?.invalidate()
        located = false
        arSession.run(ARWorldTrackingConfiguration(), options: [.resetTracking, .removeExistingAnchors])
        startRoom()
    }

    func startRoom() {
        errorMessage = nil
        progress = RoomProgress()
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

    /// Fin du tour : RoomPlan ne sait pas rouvrir une pièce close, le scan continue donc jusqu'à la validation.
    func checkRoom() { phase = .checking }
    func continueRoom() { phase = .scanning }

    func validateRoom() {
        tipTimer?.invalidate()
        phase = .processing
        captureView.captureSession.stop(pauseARSession: false)
    }

    /// Oublie la pièce en cours et la recommence dans le même repère.
    func restartRoom() {
        tipTimer?.invalidate()
        restarting = true
        phase = .processing
        captureView.captureSession.stop(pauseARSession: false)
        // Si RoomPlan n'a rien à rendre, il ne prévient pas de l'arrêt.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in self?.restartNow() }
    }

    private func restartNow() {
        guard restarting else { return }
        restarting = false
        startRoom()
    }

    /// Refait la dernière pièce validée.
    func redoLastRoom() {
        guard !rooms.isEmpty else { return }
        rooms.removeLast()
        startRoom()
    }

    /// Rien à perdre si l'écran est fermé maintenant.
    var isBlank: Bool { rooms.isEmpty && progress.isEmpty }

    /// Pièces validées, carte des lieux et dernière image, pour enregistrer et pouvoir reprendre plus tard.
    @MainActor
    func result() async -> ScanResult {
        let map = try? await arSession.currentWorldMap()
        // Le relief est enregistré à part : l'enlever allège beaucoup la carte.
        map?.anchors = []
        return ScanResult(rooms: rooms, mesh: exportMesh(), niches: nicheScan.niches, reveals: nicheScan.reveals,
                          map: map, snapshot: snapshot(), located: located)
    }

    private func snapshot() -> Data? {
        guard let buffer = arSession.currentFrame?.capturedImage else { return nil }
        let image = CIImage(cvPixelBuffer: buffer).oriented(.right)
        let scale = 640 / image.extent.height
        let small = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        guard let cg = CIContext().createCGImage(small, from: small.extent) else { return nil }
        return UIImage(cgImage: cg).jpegData(compressionQuality: 0.7)
    }

    func cancel() {
        restarting = false
        locateTimer?.invalidate()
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
    var wallFaces: [WallFace] { rooms.flatMap { WallFace.all(in: RoomData($0.room, name: "")) } }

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
            let faces = captured.flatMap { WallFace.all(in: RoomData($0.room, name: "")) }
            let scan = NicheDetector.scan(faces: faces, relief: anchorList.flatMap { $0.reliefTriangles })
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.detecting = false
                if scan.niches.count + scan.reveals.count > self.nicheScan.niches.count + self.nicheScan.reveals.count { UINotificationFeedbackGenerator().notificationOccurred(.success) }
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

    func captureSession(_ session: RoomCaptureSession, didUpdate room: CapturedRoom) {
        let now = RoomProgress(walls: room.walls.count, doors: room.doors.count + room.openings.count,
                               windows: room.windows.count, furniture: room.objects.count)
        DispatchQueue.main.async {
            guard !self.restarting, self.phase == .scanning || self.phase == .checking, self.progress != now else { return }
            self.progress = now
        }
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        guard restarting else { return true }
        DispatchQueue.main.async { self.restartNow() }
        return false
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        DispatchQueue.main.async {
            guard self.phase == .processing, !self.restarting else { return }
            if let error { self.errorMessage = error.localizedDescription }
            // Une pièce refaite garde son identifiant et son nom ; les suivantes sont de nouvelles pièces.
            if self.rooms.isEmpty, let redo = self.resume?.redo {
                self.rooms.append(ScannedRoom(id: redo.id, room: processedResult, name: redo.name))
            } else {
                let guess = processedResult.sections.first.map { SectionData($0).frenchName } ?? "Pièce"
                let number = (self.resume?.roomCount ?? 0) + self.rooms.count + (self.resume?.redo == nil ? 1 : 0)
                self.rooms.append(ScannedRoom(room: processedResult, name: guess == "Pièce" ? "Pièce \(number)" : guess))
            }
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
        context.coordinator.niches.show((scan.niches + scan.reveals).flatMap { NicheShape.segments($0) })
        context.coordinator.niches.show(tiles: scan.tiles)
    }

    /// La session sert encore aux pièces suivantes : la vue la rend avant de disparaître.
    static func dismantleUIView(_ uiView: ARView, coordinator: Coordinator) {
        uiView.session = ARSession()
    }
}

struct RoomScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller: RoomScanController
    @State private var saving = false
    @State private var showHelp: Bool
    @State private var confirmClose = false
    @FocusState private var typing: Bool
    private let onSave: (ScanResult) async -> Void

    init(resume: ScanResume? = nil, onSave: @escaping (ScanResult) async -> Void) {
        _controller = StateObject(wrappedValue: RoomScanController(resume: resume))
        _showHelp = State(initialValue: resume == nil)
        self.onSave = onSave
    }

    private let presets = ["Séjour", "Cuisine", "Chambre", "Salle de bain", "WC", "Entrée", "Couloir", "Bureau", "Buanderie"]

    var body: some View {
        ZStack {
            FullCameraFrame(aspect: controller.cameraAspect) {
                ZStack {
                    RoomCaptureRepresentable(controller: controller)
                    if controller.phase == .locating {
                        DetailsCameraView(session: controller.arSession, walls: [], scan: NicheScan())
                    }
                    if controller.phase == .details {
                        DetailsCameraView(session: controller.arSession, walls: controller.wallFaces, scan: controller.nicheScan)
                    }
                }
            }
            .ignoresSafeArea(.keyboard)

            VStack(spacing: 12) {
                HStack {
                    Button {
                        if controller.isBlank { close() } else { confirmClose = true }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline.bold())
                            .frame(width: 44, height: 44)
                            .background(.white, in: Circle())
                            .foregroundStyle(Theme.bark)
                    }
                    .accessibilityLabel("Fermer")
                    .disabled(saving)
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
                    if saving { working("J'enregistre le projet…") } else {
                    switch controller.phase {
                    case .locating:
                        LocateCard(snapshot: controller.resume?.snapshot) { controller.skipLocating() }
                    case .scanning:
                        Button { controller.checkRoom() } label: {
                            Label("Pièce terminée", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candySun)
                    case .checking:
                        RoomCheckCard(progress: controller.progress, onContinue: { controller.continueRoom() },
                                      onRestart: { controller.restartRoom() }, onValidate: { controller.validateRoom() })
                    case .processing:
                        working(controller.restarting ? "Je recommence la pièce…" : "Je dessine la pièce…")
                    case .details:
                        Button { controller.finishDetails() } label: {
                            Label("Détails terminés", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candyLeaf)
                    case .reviewing:
                        reviewCard
                    }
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
        .onAppear { controller.begin() }
        .confirmationDialog(controller.rooms.isEmpty ? "Quitter sans garder cette pièce ?" : "Quitter le scan ?",
                            isPresented: $confirmClose, titleVisibility: .visible) {
            if !controller.rooms.isEmpty {
                Button(controller.rooms.count > 1 ? "Enregistrer les \(controller.rooms.count) pièces validées" : "Enregistrer la pièce validée") { finish() }
            }
            Button("Quitter sans enregistrer", role: .destructive) { close() }
            Button("Continuer le scan", role: .cancel) {}
        }
        .sheet(isPresented: $showHelp) { ScanHelpSheet() }
    }

    private func close() {
        controller.cancel()
        dismiss()
    }

    /// Enregistre les pièces validées dans le projet, qui reste ouvert à d'autres scans.
    private func finish() {
        guard !saving else { return }
        saving = true
        Task {
            await onSave(await controller.result())
            close()
        }
    }

    private func working(_ text: String) -> some View {
        HStack(spacing: 10) {
            ProgressView()
            Text(text).font(.headline)
        }
        .padding(18)
        .background(.white, in: RoundedRectangle(cornerRadius: 22))
        .foregroundStyle(Theme.bark)
    }

    /// Sur iPhone, les conseils vont dans la bande libre sous l'image, pour ne rien masquer.
    private var coachBelow: Bool { UIDevice.current.userInterfaceIdiom == .phone }

    @ViewBuilder private var coaching: some View {
        if controller.phase == .scanning {
            coach(icon: "lightbulb.fill", text: RoomScanController.tips[controller.tipIndex])
                .animation(.easeInOut, value: controller.tipIndex)
        }
        if controller.phase == .details {
            NicheScanCoach(niches: controller.nicheScan.niches, hasTiles: !controller.nicheScan.tiles.isEmpty, reveals: controller.nicheScan.reveals)
        }
    }

    private var counterText: String {
        let before = controller.resume?.roomCount ?? 0
        let n = before + controller.rooms.count - (controller.resume?.redo == nil || controller.rooms.isEmpty ? 0 : 1)
        switch controller.phase {
        case .locating: return before <= 1 ? "\(before) pièce au projet" : "\(before) pièces au projet"
        case .scanning, .checking, .processing:
            if let redo = controller.resume?.redo, controller.rooms.isEmpty { return "À refaire : \(redo.name)" }
            return "Pièce \(n + 1) en cours"
        default: return n <= 1 ? "\(n) pièce au projet" : "\(n) pièces au projet"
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
                        Text("Pièce validée").font(.headline)
                        Text("Comment s'appelle-t-elle ?").font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button { controller.redoLastRoom() } label: {
                        Label("Refaire", systemImage: "arrow.counterclockwise").font(.subheadline.bold())
                            .padding(.horizontal, 12).frame(height: 44)
                            .background(Theme.sand2, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Refaire cette pièce")
                }
                TextField("Nom de la pièce", text: Binding(get: { controller.rooms[i].name }, set: { controller.rooms[i].name = $0 }))
                    .focused($typing)
                    .padding(10)
                    .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(presets, id: \.self) { p in
                            Button("\(roomEmoji(p)) \(p)") { controller.rooms[i].name = p }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(controller.rooms[i].name == p ? Theme.sun : Theme.sand2, in: Capsule())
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
            if !controller.nicheScan.reveals.isEmpty {
                let n = controller.nicheScan.reveals.count
                Label(n > 1 ? "\(n) embrasures relevées" : "1 embrasure relevée", systemImage: "checkmark.circle.fill")
                    .font(.subheadline.bold()).foregroundStyle(Theme.leaf)
            }
            Button { controller.startDetails() } label: {
                Label("Ajouter les détails (niches, embrasures)", systemImage: "sparkles")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySky)
            HStack(spacing: 12) {
                Button { controller.startRoom() } label: {
                    Label("Pièce suivante", systemImage: "plus")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candySun)
                Button { finish() } label: {
                    Label("Terminer", systemImage: "checkmark")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candyLeaf)
                .disabled(saving || controller.rooms.isEmpty)
            }
            Text("Terminer enregistre le projet. Vous pourrez y ajouter d'autres pièces plus tard.")
                .font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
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
        ("1", "Une pièce à la fois", "Placez-vous dans la pièce, faites-en lentement le tour, puis touchez « Pièce terminée »."),
        ("2", "Vérifiez", "Continuez le scan s'il manque un mur, recommencez la pièce ou validez-la."),
        ("3", "Pièce suivante", "Donnez un nom à la pièce, puis passez dans la voisine sans couper : l'app les assemble toute seule."),
        ("4", "Terminez quand vous voulez", "Le projet reste ouvert : vous pourrez y ajouter des pièces un autre jour."),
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
