import SwiftUI
import simd
let demo = NicheScan(niches: [FoundNiche(wall: WallFace(id: UUID(), origin: [0, 0, 0], along: [1, 0, 0], outward: [0, 0, -1], length: 4, height: 2.5), s: 1.2, b: 1.1, w: 0.62, h: 0.4, d: 0.18)])
struct ScanResume { var snapshot: UIImage?; var roomCount = 0; var redo: RoomData? }
struct ScannedRoom { var name: String }
struct ScanResult {}
func photo() -> UIImage { UIGraphicsImageRenderer(size: CGSize(width: 480, height: 640)).image { c in
  UIColor.brown.setFill(); c.fill(CGRect(x: 0, y: 0, width: 480, height: 640)); UIColor.lightGray.setFill(); c.fill(CGRect(x: 90, y: 120, width: 180, height: 400)) } }
final class Fake: ObservableObject {
  enum Phase { case locating, scanning, checking, processing, reviewing, details }
  static let n = Int(ProcessInfo.processInfo.environment["SCENE"] ?? "0")!
  static let flip = n == 4
  // 0 scan, 1 conseil long, 2 détails, 3 pièce validée, 4 tête en bas, 5 vérification, 6 rien reconnu, 7 reprise, 8 reprise sans photo, 9 recommence
  @Published var phase: Phase = [.scanning, .scanning, .details, .reviewing, .scanning, .checking, .checking, .locating, .locating, .processing][n]
  @Published var rooms: [ScannedRoom] = n == 3 ? [ScannedRoom(name: "Séjour")] : []
  @Published var progress = n == 6 ? RoomProgress() : RoomProgress(walls: 5, doors: 1, windows: 2, furniture: 4)
  @Published var restarting = n == 9
  @Published var errorMessage: String?
  @Published var nicheScan: NicheScan = n == 2 || n == 3 ? demo : NicheScan()
  @Published var tipIndex = n == 1 ? 3 : 0
  @Published var cameraAspect: CGFloat = 3 / 4
  let resume: ScanResume? = n >= 7 ? ScanResume(snapshot: n == 7 ? photo() : nil, roomCount: 3) : nil
  var isBlank: Bool { rooms.isEmpty && progress.isEmpty }
    static let tips = [
        "Faites lentement le tour de la pièce, l'iPhone à hauteur de poitrine.",
        "Visez aussi le haut des murs et le plafond.",
        "Approchez-vous des fenêtres et des portes une seconde.",
        "Une pièce à la fois : touchez « Pièce terminée » avant de changer de pièce.",
    ]

  func begin() {}; func skipLocating() { phase = .scanning }; func startRoom() { phase = .scanning; progress = RoomProgress() }
  func checkRoom() { phase = .checking }; func continueRoom() { phase = .scanning }
  func validateRoom() { rooms.append(ScannedRoom(name: "Séjour")); phase = .reviewing }
  func restartRoom() { startRoom() }; func redoLastRoom() { rooms.removeLast(); startRoom() }
  func cancel() {}; func startDetails() {}; func finishDetails() {}
  func result() async -> ScanResult { try? await Task.sleep(for: .seconds(1)); return ScanResult() }
}
struct Mire: View { var body: some View { Canvas { c, z in
  c.fill(Path(CGRect(origin: .zero, size: z)), with: .color(.gray))
  for i in 0...6 { for j in 0...8 { let u = z.width/6, v = z.height/8
    c.stroke(Path(CGRect(x: CGFloat(i)*u, y: CGFloat(j)*v, width: u, height: v)), with: .color(.white), lineWidth: 1) } }
  c.stroke(Path(CGRect(origin: .zero, size: z).insetBy(dx: 3, dy: 3)), with: .color(.red), lineWidth: 6)
} } }
struct RoomScanView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller: Fake
    @State private var saving = false
    @State private var showHelp: Bool
    @State private var confirmClose = false
    @FocusState private var typing: Bool
    private let onSave: (ScanResult) async -> Void

    init(resume: ScanResume? = nil, onSave: @escaping (ScanResult) async -> Void) {
        _controller = StateObject(wrappedValue: Fake())
        _showHelp = State(initialValue: false)
        self.onSave = onSave
    }

    private let presets = ["Séjour", "Cuisine", "Chambre", "Salle de bain", "WC", "Entrée", "Couloir", "Bureau", "Buanderie"]

    var body: some View {
        ZStack {
            FullCameraFrame(aspect: controller.cameraAspect) {
                ZStack {
                    Mire()
                }
            }
            .ignoresSafeArea(.keyboard)

            VStack(spacing: 12) {
                HStack {
                    Button {
                        if controller.isBlank { close() } else { confirmClose = true }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline.bold())
                            .frame(width: 44, height: 44)
                            .background(.white, in: Circle())
                            .foregroundStyle(Theme.bark)
                    }
                    .accessibilityLabel("Fermer")
                    .disabled(saving)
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
                    if saving { working("J'enregistre le projet…") } else {
                    switch controller.phase {
                    case .locating:
                        LocateCard(snapshot: controller.resume?.snapshot) { controller.skipLocating() }
                    case .scanning:
                        Button { controller.checkRoom() } label: {
                            Label("Pièce terminée", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candySun)
                    case .checking:
                        RoomCheckCard(progress: controller.progress, onContinue: { controller.continueRoom() },
                                      onRestart: { controller.restartRoom() }, onValidate: { controller.validateRoom() })
                    case .processing:
                        working(controller.restarting ? "Je recommence la pièce…" : "Je dessine la pièce…")
                    case .details:
                        Button { controller.finishDetails() } label: {
                            Label("Détails terminés", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.candyLeaf)
                    case .reviewing:
                        reviewCard
                    }
                    }
                }
                .controlSize(.large)
                .padding(.bottom, coachBelow ? 12 : 30)
                .padding(.horizontal)
            }
            .upright()
        }
        .environment(\.uprightAngle, Fake.flip ? 180 : 0)
        .keepsScreenAwake()
        .onAppear { controller.begin() }
        .confirmationDialog(controller.rooms.isEmpty ? "Quitter sans garder cette pièce ?" : "Quitter le scan ?",
                            isPresented: $confirmClose, titleVisibility: .visible) {
            if !controller.rooms.isEmpty {
                Button(controller.rooms.count > 1 ? "Enregistrer les \(controller.rooms.count) pièces validées" : "Enregistrer la pièce validée") { finish() }
            }
            Button("Quitter sans enregistrer", role: .destructive) { close() }
            Button("Continuer le scan", role: .cancel) {}
        }
        .sheet(isPresented: $showHelp) { ScanHelpSheet() }
    }

    private func close() {
        controller.cancel()
        dismiss()
    }

    /// Enregistre les pièces validées dans le projet, qui reste ouvert à d'autres scans.
    private func finish() {
        guard !saving else { return }
        saving = true
        Task {
            await onSave(await controller.result())
            close()
        }
    }

    private func working(_ text: String) -> some View {
        HStack(spacing: 10) {
            ProgressView()
            Text(text).font(.headline)
        }
        .padding(18)
        .background(.white, in: RoundedRectangle(cornerRadius: 22))
        .foregroundStyle(Theme.bark)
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
        let before = controller.resume?.roomCount ?? 0
        let n = before + controller.rooms.count - (controller.resume?.redo == nil || controller.rooms.isEmpty ? 0 : 1)
        switch controller.phase {
        case .locating: return before <= 1 ? "\(before) pièce au projet" : "\(before) pièces au projet"
        case .scanning, .checking, .processing:
            if let redo = controller.resume?.redo, controller.rooms.isEmpty { return "À refaire : \(redo.name)" }
            return "Pièce \(n + 1) en cours"
        default: return n <= 1 ? "\(n) pièce au projet" : "\(n) pièces au projet"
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
                        Text("Pièce validée").font(.headline)
                        Text("Comment s'appelle-t-elle ?").font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button { controller.redoLastRoom() } label: {
                        Label("Refaire", systemImage: "arrow.counterclockwise").font(.subheadline.bold())
                            .padding(.horizontal, 12).frame(height: 44)
                            .background(Theme.sand2, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Refaire cette pièce")
                }
                TextField("Nom de la pièce", text: Binding(get: { controller.rooms[i].name }, set: { controller.rooms[i].name = $0 }))
                    .focused($typing)
                    .padding(10)
                    .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(presets, id: \.self) { p in
                            Button("\(roomEmoji(p)) \(p)") { controller.rooms[i].name = p }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(controller.rooms[i].name == p ? Theme.sun : Theme.sand2, in: Capsule())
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
                Button { finish() } label: {
                    Label("Terminer", systemImage: "checkmark")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.candyLeaf)
                .disabled(saving || controller.rooms.isEmpty)
            }
            Text("Terminer enregistre le projet. Vous pourrez y ajouter d'autres pièces plus tard.")
                .font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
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
        ("1", "Une pièce à la fois", "Placez-vous dans la pièce, faites-en lentement le tour, puis touchez « Pièce terminée »."),
        ("2", "Vérifiez", "Continuez le scan s'il manque un mur, recommencez la pièce ou validez-la."),
        ("3", "Pièce suivante", "Donnez un nom à la pièce, puis passez dans la voisine sans couper : l'app les assemble toute seule."),
        ("4", "Terminez quand vous voulez", "Le projet reste ouvert : vous pourrez y ajouter des pièces un autre jour."),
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

struct Root: View { @State var done = false
  var body: some View { if done { Text("Enregistré") } else { RoomScanView { _ in done = true } } } }
struct QAApp: App { var body: some Scene { WindowGroup { Root().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
