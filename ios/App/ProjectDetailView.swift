import SwiftUI
import QuickLook
import RoomPlan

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
                        Text("🕳️ Niches et murs épais").font(.headline).foregroundStyle(Theme.bark)
                        Text("Mesurez une niche, ou la profondeur d'une fenêtre dans un mur épais. L'app vous guide.")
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
                        ForEach(project.wallOpenings.filter { project.openingProps?[$0.id.uuidString]?.reveal != nil }) { o in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(o.title).font(.subheadline.bold()).foregroundStyle(Theme.bark)
                                    Text(revealDetail(o)).font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
                                }
                                Spacer()
                                Button(role: .destructive) {
                                    project.removeReveal(of: o.id)
                                    store.save(project)
                                } label: { Image(systemName: "trash") }
                                    .accessibilityLabel("Retirer le retrait")
                            }
                            .padding(10)
                            .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                        }
                        Button { measuringNiche = true } label: {
                            Label("Mesurer un renfoncement", systemImage: "viewfinder").frame(maxWidth: .infinity)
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
            NicheMeasureView(project: project, onSave: { n in
                project.addNiche(n)
                store.save(project)
            }, onSaveReveal: { depth, wall, ids in
                project.setReveal(depth, wall: wall, of: ids)
                store.save(project)
            })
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

    private func revealDetail(_ o: WallOpeningRef) -> String {
        func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }
        var text = "\(o.roomName) · cadre à \(cm(project.openingProps?[o.id.uuidString]?.reveal ?? 0)) cm du bord"
        if let t = project.wallThickness?[o.wallID.uuidString] { text += " · mur \(cm(t)) cm" }
        return text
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
