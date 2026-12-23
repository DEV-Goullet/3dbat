import SwiftUI
import simd
let demo = NicheScan(niches: [FoundNiche(wall: WallFace(id: UUID(), origin: [0, 0, 0], along: [1, 0, 0], outward: [0, 0, -1], length: 4, height: 2.5), s: 1.2, b: 1.1, w: 0.62, h: 0.4, d: 0.18)])
final class Fake: ObservableObject {
  enum Phase { case scanning, processing, reviewing, details }
  static let n = Int(ProcessInfo.processInfo.environment["SCENE"] ?? "0")!
  static let flip = n == 4
  @Published var phase: Phase = [.scanning, .scanning, .details, .reviewing, .scanning][n]
  @Published var rooms = n == 3 ? [1] : []
  @Published var names = ["Séjour"]
  @Published var errorMessage: String?
  @Published var nicheScan: NicheScan = n == 2 || n == 3 ? demo : NicheScan()
  @Published var tipIndex = n == 1 ? 3 : 0
  @Published var cameraAspect: CGFloat = 3 / 4
    static let tips = [
        "Faites lentement le tour de la pièce, l'iPhone à hauteur de poitrine.",
        "Visez aussi le haut des murs et le plafond.",
        "Approchez-vous des fenêtres et des portes une seconde.",
        "Une pièce à la fois : touchez « Terminer cette pièce » avant de changer de pièce.",
    ]

  func startRoom() {}; func finishRoom() {}; func cancel() {}; func startDetails() {}; func finishDetails() {}
}
struct Mire: View { var body: some View { Canvas { c, z in
  c.fill(Path(CGRect(origin: .zero, size: z)), with: .color(.gray))
  for i in 0...6 { for j in 0...8 { let u = z.width/6, v = z.height/8
    c.stroke(Path(CGRect(x: CGFloat(i)*u, y: CGFloat(j)*v, width: u, height: v)), with: .color(.white), lineWidth: 1) } }
  c.stroke(Path(CGRect(origin: .zero, size: z).insetBy(dx: 3, dy: 3)), with: .color(.red), lineWidth: 6)
} } }
struct RoomScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller = Fake()
    @State private var saving = false
    @State private var showHelp = false
    @FocusState private var typing: Bool

    private let presets = ["Séjour", "Cuisine", "Chambre", "Salle de bain", "WC", "Entrée", "Couloir", "Bureau", "Buanderie"]

    var body: some View {
        ZStack {
            FullCameraFrame(aspect: controller.cameraAspect) {
                ZStack {
                    Mire()
                    if controller.phase == .details {
                        Mire()
                    }
                }
            }
            .ignoresSafeArea(.keyboard)

            VStack(spacing: 12) {
                HStack {
                    Button {
                        controller.cancel()
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline.bold())
                            .frame(width: 44, height: 44)
                            .background(.white, in: Circle())
                            .foregroundStyle(Theme.bark)
                    }
                    Spacer()
                    HStack(spacing: 6) {
                        Text("🏠")
                        Text(counterText).font(.subheadline.bold())
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(.white, in: Capsule())
                    .foregroundStyle(Theme.skyInk)
                }
                .padding(.horizontal)

                if !coachBelow { coaching }
                if let msg = controller.errorMessage {
                    Text(msg).font(.footnote.bold()).padding(10)
                        .background(Theme.coral, in: RoundedRectangle(cornerRadius: 14))
                        .foregroundStyle(.white)
                }

                Spacer()

                if coachBelow { coaching }
                Group {
                    switch controller.phase {
                    case .scanning:
                        Button { controller.finishRoom() } label: {
                            Label("Terminer cette pièce", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candySun)
                    case .processing:
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Je dessine la pièce…").font(.headline)
                        }
                        .padding(18)
                        .background(.white, in: RoundedRectangle(cornerRadius: 22))
                        .foregroundStyle(Theme.bark)
                    case .details:
                        Button { controller.finishDetails() } label: {
                            Label("Détails terminés", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candyLeaf)
                    case .reviewing:
                        reviewCard
                    }
                }
                .controlSize(.large)
                .padding(.bottom, coachBelow ? 12 : 30)
                .padding(.horizontal)
            }
            .upright()
        }
        .environment(\.uprightAngle, Fake.flip ? 180 : 0)
        .onAppear { controller.startRoom() }
        .sheet(isPresented: $showHelp) { ScanHelpSheet() }
    }

    /// Sur iPhone, les conseils vont dans la bande libre sous l'image, pour ne rien masquer.
    private var coachBelow: Bool { UIDevice.current.userInterfaceIdiom == .phone }

    @ViewBuilder private var coaching: some View {
        if controller.phase == .scanning {
            coach(icon: "lightbulb.fill", text: Fake.tips[controller.tipIndex])
                .animation(.easeInOut, value: controller.tipIndex)
        }
        if controller.phase == .details {
            NicheScanCoach(niches: controller.nicheScan.niches, hasTiles: !controller.nicheScan.tiles.isEmpty)
        }
    }

    private var counterText: String {
        let n = controller.rooms.count
        switch controller.phase {
        case .scanning, .processing: return "Pièce \(n + 1) en cours"
        default: return n <= 1 ? "\(n) pièce scannée" : "\(n) pièces scannées"
        }
    }

    private func coach(icon: String, text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).foregroundStyle(Theme.sunDeep)
            Text(text).font(.subheadline.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.94), in: RoundedRectangle(cornerRadius: 20))
        .foregroundStyle(Theme.bark)
        .padding(.horizontal)
    }

    private var reviewCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let i = controller.rooms.indices.last {
                HStack {
                    Text("✅").font(.title2)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Pièce \(i + 1) enregistrée").font(.headline)
                        Text("Comment s'appelle-t-elle ?").font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                TextField("Nom de la pièce", text: Binding(get: { controller.names[i] }, set: { controller.names[i] = $0 }))
                    .focused($typing)
                    .padding(10)
                    .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(presets, id: \.self) { p in
                            Button("\(roomEmoji(p)) \(p)") { controller.names[i] = p }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(controller.names[i] == p ? Theme.sun : Theme.sand2, in: Capsule())
                                .foregroundStyle(Theme.bark)
                        }
                    }
                }
            }
            if !controller.nicheScan.niches.isEmpty {
                let n = controller.nicheScan.niches.count
                Label(n > 1 ? "\(n) niches repérées, ajoutées au plan" : "1 niche repérée, ajoutée au plan", systemImage: "checkmark.circle.fill")
                    .font(.subheadline.bold()).foregroundStyle(Theme.leaf)
            }
            Button { controller.startDetails() } label: {
                Label("Ajouter les détails (niches, corniches)", systemImage: "sparkles")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySky)
            HStack(spacing: 12) {
                Button { controller.startRoom() } label: {
                    Label("Pièce suivante", systemImage: "plus")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candySun)
                Button {
                    saving = true
                    Task {
                        controller.cancel()
                        dismiss()
                    }
                } label: {
                    Label(saving ? "…" : "Terminer", systemImage: "checkmark")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candyLeaf)
                .disabled(saving || controller.rooms.isEmpty)
            }
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 26))
        .foregroundStyle(Theme.bark)
    }
}

/// Mode d'emploi du scan, montré au début.
struct ScanHelpSheet: View {
    @Environment(\.dismiss) private var dismiss
    private let steps: [(String, String, String)] = [
        ("1", "Une pièce à la fois", "Placez-vous dans la pièce, faites-en lentement le tour, puis touchez « Terminer cette pièce »."),
        ("2", "Nommez-la", "Choisissez son nom d'un toucher : Séjour, Chambre, Cuisine…"),
        ("3", "Les détails si besoin", "« Ajouter les détails » enregistre les niches et les corniches que le scan simple ignore."),
        ("4", "Pièce suivante", "Passez dans la pièce voisine sans couper : l'app les assemble toutes seules."),
    ]
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Comment scanner").font(.system(size: 30, weight: .bold)).foregroundStyle(Theme.skyInk)
            ForEach(steps, id: \.0) { n, t, d in
                HStack(alignment: .top, spacing: 14) {
                    Text(n).font(.headline.weight(.bold)).frame(width: 36, height: 36).background(Theme.sun, in: Circle()).foregroundStyle(Theme.bark)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(t).font(.headline).foregroundStyle(Theme.bark)
                        Text(d).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                    }
                }
            }
            Spacer()
            Button { dismiss() } label: { Text("C'est parti !").frame(maxWidth: .infinity) }
                .buttonStyle(.candyLeaf)
        }
        .padding(24)
        .background(Theme.sand.ignoresSafeArea())
        .presentationDetents([.large])
    }
}

struct QAApp: App { var body: some Scene { WindowGroup { RoomScanView() } } }
QAApp.main()
