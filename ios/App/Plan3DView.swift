import SwiftUI
import SceneKit

/// Carte « Plan » de la fiche du projet : aperçu 2D, vue 3D à l'écran, et réalité augmentée à part.
struct PlanCard: View {
    let project: Bat3DProject
    /// nil si le projet n'a pas de modèle à projeter
    var onAugmentedReality: (() -> Void)?
    @State private var opened: PlanViewer.Mode?

    var body: some View {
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
                    .onTapGesture { opened = .flat }
                PlanLegend()
                Button { opened = .volume } label: {
                    Label("Voir en 3D", systemImage: "cube.fill").frame(maxWidth: .infinity)
                }
                .buttonStyle(.candyLeaf)
                .disabled(project.rooms.allSatisfy { $0.walls.isEmpty })
                .padding(.top, 4)
                if let onAugmentedReality {
                    Button(action: onAugmentedReality) {
                        Label("Projeter en réalité augmentée", systemImage: "arkit").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.candySky)
                }
            }
        }
        .fullScreenCover(item: $opened) { PlanViewer(project: project, mode: $0) }
    }
}

struct PlanLegend: View {
    var body: some View {
        HStack(spacing: 12) {
            item(Color(red: 0.36, green: 0.23, blue: 0.1), "Mur"); item(.orange, "Porte"); item(.cyan, "Fenêtre"); item(.green, "Passage"); item(Theme.sun, "Meuble")
        }
        .font(.caption2.bold()).foregroundStyle(Theme.bark.opacity(0.7))
    }

    private func item(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 1).fill(color).frame(width: 14, height: 4)
            Text(label)
        }
    }
}

/// Plan en plein écran, à plat ou en volume.
struct PlanViewer: View {
    enum Mode: String, CaseIterable, Identifiable {
        case flat = "2D", volume = "3D"
        var id: Self { self }
    }

    let project: Bat3DProject
    @State var mode: Mode
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button("Fermer") { dismiss() }
                    .font(.body.weight(.semibold))
                    .frame(width: 80, height: 44, alignment: .leading)
                Spacer()
                Picker("Affichage du plan", selection: $mode) {
                    ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .frame(width: 150)
                Spacer()
                Color.clear.frame(width: 80, height: 44)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .background(.white)
            Divider()
            if mode == .flat {
                ZoomablePlan(rooms: project.rooms)
                PlanLegend().padding(.bottom, 12)
            } else {
                Plan3DView(project: project)
            }
        }
        .background(Color.white.ignoresSafeArea())
    }
}

/// Maquette 3D du logement, sans caméra : tourner, zoomer, toucher un élément pour lire ses cotes.
struct Plan3DView: View {
    let project: Bat3DProject
    @State private var model: Plan3DModel?
    @State private var failed = false
    @State private var resetCount = 0
    @State private var zoomStep = OrbitSceneView.ZoomStep()
    @State private var info: Plan3DModel.Info?
    @State private var fullWalls = false
    @State private var furniture = true
    @State private var lidar = false
    @State private var lidarNode: SCNNode?
    @State private var lidarFailed = false
    @State private var camera = CameraBox()

    /// Caméra en cours, lue au moment de changer l'affichage des murs.
    private final class CameraBox { weak var view: SCNView? }

    private var hasFurniture: Bool { project.rooms.contains { !$0.objects.isEmpty } }

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            if let model {
                VStack(spacing: 0) {
                    ZStack(alignment: .topTrailing) {
                        OrbitSceneView(stage: model.stage, resetCount: resetCount, zoomStep: zoomStep, label: "Maquette 3D du logement",
                                       delegate: model, onResize: model.resize, onReady: { camera.view = $0 }) { view, point in
                            info = model.select(in: view, at: point)
                        }
                        VStack(spacing: 10) {
                            RoundIconButton(symbol: "plus", label: "Zoom avant") { zoomStep.advance(by: ZoomGlide.step) }
                            RoundIconButton(symbol: "minus", label: "Zoom arrière") { zoomStep.advance(by: 1 / ZoomGlide.step) }
                            RoundIconButton(symbol: "arrow.counterclockwise", label: "Recentrer") { resetCount += 1 }
                        }
                        .padding(12)
                    }
                    panel
                }
            } else if failed {
                Text("Aucun mur dans ce projet : il n'y a rien à montrer en 3D.")
                    .font(.subheadline).foregroundStyle(Theme.bark).multilineTextAlignment(.center).padding()
            } else {
                ProgressView()
            }
        }
        .task {
            guard model == nil else { return }
            let (rooms, niches, reveals, thickness) = (project.rooms, project.niches ?? [], project.openingProps ?? [:], project.wallThickness ?? [:])
            let built = await Task.detached(priority: .userInitiated) { Plan3DModel(rooms: rooms, niches: niches, reveals: reveals, thickness: thickness) }.value
            model = built
            failed = built == nil
        }
        .task(id: lidar) {
            guard lidar, lidarNode == nil, let mesh = project.mesh else { return }
            let node = await Task.detached(priority: .userInitiated) { LidarOverlay.node(mesh) }.value
            lidarNode = node
            lidarFailed = node == nil
            if lidar { model?.showLidar(node) }
        }
        .onChange(of: lidar) { _, on in model?.showLidar(on ? lidarNode : nil) }
        .onChange(of: furniture) { _, on in model?.showFurniture(on) }
        .onChange(of: fullWalls) { _, on in model?.openNearWalls(!on, camera: camera.view?.pointOfView) }
    }

    private var panel: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(info?.title ?? "Touchez un élément pour lire ses cotes")
                    .font(.subheadline.bold()).foregroundStyle(Theme.bark)
                Text(info?.detail ?? "Un doigt pour tourner, deux pour déplacer, pincez pour zoomer")
                    .font(.caption).foregroundStyle(Theme.bark.opacity(0.7))
            }
            .lineLimit(1).minimumScaleFactor(0.75)
            .accessibilityElement(children: .combine)
            HStack(spacing: 8) {
                chip("Murs entiers", "square.split.bottomrightquarter", $fullWalls)
                if hasFurniture { chip("Meubles", "sofa.fill", $furniture) }
                if project.mesh != nil { chip("Relevé LiDAR", "sparkles", $lidar) }
            }
            if lidar {
                Text(lidarFailed ? "Le relevé LiDAR de ce projet est illisible."
                     : lidarNode == nil ? "Préparation du relevé…"
                     : "En cuivre, ce que le LiDAR a réellement vu. Là où il s'écarte des murs, le plan est à vérifier.")
                    .font(.caption).foregroundStyle(Theme.bark.opacity(0.7))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(16)
        .frame(maxWidth: 560, alignment: .leading)
        .frame(maxWidth: .infinity)
        .background(Color.white.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Divider() }
    }

    private func chip(_ title: String, _ symbol: String, _ on: Binding<Bool>) -> some View {
        Button { on.wrappedValue.toggle() } label: {
            Label(title, systemImage: symbol)
                .font(.caption.bold()).lineLimit(1).minimumScaleFactor(0.8)
                .padding(.horizontal, 10).frame(minHeight: 44)
                .frame(maxWidth: .infinity)
                .foregroundStyle(on.wrappedValue ? .white : Theme.skyInk)
                .background(on.wrappedValue ? Theme.skyDeep : Theme.sand2, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on.wrappedValue ? .isSelected : [])
    }
}
