import SwiftUI
import simd
func demoProject() -> Bat3DProject {
    let d = JSONDecoder(); d.dateDecodingStrategy = .iso8601
    var p = try! d.decode(Bat3DProject.self, from: Data(contentsOf: Bundle.main.url(forResource: "scan", withExtension: "json")!))
    p.name = "Appartement rue Pasteur"; p.mesh = nil
    return p
}
let whole = demoProject()
struct ScanResume: Identifiable { let id = UUID(); var redo: RoomData? }
struct ScanResult {}
struct ScannedObjectResult {}
enum RoomCaptureSession { static let isSupported = true }
enum ObjectScanSupport { static let available = true }
enum TurntableCamera { static let available = true }
final class CloudLink { static let shared = CloudLink(); let linked = true }
struct LinkStatusCard: View { var body: some View { EmptyView() } }
struct ProjectSendStatus: View { let project: Bat3DProject; var body: some View { EmptyView() } }
struct DiagnosticsView: View { var body: some View { EmptyView() } }
struct MeasureView: View { var body: some View { EmptyView() } }
struct NicheMeasureView: View { let project: Bat3DProject; let onSave: (NicheData) -> Void; init(project: Bat3DProject, onSave: @escaping (NicheData) -> Void) { self.project = project; self.onSave = onSave }; var body: some View { EmptyView() } }
struct ObjectScanFlow: View { let onDone: (ScannedObjectResult) -> Void; var body: some View { EmptyView() } }
struct ObjectCard: View { let object: ScannedObject; let usdz: URL; var body: some View { EmptyView() } }
struct ObjectRow: View { let object: ScannedObject; let usdz: URL; var body: some View { EmptyView() } }
struct ObjectViewerView: View {
    let object: ScannedObject; let projectName: String; let usdz: (UUID) -> URL
    let onReplace: (UUID, ScannedObjectResult) -> ScannedObject; let onDelete: (UUID) -> Void
    var body: some View { EmptyView() }
}
struct RoomScanView: View {
    var resume: ScanResume? = nil
    let onSave: (ScanResult) async -> Void
    @Environment(\.dismiss) private var dismiss
    init(resume: ScanResume? = nil, onSave: @escaping (ScanResult) async -> Void) { self.resume = resume; self.onSave = onSave }
    var body: some View { Button("Fin du scan") { Task { await onSave(ScanResult()); dismiss() } } }
}
@MainActor final class ProjectStore: ObservableObject {
    @Published var projects: [Bat3DProject] = []
    var added: Set<UUID> = []
    init() { if ProcessInfo.processInfo.environment["SCENE"] != "vide" { var p = whole; p.rooms.removeLast(); projects = [p] } }
    func save(_ p: Bat3DProject) { if let i = projects.firstIndex(where: { $0.id == p.id }) { projects[i] = p } else { projects.insert(p, at: 0) } }
    func delete(_ p: Bat3DProject) { projects.removeAll { $0.id == p.id } }
    func modelURL(_ p: Bat3DProject) -> URL { URL(fileURLWithPath: "/x.usdz") }
    func shareableJSON(_ p: Bat3DProject) -> URL { URL(fileURLWithPath: "/x.json") }
    func objectUSDZ(_ p: Bat3DProject, _ id: UUID) -> URL { URL(fileURLWithPath: "/x") }
    @discardableResult func addObject(_ r: ScannedObjectResult, to p: inout Bat3DProject, replacing: UUID? = nil) -> ScannedObject { p.objects![0] }
    func removeObject(_ id: UUID, from p: inout Bat3DProject) {}
    func resume(_ p: Bat3DProject, redo: RoomData? = nil) -> ScanResume { ScanResume(redo: redo) }
    func create(name: String, result: ScanResult) async -> Bat3DProject { var p = whole; p.id = UUID(); p.name = name; p.rooms = [whole.rooms[0]]; save(p); return p }
    func add(_ r: ScanResult, to p: inout Bat3DProject) async -> Set<UUID> {
        let new = whole.rooms.last!.placed(Placement(angle: 1.2, x: 4, z: 7))
        p.rooms.append(new.placed(RoomAlignment.firstGuess([new], beside: p.rooms)))
        added = [new.id]; save(p); return added
    }
    func movableRooms(_ p: Bat3DProject) -> Set<UUID> { added }
    func move(_ ids: Set<UUID>, by s: Placement, in p: inout Bat3DProject) { p.rooms = p.rooms.map { ids.contains($0.id) ? $0.placed(s) : $0 }; save(p) }
    func removeRoom(_ id: UUID, from p: inout Bat3DProject) { p.rooms.removeAll { $0.id == id }; save(p) }
}
struct Root: View {
    @StateObject var store = ProjectStore()
    var body: some View { ContentView().environmentObject(store).tint(Theme.leaf).fontDesign(.rounded).preferredColorScheme(.light).environment(\.locale, Locale(identifier: "fr_FR")) }
}
struct QAApp: App { var body: some Scene { WindowGroup { Root() } } }
QAApp.main()
