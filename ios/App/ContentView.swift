import SwiftUI
import ARKit
import RoomPlan

struct ContentView: View {
    @EnvironmentObject private var store: ProjectStore
    @State private var scanning = false
    @State private var measuring = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Bonjour !")
                            .font(.system(size: 38, weight: .heavy, design: .rounded))
                            .foregroundStyle(Theme.skyInk)
                        Text("Qu'est-ce qu'on prépare aujourd'hui ?")
                            .font(.headline)
                            .foregroundStyle(Theme.skyInk.opacity(0.75))
                    }
                    .padding(.top, 8)

                    Button { scanning = true } label: {
                        BigTile(title: "Scanner", subtitle: "Une pièce ou tout le logement",
                                symbol: "camera.viewfinder", color: Theme.sun, shadow: Theme.sunDeep, foreground: Theme.bark)
                    }
                    .buttonStyle(.plain)
                    .disabled(!RoomCaptureSession.isSupported)

                    Button { measuring = true } label: {
                        BigTile(title: "Mesurer", subtitle: "D'un point à un autre",
                                symbol: "ruler.fill", color: Theme.leaf, shadow: Theme.leafDeep)
                    }
                    .buttonStyle(.plain)

                    Text("Mes projets")
                        .font(.title2.bold())
                        .foregroundStyle(Theme.bark)
                        .padding(.top, 8)

                    if store.projects.isEmpty {
                        Card {
                            HStack(spacing: 14) {
                                Text("🏡").font(.system(size: 44))
                                Text("Pas encore de projet. Touchez « Scanner » et promenez l'iPhone dans la pièce.")
                                    .foregroundStyle(Theme.bark)
                            }
                        }
                    }

                    ForEach(store.projects) { p in
                        NavigationLink(value: p) {
                            Card {
                                HStack(spacing: 14) {
                                    Image(systemName: "house.fill")
                                        .font(.title2)
                                        .foregroundStyle(.white)
                                        .frame(width: 50, height: 50)
                                        .background(Theme.skyDeep, in: RoundedRectangle(cornerRadius: 16))
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(p.name).font(.headline).foregroundStyle(Theme.bark)
                                        Text("\(p.rooms.count) pièce(s) · \(p.createdAt.formatted(date: .abbreviated, time: .shortened))")
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").foregroundStyle(.secondary)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                        .contextMenu {
                            Button("Supprimer", systemImage: "trash", role: .destructive) { store.delete(p) }
                        }
                    }

                    NavigationLink {
                        DiagnosticsView()
                    } label: {
                        Label("Capteurs et version", systemImage: "info.circle")
                            .font(.footnote.bold())
                            .foregroundStyle(Theme.skyInk.opacity(0.7))
                    }
                    .padding(.top, 8)
                }
                .padding(20)
            }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle("")
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Label("3DBat", systemImage: "house.lodge.fill")
                        .labelStyle(.titleAndIcon)
                        .font(.headline.weight(.heavy))
                        .foregroundStyle(Theme.skyInk)
                }
            }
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
                            .foregroundStyle(ok ? Theme.leaf : Theme.coral)
                    }
                }
            }
            Section("App") {
                LabeledContent("Version", value: version)
                LabeledContent("iOS", value: UIDevice.current.systemVersion)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.sand.ignoresSafeArea())
        .navigationTitle("Capteurs")
    }
}
