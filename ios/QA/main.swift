import SwiftUI
let env = ProcessInfo.processInfo.environment
func project(_ n: String) -> Bat3DProject {
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    return try! d.decode(Bat3DProject.self, from: Data(contentsOf: Bundle.main.url(forResource: n, withExtension: "json")!))
}
struct Root: View {
    @State var log = ""
    var body: some View {
        ZStack(alignment: .bottom) {
            if env["SCENE"] == "objet" { ObjectModelView(url: Bundle.main.url(forResource: "chaise", withExtension: "usdz")!).padding(20) }
            else { ScrollView { PlanCard(project: project(env["SCENE"] ?? "scan"), onAugmentedReality: { log = "ar" }).padding(20) }.background(Theme.background) }
            Text(log).accessibilityIdentifier("log").font(.caption2)
        }
    }
}
struct QAApp: App { var body: some Scene { WindowGroup { Root().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
