import SwiftUI
import RoomPlan

/// Pilote RoomCaptureView. Plusieurs pièces peuvent être scannées à la suite
/// sans couper la session AR, pour que StructureBuilder puisse les assembler.
final class RoomScanController: NSObject, ObservableObject, RoomCaptureViewDelegate {
    enum Phase { case scanning, processing, reviewing }

    @Published var phase: Phase = .scanning
    @Published var rooms: [CapturedRoom] = []
    @Published var errorMessage: String?

    lazy var captureView: RoomCaptureView = {
        let v = RoomCaptureView(frame: .zero)
        v.delegate = self
        return v
    }()

    override init() { super.init() }
    required init?(coder: NSCoder) { super.init() }
    func encode(with coder: NSCoder) {}

    func startRoom() {
        errorMessage = nil
        captureView.captureSession.run(configuration: RoomCaptureSession.Configuration())
        phase = .scanning
    }

    func finishRoom() {
        phase = .processing
        captureView.captureSession.stop(pauseARSession: false)
    }

    func cancel() {
        captureView.captureSession.stop()
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        true
    }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        DispatchQueue.main.async {
            if let error { self.errorMessage = error.localizedDescription }
            self.rooms.append(processedResult)
            self.phase = .reviewing
        }
    }
}

struct RoomCaptureRepresentable: UIViewRepresentable {
    let controller: RoomScanController
    func makeUIView(context: Context) -> RoomCaptureView { controller.captureView }
    func updateUIView(_ uiView: RoomCaptureView, context: Context) {}
}

struct RoomScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller = RoomScanController()
    @State private var saving = false
    let onSave: ([CapturedRoom]) async -> Void

    var body: some View {
        ZStack {
            RoomCaptureRepresentable(controller: controller)
                .ignoresSafeArea()

            VStack {
                HStack {
                    Button("Annuler") {
                        controller.cancel()
                        dismiss()
                    }
                    .buttonStyle(.bordered)
                    Spacer()
                    Text("Pièces : \(controller.rooms.count)")
                        .padding(8)
                        .background(.ultraThinMaterial, in: Capsule())
                }
                .padding()

                if let msg = controller.errorMessage {
                    Text(msg).font(.footnote).padding(8)
                        .background(.red.opacity(0.8), in: RoundedRectangle(cornerRadius: 8))
                        .foregroundStyle(.white)
                }

                Spacer()

                Group {
                    switch controller.phase {
                    case .scanning:
                        Button("Terminer cette pièce") { controller.finishRoom() }
                            .buttonStyle(.borderedProminent)
                    case .processing:
                        ProgressView("Calcul de la pièce…")
                            .padding()
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12))
                    case .reviewing:
                        HStack(spacing: 16) {
                            Button("Pièce suivante") { controller.startRoom() }
                                .buttonStyle(.bordered)
                            Button(saving ? "Enregistrement…" : "Enregistrer") {
                                saving = true
                                Task {
                                    await onSave(controller.rooms)
                                    dismiss()
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(saving || controller.rooms.isEmpty)
                        }
                    }
                }
                .controlSize(.large)
                .padding(.bottom, 40)
            }
        }
        .onAppear { controller.startRoom() }
    }
}
