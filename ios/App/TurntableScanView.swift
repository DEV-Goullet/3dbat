import SwiftUI
import AVFoundation
import RealityKit

/// Choix du mode de scan d'un meuble : tourner autour (Object Capture guidé) ou objet qui tourne (iPhone fixe).
struct ObjectScanFlow: View {
    var initialName = "Meuble"
    let onDone: (ScannedObjectResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var mode: Mode?

    enum Mode { case orbit, turntable }

    var body: some View {
        Group {
            switch mode {
            case .orbit: ObjectScanView(onDone: onDone, name: initialName)
            case .turntable: TurntableScanView(onDone: onDone, name: initialName)
            case nil: chooser
            }
        }
        // iPhone posé ou calcul en cours : l'écran ne doit pas se verrouiller.
        .keepsScreenAwake()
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
            .upright()
        }
        .tracksDeviceFlip()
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
    private var rotation: AVCaptureDevice.RotationCoordinator?
    @Published var count = 0
    @Published var running = false
    @Published var failed: String?

    func configure() {
        queue.async { [self] in
            // Nouveau scan : la caméra est déjà réglée, il suffit de la relancer.
            if rotation != nil { session.startRunning(); return }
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
            rotation = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: nil)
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
        // Photos enregistrées à l'endroit, même si l'appareil est tenu tête en bas.
        if let angle = rotation?.videoRotationAngleForHorizonLevelCapture,
           let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(angle) {
            connection.videoRotationAngle = angle
        }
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
    @State var name: String
    @Environment(\.dismiss) private var dismiss
    @StateObject private var cam = TurntableCamera()
    @State private var phase: Phase = .intro
    @State private var pass = 1
    @State private var work: URL?
    @State private var outcome: ObjectOutcomeView.Stage?
    @State private var job: Task<Void, Never>?
    @State private var showHelp = false
    /// Photos suspendues le temps de lire l'aide
    @State private var pausedByHelp = false

    enum Phase { case intro, capture, between }

    /// Une photo toutes les 1,5 s : environ 40 photos pour un tour d'une minute.
    private let interval: TimeInterval = 1.5
    private let perPass = 40

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let outcome {
                ObjectOutcomeView(stage: outcome, name: $name,
                                  note: "Vérifiez aussi les dimensions : en cas d'écart, corrigez-les ensuite dans la WebApp.",
                                  onKeep: { onDone($0); dismiss() },
                                  onRetry: { discard(); prepare() },
                                  onClose: cancel)
            } else if phase == .intro { intro } else { capture }
        }
        .visualHelp(.turntable, current: phase == .capture ? 3 : nil, isPresented: $showHelp)
        .tracksDeviceFlip()
        .onChange(of: showHelp) { _, shown in
            if shown {
                pausedByHelp = cam.running
                cam.pause()
            } else if pausedByHelp {
                resume()
            }
        }
        .onAppear { if work == nil { prepare() } }
        .onDisappear { cam.stop() }
        .onChange(of: cam.failed) { _, f in if let f { outcome = .failed(f, canRetry: false) } }
    }

    private var intro: some View {
        ZStack {
            CameraPreview(session: cam.session).ignoresSafeArea().opacity(0.55)
            VStack(alignment: .leading, spacing: 14) {
                HStack { closeButton; Spacer(); HelpButton(isPresented: $showHelp) }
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
            .upright()
        }
    }

    private var capture: some View {
        ZStack {
            CameraPreview(session: cam.session).ignoresSafeArea()
            VStack {
                HStack {
                    closeButton
                    HelpButton(isPresented: $showHelp)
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
            .upright()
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
        outcome = .processing(0)
        job = Task {
            // laisse le temps à la dernière photo d'être écrite
            try? await Task.sleep(nanoseconds: 800_000_000)
            do {
                try Task.checkCancellation()
                var cfg = PhotogrammetrySession.Configuration()
                cfg.sampleOrdering = .sequential
                cfg.featureSensitivity = .high
                cfg.isObjectMaskingEnabled = true
                let r = try await reconstructObject(in: work, configuration: cfg, name: name) { outcome = .processing($0) }
                outcome = .done(r)
            } catch {
                if Task.isCancelled { return }
                outcome = .failed("Le calcul du modèle a échoué : \(error.localizedDescription). Recommencez avec un fond plus uni, plus de lumière, et en tournant plus lentement.", canRetry: true)
            }
        }
    }

    /// Nouveau dossier de photos, retour à la première étape.
    private func prepare() {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("turntable-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir.appendingPathComponent("Images"), withIntermediateDirectories: true)
        work = dir
        outcome = nil
        phase = .intro
        pass = 1
        cam.count = 0
        cam.configure()
    }

    /// Oublie le scan en cours et ses photos.
    private func discard() {
        job?.cancel()
        cam.stop()
        if let work { try? FileManager.default.removeItem(at: work) }
        work = nil
    }

    private func cancel() {
        discard()
        dismiss()
    }
}
