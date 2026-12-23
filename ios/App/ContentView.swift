import SwiftUI
import ARKit
import RoomPlan

struct ContentView: View {
    @EnvironmentObject private var store: ProjectStore
    @State private var path = NavigationPath()
    @State private var scanning = false
    @State private var pickScanProject = false
    @State private var measuring = false
    @State private var pickObjectProject = false
    @State private var objectTarget: Bat3DProject?
    @State private var viewed: ProjectObject?

    /// Projet à ouvrir directement sur la reprise du scan.
    private struct ResumeRoute: Hashable { let project: Bat3DProject }

    /// Objet scanné et le projet qui le contient.
    private struct ProjectObject: Identifiable {
        let project: Bat3DProject
        let object: ScannedObject
        var id: UUID { object.id }
    }

    /// Tous les objets scannés, du plus récent au plus ancien.
    private var scannedObjects: [ProjectObject] {
        store.projects.flatMap { p in (p.objects ?? []).map { ProjectObject(project: p, object: $0) } }
            .sorted { $0.object.createdAt > $1.object.createdAt }
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("PRÉPARATION DE CHANTIER")
                            .font(.caption.weight(.semibold)).tracking(1.4)
                            .foregroundStyle(Theme.skyDeep)
                        Text("Bonjour")
                            .font(.system(size: 34, weight: .bold))
                            .foregroundStyle(Theme.skyInk)
                        Text("Que prépare-t-on aujourd'hui ?")
                            .font(.headline)
                            .foregroundStyle(Theme.skyInk.opacity(0.75))
                    }
                    .padding(.top, 8)

                    Button {
                        if store.projects.isEmpty { scanning = true } else { pickScanProject = true }
                    } label: {
                        BigTile(title: "Scanner", subtitle: "Une pièce ou tout le logement",
                                symbol: "camera.viewfinder", color: Theme.skyDeep, shadow: Theme.skyInk)
                    }
                    .buttonStyle(.plain)
                    .disabled(!RoomCaptureSession.isSupported)
                    .confirmationDialog("Que voulez-vous scanner ?", isPresented: $pickScanProject, titleVisibility: .visible) {
                        Button("Nouveau projet") { scanning = true }
                        ForEach(store.projects.prefix(6)) { p in
                            Button("Compléter « \(p.name) »") { path.append(ResumeRoute(project: p)) }
                        }
                        Button("Annuler", role: .cancel) {}
                    }

                    Button { measuring = true } label: {
                        BigTile(title: "Mesurer", subtitle: "D'un point à un autre",
                                symbol: "ruler.fill", color: Theme.sun, shadow: Theme.sunDeep)
                    }
                    .buttonStyle(.plain)

                    Button {
                        if store.projects.count == 1 { objectTarget = store.projects.first }
                        else { pickObjectProject = true }
                    } label: {
                        BigTile(title: "Scanner un meuble",
                                subtitle: store.projects.isEmpty ? "Scannez d'abord une pièce" : "En 3D, pour le placer dans un projet",
                                symbol: "cube.transparent", color: Theme.leafDeep, shadow: Theme.skyInk)
                    }
                    .buttonStyle(.plain)
                    .disabled(store.projects.isEmpty || !(ObjectScanSupport.available || TurntableCamera.available))
                    .confirmationDialog("Ajouter le meuble à quel projet ?", isPresented: $pickObjectProject, titleVisibility: .visible) {
                        ForEach(store.projects.prefix(8)) { p in
                            Button(p.name) { objectTarget = p }
                        }
                        Button("Annuler", role: .cancel) {}
                    }

                    if !scannedObjects.isEmpty {
                        Text("Mes meubles scannés")
                            .font(.title2.bold())
                            .foregroundStyle(Theme.bark)
                            .padding(.top, 8)
                        ScrollView(.horizontal, showsIndicators: false) {
                            LazyHStack(spacing: 12) {
                                ForEach(scannedObjects) { item in
                                    Button { viewed = item } label: {
                                        ObjectCard(object: item.object, usdz: store.objectUSDZ(item.project, item.object.id))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                            .padding(.horizontal, 20)
                        }
                        .padding(.horizontal, -20)
                    }

                    LinkStatusCard()

                    Text("Mes projets")
                        .font(.title2.bold())
                        .foregroundStyle(Theme.bark)
                        .padding(.top, 8)

                    if store.projects.isEmpty {
                        Card {
                            HStack(spacing: 14) {
                                Text("🏡").font(.system(size: 44))
                                Text("Pas encore de projet. Touchez « Scanner » : l'app vous guide pièce par pièce.")
                                    .foregroundStyle(Theme.bark)
                            }
                        }
                    }

                    ForEach(store.projects) { p in
                        NavigationLink(value: p) {
                            Card {
                                HStack(spacing: 14) {
                                    Text(p.rooms.count > 1 ? "🏡" : roomEmoji(p.rooms.first?.name ?? ""))
                                        .font(.system(size: 30))
                                        .frame(width: 56, height: 56)
                                        .background(Theme.sand2, in: RoundedRectangle(cornerRadius: 18))
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(p.name).font(.headline).foregroundStyle(Theme.bark).lineLimit(2)
                                        HStack(spacing: 6) {
                                            Pill(text: p.rooms.count <= 1 ? "\(p.rooms.count) pièce" : "\(p.rooms.count) pièces", color: Theme.sky.opacity(0.35))
                                            Pill(text: fmt(p.totalArea, "m²", digits: 0), color: Theme.sun.opacity(0.35))
                                            if p.mesh != nil { Pill(text: "✨ détails", color: Theme.leaf.opacity(0.25)) }
                                        }
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").foregroundStyle(Theme.bark.opacity(0.4))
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
                    HStack(spacing: 8) {
                        Image("Logo").resizable().scaledToFit().frame(width: 30, height: 30)
                        Text("3DBat")
                    }
                        .font(.headline.weight(.bold))
                        .foregroundStyle(Theme.skyInk)
                }
            }
            .navigationDestination(for: Bat3DProject.self) { p in
                ProjectDetailView(project: p)
            }
            .navigationDestination(for: ResumeRoute.self) { r in
                ProjectDetailView(project: r.project, scanOnAppear: true)
            }
            .fullScreenCover(isPresented: $scanning) {
                RoomScanView { result in
                    let name = "Scan du \(frenchDate(Date()))"
                    // Le projet s'ouvre : on y voit les pièces et on peut reprendre le scan.
                    path.append(await store.create(name: name, result: result))
                }
            }
            .fullScreenCover(isPresented: $measuring) {
                MeasureView()
            }
            .fullScreenCover(item: $objectTarget) { target in
                ObjectScanFlow { r in
                    var p = store.projects.first { $0.id == target.id } ?? target
                    store.addObject(r, to: &p)
                }
            }
            .fullScreenCover(item: $viewed) { item in
                ObjectViewerView(object: item.object, projectName: item.project.name, usdz: { store.objectUSDZ(item.project, $0) },
                                 onReplace: { id, r in
                                     var p = store.projects.first { $0.id == item.project.id } ?? item.project
                                     return store.addObject(r, to: &p, replacing: id)
                                 },
                                 onDelete: { id in
                                     var p = store.projects.first { $0.id == item.project.id } ?? item.project
                                     store.removeObject(id, from: &p)
                                 })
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
