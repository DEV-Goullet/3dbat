import SwiftUI
let scene = ProcessInfo.processInfo.environment["SCENE"] ?? "2D"
let logement: Bat3DProject = {
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    var p = try! d.decode(Bat3DProject.self, from: Data(contentsOf: Bundle.main.url(forResource: "scan", withExtension: "json")!))
    p.setReveal(0.27, wall: 0.57, of: p.wallOpenings.prefix(3).map(\.id))
    return p
}()
struct Racine: View {
    var body: some View {
        if scene == "niches" { CarteNiches(project: logement) }
        else if scene == "carte" { ScrollView { PlanCard(project: logement, onAugmentedReality: {}).padding(20) }.background(Theme.background) }
        else { PlanViewer(project: logement, mode: scene == "3D" ? .volume : .flat) }
    }
}
struct QAApp: App { var body: some Scene { WindowGroup { Racine().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
