import SwiftUI
import QuickLook

struct ProjectDetailView: View {
    @EnvironmentObject private var store: ProjectStore
    @Environment(\.dismiss) private var dismiss
    @State var project: Bat3DProject
    @State private var previewURL: URL?
    @State private var showFullPlan = false
    @State private var confirmDelete = false
    @State private var openRoom: UUID?

    private let cols = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                // En-tête
                VStack(alignment: .leading, spacing: 10) {
                    TextField("Nom du projet", text: $project.name, axis: .vertical)
                        .font(.system(size: 26, weight: .heavy, design: .rounded))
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
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("🗺️ Plan").font(.headline).foregroundStyle(Theme.bark)
                            Spacer()
                            Text("Toucher pour agrandir").font(.caption.bold()).foregroundStyle(Theme.bark.opacity(0.5))
                        }
                        Plan2DView(rooms: project.rooms)
                            .frame(height: 280)
                            .contentShape(Rectangle())
                            .onTapGesture { showFullPlan = true }
                        HStack(spacing: 12) {
                            legend(Color(red: 0.36, green: 0.23, blue: 0.1), "Mur"); legend(.orange, "Porte"); legend(.cyan, "Fenêtre"); legend(.green, "Passage")
                        }
                        .font(.caption2.bold()).foregroundStyle(Theme.bark.opacity(0.7))
                    }
                }

                if project.rooms.count == 1 && (project.rooms.first?.metrics.floorArea ?? 0) > 30 {
                    Card {
                        HStack(alignment: .top, spacing: 10) {
                            Text("💡").font(.title2)
                            Text("Tout le logement est dans une seule pièce. La WebApp peut le découper automatiquement en pièces (bouton « Découper en pièces »). Au prochain scan, touchez « Terminer cette pièce » avant de changer de pièce.")
                                .font(.subheadline).foregroundStyle(Theme.bark)
                        }
                    }
                }

                // Envoi vers la WebApp
                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("🚀 Continuer sur la WebApp").font(.headline).foregroundStyle(Theme.bark)
                        Text("Plans d'architecte, électricité, plomberie, métrés et 3D. Envoyez le fichier puis ouvrez-le dans la WebApp (Importer un scan).")
                            .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        ShareLink(item: store.shareableJSON(project)) {
                            Label("Envoyer le fichier", systemImage: "paperplane.fill").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySun)
                        Link(destination: URL(string: "https://dbat-d2b5d.web.app/")!) {
                            Label("Ouvrir la WebApp", systemImage: "safari.fill").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySky)
                        if project.hasModel {
                            HStack(spacing: 10) {
                                Button { previewURL = store.modelURL(project) } label: {
                                    Label("Voir en 3D", systemImage: "cube.fill").frame(maxWidth: .infinity)
                                }
                                .buttonStyle(.candySky)
                                ShareLink(item: store.modelURL(project)) {
                                    Label("USDZ", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                                }
                                .buttonStyle(.candySky)
                            }
                        }
                        if let m = project.mesh {
                            Label("Détails LiDAR enregistrés : \(m.triangleCount / 1000) k triangles", systemImage: "sparkles")
                                .font(.caption.bold()).foregroundStyle(Theme.leafDeep)
                        }
                    }
                }

                // Pièces
                Text("Pièces").font(.title2.bold()).foregroundStyle(Theme.bark).padding(.top, 4)
                ForEach($project.rooms) { $room in
                    roomCard($room)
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
        .onDisappear { store.save(project) }
        .sheet(isPresented: $showFullPlan) {
            NavigationStack {
                Plan2DView(rooms: project.rooms)
                    .padding()
                    .background(.white)
                    .navigationTitle("Plan")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("Fermer") { showFullPlan = false } }
            }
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
                }
            }
        }
    }

    private func legend(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 1).fill(color).frame(width: 14, height: 4)
            Text(label)
        }
    }
}
