import QuickLook
import SwiftUI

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



struct ProjectDetailView: View {
    @EnvironmentObject private var store: ProjectStore
    @Environment(\.dismiss) private var dismiss
    @State var project: Bat3DProject
    /// Ouvre directement le scan de nouvelles pièces
    @State var scanOnAppear = false
    @State private var previewURL: URL?
    @State private var confirmDelete = false
    @State private var openRoom: UUID?
    @State private var measuringNiche = false
    @State private var scanningObject = false
    @State private var viewedObject: ScannedObject?
    @State private var scan: ScanResume?
    /// Pièces scannées sans repère, à placer dès que l'écran de scan est fermé
    @State private var toPlace: Set<UUID> = []
    @State private var placing: PlacementTask?
    @State private var roomToRemove: RoomData?

    private let cols = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                // En-tête
                VStack(alignment: .leading, spacing: 10) {
                    TextField("Nom du projet", text: $project.name, axis: .vertical)
                        .font(.system(size: 26, weight: .bold))
                        .foregroundStyle(Theme.skyInk)
                        .onSubmit { store.save(project) }
                    Text(frenchDate(project.createdAt)).font(.subheadline.bold()).foregroundStyle(Theme.skyInk.opacity(0.6))
                    LazyVGrid(columns: cols, spacing: 10) {
                        StatTile(value: "\(project.rooms.count)", label: project.rooms.count > 1 ? "pièces" : "pièce", color: Theme.sky.opacity(0.35))
                        StatTile(value: fmt(project.totalArea, "m²", digits: 1), label: "surface au sol", color: Theme.sun.opacity(0.35))
                        StatTile(value: fmt(project.rooms.reduce(0) { $0 + $1.metrics.wallNet }, "m²", digits: 0), label: "murs à peindre", color: Theme.leaf.opacity(0.22))
                        StatTile(value: "\(project.rooms.reduce(0) { $0 + $1.doors.count + $1.windows.count })", label: "portes et fenêtres", color: Theme.coral.opacity(0.2))
                    }
                }

                // Plan
                PlanCard(project: project, onAugmentedReality: project.hasModel ? { previewURL = store.modelURL(project) } : nil)

                // Objets scannés
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("🪑 Meubles et objets scannés").font(.headline).foregroundStyle(Theme.bark)
                        if project.objects?.isEmpty ?? true {
                            Text("Scannez un meuble : l'app calcule son modèle 3D à sa vraie taille et l'affiche ici. Dans la WebApp, vous le placez sur le plan et en 3D.")
                                .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        }
                        ForEach(project.objects ?? []) { o in
                            Button { viewedObject = o } label: { ObjectRow(object: o, usdz: store.objectUSDZ(project, o.id)) }
                                .buttonStyle(.plain)
                        }
                        Button { scanningObject = true } label: {
                            Label("Scanner un meuble", systemImage: "cube.transparent").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySun)
                        .disabled(!(ObjectScanSupport.available || TurntableCamera.available))
                        if !ObjectScanSupport.available {
                            Text("Il faut un iPhone ou iPad avec LiDAR sous iOS 17 ou plus.").font(.caption).foregroundStyle(Theme.coral)
                        }
                    }
                }

                if project.rooms.count == 1 && (project.rooms.first?.metrics.floorArea ?? 0) > 30 {
                    Card {
                        HStack(alignment: .top, spacing: 10) {
                            Text("💡").font(.title2)
                            Text("Tout le logement est dans une seule pièce. La WebApp peut le découper automatiquement en pièces (bouton « Découper en pièces »). Au prochain scan, touchez « Pièce terminée » avant de changer de pièce.")
                                .font(.subheadline).foregroundStyle(Theme.bark)
                        }
                    }
                }

                // Envoi vers la WebApp
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("🚀 Continuer sur la WebApp").font(.headline).foregroundStyle(Theme.bark)
                        Text(CloudLink.shared.linked
                             ? "Plans d'architecte, électricité, plomberie, métrés et 3D. Le projet est envoyé tout seul sur votre compte."
                             : "Plans d'architecte, électricité, plomberie, métrés et 3D. Connectez la WebApp (accueil) pour un envoi automatique, ou envoyez le fichier.")
                            .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        ProjectSendStatus(project: project)
                        ShareLink(item: store.shareableJSON(project)) {
                            Label("Envoyer le fichier", systemImage: "paperplane.fill").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(CloudLink.shared.linked ? CandyButtonStyle.candySky : CandyButtonStyle.candySun)
                        Link(destination: URL(string: "https://x3dbat.web.app/")!) {
                            Label("Ouvrir la WebApp", systemImage: "safari.fill").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySky)
                        if project.hasModel {
                            ShareLink(item: store.modelURL(project)) {
                                Label("Partager le modèle USDZ", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.candySky)
                        }
                        if let m = project.mesh {
                            Label("Détails LiDAR enregistrés : \(m.triangleCount / 1000) k triangles", systemImage: "sparkles")
                                .font(.caption.bold()).foregroundStyle(Theme.leafDeep)
                        }
                    }
                }

                // Niches mesurées sur place
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("🕳️ Niches et renfoncements").font(.headline).foregroundStyle(Theme.bark)
                        Text("Le scan ne voit pas toujours les niches. Mesurez-les ici en visant 4 points, l'app vous guide.")
                            .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        ForEach(project.niches ?? []) { n in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(n.label ?? "Niche").font(.subheadline.bold()).foregroundStyle(Theme.bark)
                                    Text("\(Int((n.w * 100).rounded())) × \(Int((n.h * 100).rounded())) cm · à \(Int((n.b * 100).rounded())) cm du sol · prof. \(Int((n.d * 100).rounded())) cm")
                                        .font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
                                }
                                Spacer()
                                Button(role: .destructive) {
                                    project.niches?.removeAll { $0.id == n.id }
                                    store.save(project)
                                } label: { Image(systemName: "trash") }
                            }
                            .padding(10)
                            .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                        }
                        Button { measuringNiche = true } label: {
                            Label("Mesurer une niche", systemImage: "viewfinder").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySun)
                        .disabled(project.rooms.isEmpty)
                    }
                }

                // Pièces
                Text("Pièces").font(.title2.bold()).foregroundStyle(Theme.bark).padding(.top, 4)
                ForEach($project.rooms) { $room in
                    roomCard($room)
                }
                Button { scan = store.resume(project) } label: {
                    Label("Ajouter des pièces", systemImage: "camera.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.candySun)
                .disabled(!RoomCaptureSession.isSupported)
                let movable = store.movableRooms(project)
                if !movable.isEmpty {
                    Button { placing = PlacementTask(rooms: movable) } label: {
                        Label("Replacer les dernières pièces ajoutées", systemImage: "arrow.up.and.down.and.arrow.left.and.right").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.candySky)
                }

                Button(role: .destructive) { confirmDelete = true } label: {
                    Label("Supprimer le projet", systemImage: "trash").font(.subheadline.bold())
                }
                .padding(.top, 6)
            }
            .padding(20)
        }
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .quickLookPreview($previewURL)
        .onAppear {
            guard scanOnAppear else { return }
            scanOnAppear = false
            scan = store.resume(project)
        }
        .onDisappear { store.save(project) }
        .fullScreenCover(isPresented: $measuringNiche) {
            NicheMeasureView(project: project) { n in
                project.niches = (project.niches ?? []) + [n]
                store.save(project)
            }
        }
        .fullScreenCover(item: $scan, onDismiss: {
            if !toPlace.isEmpty { placing = PlacementTask(rooms: toPlace) }
            toPlace = []
        }) { resume in
            RoomScanView(resume: resume) { result in
                var p = project
                toPlace = await store.add(result, to: &p)
                project = p
            }
        }
        .fullScreenCover(item: $placing) { task in
            RoomPlacementView(rooms: project.rooms, moving: task.rooms) { step in
                store.move(task.rooms, by: step, in: &project)
            }
        }
        .confirmationDialog("Supprimer « \(roomToRemove?.name ?? "") » du projet ?", isPresented: Binding(get: { roomToRemove != nil }, set: { if !$0 { roomToRemove = nil } }),
                            titleVisibility: .visible, presenting: roomToRemove) { room in
            Button("Supprimer la pièce", role: .destructive) { store.removeRoom(room.id, from: &project) }
        }
        .fullScreenCover(isPresented: $scanningObject) {
            ObjectScanFlow { r in store.addObject(r, to: &project) }
        }
        .fullScreenCover(item: $viewedObject) { o in
            ObjectViewerView(object: o, projectName: project.name, usdz: { store.objectUSDZ(project, $0) },
                             onReplace: { store.addObject($1, to: &project, replacing: $0) },
                             onDelete: { store.removeObject($0, from: &project) })
        }
        .confirmationDialog("Supprimer ce projet ?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Supprimer", role: .destructive) {
                store.delete(project)
                dismiss()
            }
        }
    }

    private func roomCard(_ room: Binding<RoomData>) -> some View {
        let m = room.wrappedValue.metrics
        let open = openRoom == room.wrappedValue.id
        return Card {
            VStack(alignment: .leading, spacing: 12) {
                Button {
                    withAnimation(.spring(duration: 0.3)) { openRoom = open ? nil : room.wrappedValue.id }
                } label: {
                    HStack(spacing: 12) {
                        Text(roomEmoji(room.wrappedValue.name)).font(.system(size: 28))
                            .frame(width: 50, height: 50)
                            .background(Theme.sand2, in: RoundedRectangle(cornerRadius: 16))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(room.wrappedValue.name).font(.headline).foregroundStyle(Theme.bark)
                            Text("\(m.floorArea.map { fmt($0, "m²") } ?? "–") · hauteur \(fmt(m.height, "m"))")
                                .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.65))
                        }
                        Spacer()
                        Image(systemName: "chevron.down").rotationEffect(.degrees(open ? 180 : 0)).foregroundStyle(Theme.bark.opacity(0.4))
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if open {
                    TextField("Nom de la pièce", text: room.name)
                        .padding(10)
                        .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                        .onSubmit { store.save(project) }
                    LazyVGrid(columns: cols, spacing: 10) {
                        StatTile(value: fmt(m.perimeter, "m"), label: "périmètre")
                        StatTile(value: fmt(m.wallNet, "m²"), label: "murs à peindre")
                        StatTile(value: fmt(m.skirting, "m"), label: "plinthes")
                        StatTile(value: fmt(m.paintLiters, "L", digits: 1), label: "peinture (2 couches)")
                    }
                    Text("\(room.wrappedValue.walls.count) murs · \(room.wrappedValue.doors.count) portes · \(room.wrappedValue.windows.count) fenêtres · \(room.wrappedValue.objects.count) meubles")
                        .font(.caption.bold()).foregroundStyle(Theme.bark.opacity(0.6))
                    HStack(spacing: 10) {
                        Button { scan = store.resume(project, redo: room.wrappedValue) } label: {
                            Label("Refaire le scan", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySky)
                        .disabled(!RoomCaptureSession.isSupported)
                        Button { roomToRemove = room.wrappedValue } label: { Image(systemName: "trash") }
                            .buttonStyle(.candySky)
                            .accessibilityLabel("Supprimer la pièce")
                    }
                }
            }
        }
    }
}

