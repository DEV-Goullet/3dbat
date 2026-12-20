import SwiftUI
import ARKit
import RoomPlan

/// Écran de test de l'étape 1 : vérifie que l'app tourne sur l'iPhone
/// et que le LiDAR et RoomPlan sont disponibles.
struct ContentView: View {
    private let checks: [(String, Bool)] = [
        ("ARKit disponible", ARWorldTrackingConfiguration.isSupported),
        ("LiDAR (maillage 3D)", ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)),
        ("Profondeur LiDAR", ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)),
        ("RoomPlan", RoomCaptureSession.isSupported),
    ]

    private var version: String {
        let info = Bundle.main.infoDictionary
        let v = info?["CFBundleShortVersionString"] as? String ?? "?"
        let b = info?["CFBundleVersion"] as? String ?? "?"
        return "\(v) (build \(b))"
    }

    var body: some View {
        NavigationStack {
            List {
                Section("Capteurs") {
                    ForEach(checks, id: \.0) { name, ok in
                        HStack {
                            Text(name)
                            Spacer()
                            Image(systemName: ok ? "checkmark.circle.fill" : "xmark.octagon.fill")
                                .foregroundStyle(ok ? .green : .red)
                        }
                    }
                }
                Section("App") {
                    LabeledContent("Version", value: version)
                    LabeledContent("Appareil", value: UIDevice.current.model)
                    LabeledContent("iOS", value: UIDevice.current.systemVersion)
                }
            }
            .navigationTitle("3DBat")
        }
    }
}
