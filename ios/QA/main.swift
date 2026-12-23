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
let res = ScannedObjectResult(name: "Meuble", usdz: usdz, glb: Data(), size: [0.83, 0.46, 0.57])
let obj = ScannedObject(name: "Fauteuil du salon", w: 0.83, h: 0.46, d: 0.57)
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
            case "shape": ShapeOnly()
            case "tour": capture(false)
            case "tour-fini": capture(true)
            default: outcome(.done(res))
            }
            Text(log).accessibilityIdentifier("log").font(.caption2).allowsHitTesting(false)
        }
        .onAppear { if env["FLIP"] == "1" { DeviceFlip.shared.flipped = true } }
    }
    // Cercle d'Apple reproduit d'après la capture d'écran de l'iPhone 14 Pro.
    func capture(_ done: Bool) -> some View {
        ZStack {
            GeometryReader { g in
                Color(red: 0.55, green: 0.47, blue: 0.38)
                Ellipse().stroke(.white, lineWidth: 3).frame(width: g.size.width * 0.505, height: g.size.height * 0.153)
                    .position(x: g.size.width / 2, y: g.size.height * 0.8185)
            }.ignoresSafeArea()
            CaptureOverlay(hint: done ? "Tour terminé. Refaites un tour plus haut ou plus bas pour plus de détails, ou terminez." : "Tournez lentement autour de l'objet, à hauteur constante.",
                           photos: 34, onFinishEarly: done ? nil : { log = "fin" }, onCancel: { log = "ferme" }) {
                if done { HStack(spacing: 10) {
                    Button {} label: { Text("Un autre tour").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                    Button {} label: { Text("Terminer").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
                } }
            }
        }.tracksDeviceFlip()
    }
    func outcome(_ s: ObjectOutcomeView.Stage) -> some View {
        ObjectOutcomeView(stage: s, name: $name, onKeep: { log = "garde \($0.name)" }, onRetry: { log = "recommence" }, onClose: { log = "ferme" })
    }
}
import SceneKit
struct ShapeOnly: View { // rendu « Forme » hors écran, même code que l'app
    @State var img: UIImage?
    var body: some View { ZStack { Color.white; if let img { Image(uiImage: img).resizable().scaledToFit() } }
        .task { guard let m = ObjectScene.load(usdz) else { return }; m.apply(.shape)
            let r = SCNRenderer(device: MTLCreateSystemDefaultDevice(), options: nil); r.scene = m.scene; r.autoenablesDefaultLighting = true
            r.pointOfView = m.scene.rootNode.childNodes.first { $0.camera != nil }
            img = r.snapshot(atTime: 0, with: CGSize(width: 800, height: 800), antialiasingMode: .multisampling4X) } }
}
struct QAApp: App { var body: some Scene { WindowGroup { Root().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
