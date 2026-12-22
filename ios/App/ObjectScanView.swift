import SwiftUI
import RealityKit

// Scan d'un objet (meuble, équipement) avec Object Capture d'Apple : photos guidées, puis modèle 3D calculé sur l'iPhone.

@MainActor
enum ObjectScanSupport {
    static var available: Bool { ObjectCaptureSession.isSupported && PhotogrammetrySession.isSupported }
}

/// Calcul du modèle 3D à partir d'un dossier de photos, commun aux deux modes de scan.
@MainActor
func reconstructObject(in work: URL, configuration: PhotogrammetrySession.Configuration, name: String,
                       progress: (Double) -> Void) async throws -> ScannedObjectResult {
    let out = work.appendingPathComponent("objet.usdz")
    let ps = try PhotogrammetrySession(input: work.appendingPathComponent("Images", isDirectory: true), configuration: configuration)
    return try await withTaskCancellationHandler {
        try ps.process(requests: [.modelFile(url: out, detail: .reduced)])
        outputs: for try await o in ps.outputs {
            switch o {
            case .requestProgress(_, let f): progress(f)
            case .requestError(_, let e): throw e
            case .processingCancelled: throw CancellationError()
            case .processingComplete: break outputs
            default: break
            }
        }
        try Task.checkCancellation()
        let g = try GLBWriter.convert(usdz: out)
        return ScannedObjectResult(name: name, usdz: out, glb: g.data, size: g.size)
    } onCancel: {
        ps.cancel()
    }
}

struct ObjectScanView: View {
    let onDone: (ScannedObjectResult) -> Void
    @State var name: String
    @Environment(\.dismiss) private var dismiss
    @State private var session: ObjectCaptureSession?
    @State private var work: URL?
    @State private var outcome: ObjectOutcomeView.Stage?
    @State private var job: Task<Void, Never>?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let outcome {
                ObjectOutcomeView(stage: outcome, name: $name,
                                  onKeep: { onDone($0); dismiss() },
                                  onRetry: { discard(); start() },
                                  onClose: close)
            } else if let session {
                CaptureScreen(session: session, onFinished: startProcessing, onFailed: { fail($0) }, onCancel: close)
            } else {
                ProgressView().tint(.white)
            }
        }
        .task { start() }
    }

    private func start() {
        guard ObjectScanSupport.available else {
            outcome = .failed("Cet appareil ne permet pas le scan d'objets (il faut un iPhone ou iPad avec LiDAR, iOS 17 ou plus).", canRetry: false)
            return
        }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("objscan-\(UUID().uuidString)", isDirectory: true)
        let images = dir.appendingPathComponent("Images", isDirectory: true)
        let check = dir.appendingPathComponent("Checkpoint", isDirectory: true)
        try? FileManager.default.createDirectory(at: images, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: check, withIntermediateDirectories: true)
        work = dir
        var cfg = ObjectCaptureSession.Configuration()
        cfg.checkpointDirectory = check
        let s = ObjectCaptureSession()
        s.start(imagesDirectory: images, configuration: cfg)
        session = s
    }

    private func startProcessing() {
        guard let work else { return }
        outcome = .processing(0)
        session = nil
        job = Task {
            do {
                var cfg = PhotogrammetrySession.Configuration()
                cfg.checkpointDirectory = work.appendingPathComponent("Checkpoint", isDirectory: true)
                let r = try await reconstructObject(in: work, configuration: cfg, name: name) { outcome = .processing($0) }
                outcome = .done(r)
            } catch {
                if Task.isCancelled { return }
                fail("Le calcul du modèle a échoué : \(error.localizedDescription). Recommencez en tournant lentement autour de l'objet, bien éclairé.")
            }
        }
    }

    private func fail(_ message: String) {
        session = nil
        outcome = .failed(message, canRetry: true)
    }

    /// Oublie le scan en cours et ses photos.
    private func discard() {
        job?.cancel()
        session?.cancel()
        session = nil
        outcome = nil
        if let work { try? FileManager.default.removeItem(at: work) }
        work = nil
    }

    private func close() {
        discard()
        dismiss()
    }
}

/// Écran de prise de vue : cadrage de l'objet, puis tour complet guidé par Object Capture.
private struct CaptureScreen: View {
    let session: ObjectCaptureSession
    let onFinished: () -> Void
    let onFailed: (String) -> Void
    let onCancel: () -> Void
    @State private var passDone = false

    var body: some View {
        ZStack {
            ObjectCaptureView(session: session).ignoresSafeArea()
            VStack {
                HStack {
                    Button { onCancel() } label: { Image(systemName: "xmark").font(.headline).padding(12).background(.ultraThinMaterial, in: Circle()) }
                    Spacer()
                    if case .capturing = session.state {
                        Text("\(session.numberOfShotsTaken) photos").font(.footnote.bold()).padding(8).background(.ultraThinMaterial, in: Capsule())
                    }
                }
                .padding()
                Spacer()
                Text(hint).font(.subheadline.bold()).foregroundStyle(.white).multilineTextAlignment(.center)
                    .padding(12).background(.black.opacity(0.45), in: RoundedRectangle(cornerRadius: 14)).padding(.horizontal)
                actions.padding(.bottom, 30).padding(.horizontal)
            }
            .upright()
        }
        .tracksDeviceFlip()
        .onChange(of: session.userCompletedScanPass) { _, done in if done { passDone = true } }
        .task {
            for await s in session.stateUpdates {
                switch s {
                case .completed: onFinished()
                case .failed(let e): onFailed("La prise de vue s'est arrêtée : \(e.localizedDescription)")
                default: break
                }
            }
        }
    }

    private var hint: String {
        switch session.state {
        case .initializing: return "Préparation de la caméra…"
        case .ready: return "Visez l'objet posé au sol, puis touchez « Cadrer »."
        case .detecting: return "Ajustez la boîte autour de l'objet, puis touchez « Commencer »."
        case .capturing: return passDone ? "Tour terminé. Faites un second tour plus haut ou plus bas pour plus de détails, ou terminez." : "Tournez lentement autour de l'objet, à hauteur constante."
        case .finishing: return "Enregistrement des photos…"
        default: return ""
        }
    }

    @ViewBuilder private var actions: some View {
        switch session.state {
        case .ready:
            Button { _ = session.startDetecting() } label: { Text("Cadrer l'objet").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
        case .detecting:
            HStack(spacing: 10) {
                Button { session.resetDetection() } label: { Text("Recadrer").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                Button { session.startCapturing() } label: { Text("Commencer").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
            }
        case .capturing:
            if passDone {
                HStack(spacing: 10) {
                    Button { passDone = false; session.beginNewScanPass() } label: { Text("Un autre tour").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                    Button { session.finish() } label: { Text("Terminer").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
                }
            } else if session.numberOfShotsTaken >= 20 {
                Button { session.finish() } label: { Text("Terminer maintenant").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
            }
        default:
            EmptyView()
        }
    }
}
