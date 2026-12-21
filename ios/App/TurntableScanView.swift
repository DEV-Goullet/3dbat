import SwiftUI
import AVFoundation
import RealityKit

/// Choix du mode de scan d'un meuble : tourner autour (Object Capture guidé) ou objet qui tourne (iPhone fixe).
struct ObjectScanFlow: View {
    let onDone: (ScannedObjectResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var mode: Mode?

    enum Mode { case orbit, turntable }

    var body: some View {
        switch mode {
        case .orbit: ObjectScanView(onDone: onDone)
        case .turntable: TurntableScanView(onDone: onDone)
        case nil: chooser
        }
    }

    private var chooser: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Scanner un meuble").font(.title.bold()).foregroundStyle(Theme.skyInk)
                    Spacer()
                    Button { dismiss() } label: { Image(systemName: "xmark").font(.headline).padding(12).background(.white, in: Circle()) }
                }
                Text("Comment voulez-vous le scanner ?").foregroundStyle(Theme.bark.opacity(0.75))
                Button { mode = .orbit } label: {
                    BigTile(title: "Tourner autour", subtitle: "Vous marchez autour de l'objet, l'app vous guide",
                            symbol: "figure.walk.circle", color: Theme.skyDeep, shadow: Theme.skyInk)
                }.buttonStyle(.plain)
                Button { mode = .turntable } label: {
                    BigTile(title: "L'objet tourne", subtitle: "iPhone posé, objet sur un plateau tournant",
                            symbol: "arrow.triangle.2.circlepath.camera", color: Theme.sun, shadow: Theme.sunDeep)
                }.buttonStyle(.plain)
                .disabled(!TurntableCamera.available)
                if !TurntableCamera.available {
                    Text("Il faut un iPhone ou iPad avec LiDAR.").font(.caption).foregroundStyle(Theme.coral)
                }
                Spacer()
            }
            .padding(20)
        }
    }
}

/// Caméra LiDAR fixe : une photo avec profondeur toutes les `interval` secondes.
final class TurntableCamera: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    static var available: Bool {
        AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) != nil && PhotogrammetrySession.isSupported
    }

    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "turntable.camera")
    private var timer: Timer?
    private var folder: URL?
    @Published var count = 0
    @Published var running = false
    @Published var failed: String?

    func configure() {
        queue.async { [self] in
            guard let device = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: device) else {
                DispatchQueue.main.async { self.failed = "Caméra LiDAR introuvable." }
                return
            }
            session.beginConfiguration()
            session.sessionPreset = .photo
            if session.canAddInput(input) { session.addInput(input) }
            if session.canAddOutput(output) { session.addOutput(output) }
            output.isDepthDataDeliveryEnabled = output.isDepthDataDeliverySupported
            output.maxPhotoQualityPrioritization = .quality
            session.commitConfiguration()
            session.startRunning()
        }
    }

    func start(into folder: URL, interval: TimeInterval) {
        self.folder = folder
        running = true
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in self?.shoot() }
    }

    func pause() { running = false; timer?.invalidate(); timer = nil }

    func stop() {
        pause()
        queue.async { [session] in session.stopRunning() }
    }

    private func shoot() {
        let settings: AVCapturePhotoSettings
        if output.availablePhotoCodecTypes.contains(.hevc) {
            settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
        } else {
            settings = AVCapturePhotoSettings()
        }
        if output.isDepthDataDeliveryEnabled {
            settings.isDepthDataDeliveryEnabled = true
            settings.embedsDepthDataInPhoto = true
        }
        settings.photoQualityPrioritization = .balanced
        output.capturePhoto(with: settings, delegate: self)
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard error == nil, let data = photo.fileDataRepresentation(), let folder else { return }
        DispatchQueue.main.async {
            self.count += 1
            let url = folder.appendingPathComponent(String(format: "IMG_%04d.HEIC", self.count))
            try? data.write(to: url)
        }
    }
}

private struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession
    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
    func makeUIView(context: Context) -> PreviewView {
        let v = PreviewView()
        v.preview.session = session
        v.preview.videoGravity = .resizeAspectFill
        return v
    }
    func updateUIView(_ uiView: PreviewView, context: Context) {}
}

/// Scan d'un objet qui tourne devant l'iPhone fixe, puis calcul par photogrammétrie.
struct TurntableScanView: View {
    let onDone: (ScannedObjectResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @StateObject private var cam = TurntableCamera()
    @State private var phase: Phase = .intro
    @State private var pass = 1
    @State private var work: URL?
    @State private var progress: Double = 0
    @State private var name = "Meuble"
    @State private var error: String?
    @State private var result: ScannedObjectResult?

    enum Phase { case intro, capture, between, processing, done }

    /// Une photo toutes les 1,5 s : environ 40 photos pour un tour d'une minute.
    private let interval: TimeInterval = 1.5
    private let perPass = 40

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch phase {
            case .intro: intro
            case .capture, .between: capture
            case .processing, .done: processing
            }
        }
        .onAppear {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("turntable-\(UUID().uuidString)", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir.appendingPathComponent("Images"), withIntermediateDirectories: true)
            work = dir
            cam.configure()
        }
        .onDisappear { cam.stop() }
        .onChange(of: cam.failed) { _, f in if let f { error = f } }
        .alert("Scan impossible", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("Fermer") { cancel() }
        } message: { Text(error ?? "") }
    }

    private var intro: some View {
        ZStack {
            CameraPreview(session: cam.session).ignoresSafeArea().opacity(0.55)
            VStack(alignment: .leading, spacing: 14) {
                closeButton
                Spacer()
                Text("L'objet tourne, l'iPhone reste fixe").font(.title2.bold()).foregroundStyle(.white)
                step("1", "Posez l'iPhone sur un support stable, à hauteur de l'objet, à 50 cm à 1 m.")
                step("2", "Posez l'objet au centre d'un plateau tournant (un plateau de service rotatif suffit).")
                step("3", "Mettez un fond uni derrière, sans motif, et éclairez bien, sans contre-jour.")
                step("4", "Touchez « Commencer », puis faites tourner l'objet lentement : un tour en une minute environ.")
                Button { begin() } label: { Text("Commencer le tour 1").frame(maxWidth: .infinity) }
                    .buttonStyle(.candyLeaf).padding(.top, 6)
            }
            .padding(20)
        }
    }

    private var capture: some View {
        ZStack {
            CameraPreview(session: cam.session).ignoresSafeArea()
            VStack {
                HStack {
                    closeButton
                    Spacer()
                    Text("Tour \(pass) · \(cam.count) photos").font(.footnote.bold())
                        .padding(8).background(.ultraThinMaterial, in: Capsule())
                }
                Spacer()
                ZStack {
                    Circle().stroke(.white.opacity(0.25), lineWidth: 10)
                    Circle().trim(from: 0, to: passFraction).stroke(Theme.sky, style: StrokeStyle(lineWidth: 10, lineCap: .round))
                        .rotationEffect(.degrees(-90)).animation(.easeOut, value: cam.count)
                }
                .frame(width: 92, height: 92)
                Text(hint).font(.subheadline.bold()).foregroundStyle(.white).multilineTextAlignment(.center)
                    .padding(12).background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 14))
                actions.padding(.top, 6)
            }
            .padding(20)
        }
    }

    private var passStart: Int { (pass - 1) * perPass }
    private var passFraction: CGFloat { min(1, CGFloat(cam.count - passStart) / CGFloat(perPass)) }

    private var hint: String {
        if phase == .between { return "Couchez l'objet sur le côté, au centre du plateau, pour voir le dessous. Puis touchez « Reprendre »." }
        if !cam.running { return "En pause." }
        if passFraction >= 1 { return "Tour terminé. Faites un second tour avec l'objet couché, ou terminez." }
        return "Faites tourner l'objet lentement et régulièrement. Ne bougez pas l'iPhone."
    }

    @ViewBuilder private var actions: some View {
        if phase == .between {
            Button { resume() } label: { Text("Reprendre (tour \(pass))").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
        } else {
            HStack(spacing: 10) {
                if cam.running {
                    Button { cam.pause() } label: { Text("Pause").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                } else {
                    Button { resume() } label: { Text("Reprendre").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                }
                if pass == 1 && cam.count >= perPass / 2 {
                    Button { cam.pause(); pass = 2; phase = .between } label: { Text("Tour 2").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                }
                if cam.count >= 20 {
                    Button { finish() } label: { Text("Terminer").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
                }
            }
        }
    }

    private var processing: some View {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: phase == .done ? "checkmark.seal.fill" : "cube.transparent")
                .font(.system(size: 64)).foregroundStyle(phase == .done ? Theme.sky : .white)
            Text(phase == .done ? "Objet prêt" : "Calcul du modèle 3D…").font(.title2.bold()).foregroundStyle(.white)
            if phase == .processing {
                ProgressView(value: progress).tint(Theme.sky).frame(maxWidth: 260)
                Text("Gardez l'app ouverte, cela prend une à quelques minutes.").font(.footnote).foregroundStyle(.white.opacity(0.7)).multilineTextAlignment(.center)
            }
            if let r = result {
                Text(String(format: "%.0f × %.0f × %.0f cm (L × P × H)", r.size.x * 100, r.size.z * 100, r.size.y * 100))
                    .font(.headline).foregroundStyle(.white)
                Text("Vérifiez les dimensions : en cas d'écart, corrigez-les ensuite dans la WebApp.")
                    .font(.footnote).foregroundStyle(.white.opacity(0.7)).multilineTextAlignment(.center)
            }
            TextField("Nom de l'objet", text: $name)
                .padding(12).background(.white, in: RoundedRectangle(cornerRadius: 12)).frame(maxWidth: 320)
            if let r = result {
                Button { onDone(ScannedObjectResult(name: name.isEmpty ? "Objet" : name, usdz: r.usdz, glb: r.glb, size: r.size)); dismiss() } label: {
                    Label("Ajouter au projet", systemImage: "plus.circle.fill").frame(maxWidth: 280)
                }
                .buttonStyle(.candyLeaf)
            }
            Spacer()
            Button("Annuler") { cancel() }.foregroundStyle(.white.opacity(0.8)).padding(.bottom, 20)
        }
        .padding(24)
    }

    private var closeButton: some View {
        Button { cancel() } label: { Image(systemName: "xmark").font(.headline).foregroundStyle(.white).padding(12).background(.ultraThinMaterial, in: Circle()) }
    }

    private func step(_ n: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Text(n).font(.headline).foregroundStyle(Theme.skyInk).frame(width: 28, height: 28).background(Theme.sky, in: Circle())
            Text(text).foregroundStyle(.white)
        }
    }

    private func begin() {
        guard let work else { return }
        phase = .capture
        cam.start(into: work.appendingPathComponent("Images"), interval: interval)
    }

    private func resume() {
        guard let work else { return }
        phase = .capture
        cam.start(into: work.appendingPathComponent("Images"), interval: interval)
    }

    private func finish() {
        guard let work else { return }
        cam.stop()
        phase = .processing
        Task {
            // laisse le temps à la dernière photo d'être écrite
            try? await Task.sleep(nanoseconds: 800_000_000)
            do {
                let images = work.appendingPathComponent("Images", isDirectory: true)
                let out = work.appendingPathComponent("objet.usdz")
                var cfg = PhotogrammetrySession.Configuration()
                cfg.sampleOrdering = .sequential
                cfg.featureSensitivity = .high
                cfg.isObjectMaskingEnabled = true
                let ps = try PhotogrammetrySession(input: images, configuration: cfg)
                try ps.process(requests: [.modelFile(url: out, detail: .reduced)])
                outputs: for try await o in ps.outputs {
                    switch o {
                    case .requestProgress(_, let f): progress = f
                    case .requestError(_, let e): throw e
                    case .processingCancelled: return
                    case .processingComplete: break outputs
                    default: break
                    }
                }
                let g = try GLBWriter.convert(usdz: out)
                result = ScannedObjectResult(name: name, usdz: out, glb: g.data, size: g.size)
                phase = .done
            } catch {
                self.error = "Le calcul du modèle a échoué : \(error.localizedDescription). Recommencez avec un fond plus uni, plus de lumière, et en tournant plus lentement."
            }
        }
    }

    private func cancel() {
        cam.stop()
        if let work, result == nil { try? FileManager.default.removeItem(at: work) }
        dismiss()
    }
}
