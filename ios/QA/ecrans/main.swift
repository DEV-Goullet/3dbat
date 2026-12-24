import SwiftUI
import simd
let env = ProcessInfo.processInfo.environment
let scene = env["SCENE"] ?? "choix"
func projet(_ n: String) -> Bat3DProject {
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    var p = try! d.decode(Bat3DProject.self, from: Data(contentsOf: Bundle.main.url(forResource: n, withExtension: "json")!))
    if scene.contains("epais") {
        p.setReveal(0.42, wall: 0.62, of: p.wallOpenings.filter { $0.kind == .window }.map(\.id))
        if let w = p.rooms[0].walls.max(by: { $0.width < $1.width }) { p.addNiche(NicheData(id: UUID(), wallId: w.id, s: 0.6, w: 0.5, h: 0.6, b: 1, d: 0.3, label: "Étagère encastrée")) }
    }
    return p
}
let logement = projet(scene.hasPrefix("loft") ? "loft" : "scan")
let fenetre = logement.wallOpenings.first { $0.kind == .window }!
struct Racine: View {
    @State var mur: UUID? = fenetre.wallID
    var fond: Color { Color(red: 0.55, green: 0.58, blue: 0.6) }
    var body: some View {
        switch scene {
        case "choix", "choix-bas": page { WallChoiceCard(rooms: logement.rooms, selected: $mur); RecessChoiceCard(openings: logement.wallOpenings.filter { $0.wallID == mur }) { _ in } }
        case "etapes": ScrollView { VStack(spacing: 8) { ForEach(0..<4, id: \.self) { MeasureStepCard(opening: nil, count: $0, found: nil, aiming: false) } }.padding() }.background(fond)
        case "etapes2": ScrollView { VStack(spacing: 8) {
            MeasureStepCard(opening: nil, count: 3, found: 0.31, aiming: false); MeasureStepCard(opening: nil, count: 3, found: nil, aiming: true)
            MeasureStepCard(opening: fenetre, count: 0, found: nil, aiming: false); MeasureStepCard(opening: fenetre, count: 1, found: nil, aiming: false)
            MeasureStepCard(opening: logement.wallOpenings.first { $0.kind == .door }!, count: 1, found: nil, aiming: false)
            NicheScanCoach(niches: [], hasTiles: false, reveals: [0.4, 0.46].map { FoundNiche(wall: WallFace.all(in: logement.rooms[0])[0], s: 1, b: 1, w: 1, h: 1, d: $0) })
        }.padding() }.background(fond)
        case "niche", "niche-bas": page { NicheReview(measure: NicheMeasure([V(0, 0, 0), V(1.2, 1, 0), V(1.82, 1.45, 0)], depth: 0.31, wallLength: 4.2)!, wallLength: 4.2, wallHeight: 2.5, onRedo: {}) { _, _ in } }
        case "embrasure", "embrasure-bas": page { RevealReview(opening: fenetre, others: logement.wallOpenings, reveal: 0.44, onRedo: {}) { _, _, _ in } }
        case "cloison": page { RevealReview(opening: logement.wallOpenings.first { $0.isShared && $0.kind == .door } ?? fenetre, others: logement.wallOpenings, reveal: 0.12, onRedo: {}) { _, _, _ in } }
        default: PlanViewer(project: logement, mode: .volume)
        }
    }
    func page<C: View>(@ViewBuilder _ c: () -> C) -> some View {
        ScrollView { VStack(spacing: 14) { c() }.padding(.horizontal).padding(.bottom, 30) }
            .defaultScrollAnchor(scene.hasSuffix("bas") ? .bottom : .top).background(Theme.background)
    }
}
struct QAApp: App { var body: some Scene { WindowGroup { Racine().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")).onAppear { essais() } } } }
QAApp.main()
