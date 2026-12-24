import SwiftUI
import simd
let scene = ProcessInfo.processInfo.environment["SCENE"] ?? "niche"
let logement: Bat3DProject = {
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    return try! d.decode(Bat3DProject.self, from: Data(contentsOf: Bundle.main.url(forResource: "scan", withExtension: "json")!))
}()
let topics: [String: (HelpTopic, Int?)] = [
    "piece": (.room, nil), "reprise": (.locate, nil), "details": (.details, nil), "mesure": (.measure, 1), "choix": (.recess, 0), "niche": (.niche, 1),
    "fenetre": (.reveal(.window), 1), "porte": (.reveal(.door), 0), "passage": (.reveal(.passage), 0), "objet": (.orbit, 2), "plateau": (.turntable, 3), "placement": (.placement, nil),
]
struct Racine: View {
    @State var aide = scene.hasPrefix("aide-")
    @State var mur: UUID? = logement.rooms[0].walls[0].id
    var body: some View {
        if let t = topics[scene.replacingOccurrences(of: "aide-", with: "")], scene.hasPrefix("aide-") {
            Color(red: 0.55, green: 0.58, blue: 0.6).ignoresSafeArea().visualHelp(t.0, current: t.1, isPresented: $aide)
        } else if scene == "ecran-placement" {
            RoomPlacementView(rooms: logement.rooms, moving: [logement.rooms.last!.id]) { _ in }
        } else if scene == "ecran-objet" {
            ZStack { Color.gray.ignoresSafeArea(); CaptureOverlay(hint: "Tournez lentement autour de l'objet, à hauteur constante.", photos: 128, onFinishEarly: {}, onCancel: {}, showHelp: $aide) { EmptyView() } }
        } else if scene == "ecran-choix" {
            ScrollView { VStack(spacing: 14) {
                HStack {
                    Button {} label: { Image(systemName: "xmark").font(.headline.bold()).frame(width: 40, height: 40) }.buttonStyle(.candySky)
                    Spacer(); Text("Mesurer un renfoncement").font(.headline.weight(.bold)).foregroundStyle(Theme.skyInk); Spacer()
                    Color.clear.frame(width: 40, height: 40)
                }.padding(.horizontal)
                HStack { Spacer(); HelpButton(isPresented: $aide) }
                WallChoiceCard(rooms: logement.rooms, selected: $mur)
                RecessChoiceCard(openings: logement.wallOpenings.filter { $0.wallID == mur }) { _ in }
            }.padding(.horizontal) }.background(Theme.background)
        } else {
            ZStack { Color.gray.ignoresSafeArea(); VStack(spacing: 10) {
                HStack {
                    Button {} label: { Image(systemName: "chevron.left").font(.headline.bold()).frame(width: 40, height: 40) }.buttonStyle(.candySky)
                    Spacer(); HelpButton(isPresented: $aide)
                }.padding(.horizontal)
                MeasureStepCard(opening: nil, count: 1, found: nil, aiming: false).padding(.horizontal)
                Divider().padding(.vertical, 30)
                HStack {
                    Image(systemName: "xmark").font(.headline.bold()).frame(width: 44, height: 44).background(.white, in: Circle())
                    Spacer(); HelpButton(isPresented: $aide)
                    HStack(spacing: 6) { Text("🏠"); Text("Pièce 12 en cours").font(.subheadline.bold()) }.padding(.horizontal, 14).padding(.vertical, 10).background(.white, in: Capsule())
                }.padding(.horizontal)
                Spacer()
            } }
        }
    }
}
struct QAApp: App { var body: some Scene { WindowGroup { Racine().tint(Theme.leaf).fontDesign(.rounded).environment(\.locale, Locale(identifier: "fr_FR")) } } }
QAApp.main()
