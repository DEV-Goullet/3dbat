import SwiftUI
import ARKit
import RoomPlan

struct ContentView: View {
    @EnvironmentObject private var store: ProjectStore
    @State private var scanning = false
    @State private var measuring = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        scanning = true
                    } label: {
                        Label("Nouveau scan (une ou plusieurs pièces)", systemImage: "viewfinder")
                    }
                    .disabled(!RoomCaptureSession.isSupported)
                    Button {
                        measuring = true
                    } label: {
                        Label("Mesurer", systemImage: "ruler")
                    }
                }

                Section("Projets") {
                    if store.projects.isEmpty {
                        Text("Aucun projet. Lancez un scan pour commencer.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(store.projects) { p in
                        NavigationLink(value: p) {
                            VStack(alignment: .leading) {
                                Text(p.name).font(.headline)
                                Text("\(p.rooms.count) pièce(s) · \(p.createdAt.formatted(date: .abbreviated, time: .shortened))")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { idx in idx.map { store.projects[$0] }.forEach(store.delete) }
                }

                Section("Appareil") {
                    NavigationLink("Capteurs et version") { DiagnosticsView() }
                }
            }
            .navigationTitle("3DBat")
            .navigationDestination(for: Bat3DProject.self) { p in
                ProjectDetailView(project: p)
            }
            .fullScreenCover(isPresented: $scanning) {
                RoomScanView { rooms in
                    let name = "Scan du \(Date().formatted(date: .abbreviated, time: .shortened))"
                    _ = await store.create(name: name, rooms: rooms)
                }
            }
            .fullScreenCover(isPresented: $measuring) {
                MeasureView()
            }
        }
    }
}

struct DiagnosticsView: View {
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
                LabeledContent("iOS", value: UIDevice.current.systemVersion)
            }
        }
        .navigationTitle("Capteurs")
    }
}
