import SwiftUI
import RealityKit

// Scan d'un objet (meuble, équipement) avec Object Capture d'Apple : photos guidées, puis modèle 3D calculé sur l'iPhone.

struct ScannedObjectResult {
    let name: String
    let usdz: URL
    let glb: Data
    let size: SIMD3<Float>
}

enum ObjectScanSupport {
    static var available: Bool { ObjectCaptureSession.isSupported && PhotogrammetrySession.isSupported }
}

struct ObjectScanView: View {
    let onDone: (ScannedObjectResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var session: ObjectCaptureSession?
    @State private var work: URL?
    @State private var phase: Phase = .capture
    @State private var progress: Double = 0
    @State private var name = "Meuble"
    @State private var error: String?
    @State private var result: ScannedObjectResult?

    enum Phase { case capture, processing, done }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch phase {
            case .capture:
                if let session { CaptureScreen(session: session, onFinished: startProcessing, onCancel: cancel) }
                else { ProgressView().tint(.white) }
            case .processing, .done:
                processingScreen
            }
        }
        .task { start() }
        .alert("Scan impossible", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("Fermer") { cancel() }
        } message: { Text(error ?? "") }
    }

    private var processingScreen: some View {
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

    private func start() {
        guard ObjectScanSupport.available else {
            error = "Cet appareil ne permet pas le scan d'objets (il faut un iPhone ou iPad avec LiDAR, iOS 17 ou plus)."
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
        phase = .processing
        session = nil
        Task {
            do {
                let images = work.appendingPathComponent("Images", isDirectory: true)
                let out = work.appendingPathComponent("objet.usdz")
                var cfg = PhotogrammetrySession.Configuration()
                cfg.checkpointDirectory = work.appendingPathComponent("Checkpoint", isDirectory: true)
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
                self.error = "Le calcul du modèle a échoué : \(error.localizedDescription). Recommencez en tournant lentement autour de l'objet, bien éclairé."
            }
        }
    }

    private func cancel() {
        session?.cancel()
        if let work, result == nil { try? FileManager.default.removeItem(at: work) }
        dismiss()
    }
}

/// Écran de prise de vue : cadrage de l'objet, puis tour complet guidé par Object Capture.
private struct CaptureScreen: View {
    @ObservedObject var session: ObjectCaptureSession
    let onFinished: () -> Void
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
        }
        .onChange(of: session.userCompletedScanPass) { _, done in if done { passDone = true } }
        .task {
            for await s in session.stateUpdates {
                if case .completed = s { onFinished() }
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
