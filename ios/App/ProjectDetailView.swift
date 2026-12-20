import SwiftUI
import QuickLook

struct ProjectDetailView: View {
    @EnvironmentObject private var store: ProjectStore
    @Environment(\.dismiss) private var dismiss
    @State var project: Bat3DProject
    @State private var previewURL: URL?
    @State private var showFullPlan = false
    @State private var confirmDelete = false

    var body: some View {
        List {
            Section("Nom") {
                TextField("Nom du projet", text: $project.name)
                    .onSubmit { store.save(project) }
            }

            Section("Plan") {
                Plan2DView(rooms: project.rooms)
                    .frame(height: 300)
                    .contentShape(Rectangle())
                    .onTapGesture { showFullPlan = true }
                HStack(spacing: 12) {
                    legend(Color(red: 0.36, green: 0.23, blue: 0.1), "Mur"); legend(.orange, "Porte"); legend(.cyan, "Fenêtre"); legend(.green, "Ouverture")
                }
                .font(.caption2)
            }

            ForEach($project.rooms) { $room in
                Section {
                    TextField("Nom de la pièce", text: $room.name)
                        .onSubmit { store.save(project) }
                    let m = room.metrics
                    if let f = m.floorArea { LabeledContent("Surface au sol", value: fmt(f, "m²")) }
                    LabeledContent("Hauteur moyenne", value: fmt(m.height, "m"))
                    LabeledContent("Périmètre", value: fmt(m.perimeter, "m"))
                    LabeledContent("Murs (brut)", value: fmt(m.wallGross, "m²"))
                    LabeledContent("Ouvertures", value: fmt(m.openingsArea, "m²"))
                    LabeledContent("Murs à peindre (net)", value: fmt(m.wallNet, "m²"))
                    LabeledContent("Plinthes", value: fmt(m.skirting, "m"))
                    LabeledContent("Peinture (2 couches, 10 m²/L)", value: fmt(m.paintLiters, "L", digits: 1))
                    LabeledContent("Éléments", value: "\(room.walls.count) murs, \(room.doors.count) portes, \(room.windows.count) fenêtres, \(room.objects.count) meubles")
                } header: {
                    Text(room.name)
                }
            }

            Section("Exporter") {
                if project.hasModel {
                    Button {
                        previewURL = store.modelURL(project)
                    } label: {
                        Label("Voir en 3D", systemImage: "cube.fill")
                    }
                    ShareLink(item: store.modelURL(project)) {
                        Label("Partager le modèle 3D (USDZ)", systemImage: "square.and.arrow.up")
                    }
                }
                ShareLink(item: store.shareableJSON(project)) {
                    Label("Envoyer vers la WebApp (fichier .bat3d.json)", systemImage: "arrow.up.doc")
                }
                Link(destination: URL(string: "https://dev-goullet.github.io/3dbat/")!) {
                    Label("Ouvrir la WebApp", systemImage: "safari")
                }
            }

            Section {
                Button("Supprimer le projet", role: .destructive) { confirmDelete = true }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.sand.ignoresSafeArea())
        .navigationTitle(project.name)
        .navigationBarTitleDisplayMode(.inline)
        .quickLookPreview($previewURL)
        .onDisappear { store.save(project) }
        .sheet(isPresented: $showFullPlan) {
            NavigationStack {
                Plan2DView(rooms: project.rooms)
                    .padding()
                    .navigationTitle("Plan")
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

    private func legend(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 1).fill(color).frame(width: 14, height: 4)
            Text(label)
        }
    }
}
