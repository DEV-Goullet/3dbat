import SwiftUI
func fmt(_ v: Float, _ unit: String, digits: Int = 2) -> String {
    String(format: "%.\(digits)f %@", v, unit).replacingOccurrences(of: ".", with: ",")
}
struct ScannedObject: Identifiable, Hashable { var id = UUID(); var name: String; var w: Float; var h: Float; var d: Float }
struct ObjectScanFlow: View { var initialName = ""; let onDone: (ScannedObjectResult) -> Void; var body: some View { Text("FLOW") } }
let env = ProcessInfo.processInfo.environment
let usdz: URL = {
    let to = FileManager.default.temporaryDirectory.appendingPathComponent("chaise.usdz")
    try? FileManager.default.removeItem(at: to)
    try! FileManager.default.copyItem(at: Bundle.main.url(forResource: "chaise", withExtension: "usdz")!, to: to)
    return to
}()
let res = ScannedObjectResult(name: "Meuble", usdz: usdz, glb: Data(), size: [0.72, 0.85, 0.78])
let obj = ScannedObject(name: "Fauteuil du salon", w: 0.72, h: 0.85, d: 0.78)
struct Root: View {
    @State var name = "Meuble"
    @State var log = ""
    var body: some View {
        ZStack(alignment: .bottom) {
            switch env["SCENE"] ?? "review" {
            case "processing": outcome(.processing(0.42))
            case "failed": outcome(.failed("Le calcul du modèle a échoué. Recommencez en tournant lentement autour de l'objet, bien éclairé.", canRetry: true))
            case "viewer": ObjectViewerView(object: obj, projectName: "Scan du 22 décembre", usdz: { _ in usdz }, onReplace: { _, _ in obj }, onDelete: { _ in log = "supprime" })
            case "lists": ScrollView { VStack(alignment: .leading, spacing: 20) {
                HStack { ObjectCard(object: obj, usdz: usdz); ObjectCard(object: ScannedObject(name: "Commode ancienne en chêne", w: 1.2, h: 0.9, d: 0.45), usdz: usdz) }
                Card { ObjectRow(object: obj, usdz: usdz) } }.padding(20) }.background(Theme.background)
            case "reticle": ZStack { Color.gray.ignoresSafeArea()
                ReticleHUD(state: ReticleState(phase: .grazing, normal: [0, 0.94, 0.34], axis: [1, 0, 0], closure: 0, presence: 1), liveDistance: 2.41) }.tracksDeviceFlip()
            default: outcome(.done(res))
            }
            Text(log).accessibilityIdentifier("log").font(.caption2).allowsHitTesting(false)
        }
        .onAppear { if env["FLIP"] == "1" { DeviceFlip.shared.flipped = true } }
    }
    func outcome(_ s: ObjectOutcomeView.Stage) -> some View {
        ObjectOutcomeView(stage: s, name: $name, onKeep: { log = "garde \($0.name)" }, onRetry: { log = "recommence" }, onClose: { log = "ferme" })
    }
}
struct QAApp: App { var body: some Scene { WindowGroup { Root().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
