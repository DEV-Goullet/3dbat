import Foundation
import RoomPlan

@MainActor
final class ProjectStore: ObservableObject {
    @Published private(set) var projects: [Bat3DProject] = []

    let root: URL

    init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        root = docs.appendingPathComponent("Projets", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        load()
    }

    func folder(_ p: Bat3DProject) -> URL { root.appendingPathComponent(p.id.uuidString, isDirectory: true) }
    func jsonURL(_ p: Bat3DProject) -> URL { folder(p).appendingPathComponent("projet.json") }
    func modelURL(_ p: Bat3DProject) -> URL { folder(p).appendingPathComponent("modele.usdz") }

    private static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        return e
    }()

    private static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }()

    func load() {
        let dirs = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        projects = dirs.compactMap { dir in
            guard let data = try? Data(contentsOf: dir.appendingPathComponent("projet.json")) else { return nil }
            return try? Self.decoder.decode(Bat3DProject.self, from: data)
        }.sorted { $0.createdAt > $1.createdAt }
    }

    private static let compact: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.sortedKeys]
        return e
    }()

    func objectGLB(_ p: Bat3DProject, _ id: UUID) -> URL { folder(p).appendingPathComponent("objet-\(id.uuidString).glb") }
    func objectUSDZ(_ p: Bat3DProject, _ id: UUID) -> URL { folder(p).appendingPathComponent("objet-\(id.uuidString).usdz") }

    /// JSON compact envoyé à la WebApp (avec les modèles des objets scannés en base64)
    func uploadData(_ p: Bat3DProject) -> Data? {
        var q = p
        q.objects = p.objects?.map { o in
            var o = o
            o.glb = (try? Data(contentsOf: objectGLB(p, o.id)))?.base64EncodedString()
            return o
        }
        return try? Self.compact.encode(q)
    }

    /// Range un objet scanné dans le projet, à la place de `replaced` s'il s'agit d'un nouveau scan du même objet.
    /// Le nouvel identifiant fait que la WebApp reçoit bien le nouveau modèle.
    @discardableResult
    func addObject(_ r: ScannedObjectResult, to p: inout Bat3DProject, replacing replaced: UUID? = nil) -> ScannedObject {
        let o = ScannedObject(id: UUID(), name: r.name, w: r.size.x, h: r.size.y, d: r.size.z, createdAt: Date())
        try? FileManager.default.createDirectory(at: folder(p), withIntermediateDirectories: true)
        try? r.glb.write(to: objectGLB(p, o.id), options: .atomic)
        try? FileManager.default.removeItem(at: objectUSDZ(p, o.id))
        try? FileManager.default.copyItem(at: r.usdz, to: objectUSDZ(p, o.id))
        try? FileManager.default.removeItem(at: r.usdz.deletingLastPathComponent())
        var all = p.objects ?? []
        if let replaced, let i = all.firstIndex(where: { $0.id == replaced }) {
            all[i] = o
            deleteObjectFiles(replaced, of: p)
        } else {
            all.append(o)
        }
        p.objects = all
        save(p)
        return o
    }

    func removeObject(_ id: UUID, from p: inout Bat3DProject) {
        deleteObjectFiles(id, of: p)
        p.objects?.removeAll { $0.id == id }
        save(p)
    }

    private func deleteObjectFiles(_ id: UUID, of p: Bat3DProject) {
        let usdz = objectUSDZ(p, id)
        for url in [objectGLB(p, id), usdz, ObjectThumbnailer.imageURL(for: usdz)] { try? FileManager.default.removeItem(at: url) }
    }

    func save(_ p: Bat3DProject) {
        try? FileManager.default.createDirectory(at: folder(p), withIntermediateDirectories: true)
        if let data = try? Self.encoder.encode(p) {
            try? data.write(to: jsonURL(p), options: .atomic)
        }
        if let d = uploadData(p) { CloudLink.shared.schedule(p.id, data: d) }
        load()
    }

    func delete(_ p: Bat3DProject) {
        try? FileManager.default.removeItem(at: folder(p))
        load()
    }

    /// Crée un projet à partir d'une ou plusieurs pièces scannées.
    /// Plusieurs pièces sont fusionnées dans un même repère avec StructureBuilder.
    func create(name: String, result: ScanResult) async -> Bat3DProject {
        let rooms = result.rooms
        var project = Bat3DProject(id: UUID(), name: name, createdAt: Date(), rooms: [], hasModel: false)
        project.mesh = result.mesh
        project.zones = rooms.flatMap { $0.sections.map(SectionData.init) }
        try? FileManager.default.createDirectory(at: folder(project), withIntermediateDirectories: true)
        var finalRooms = rooms
        if rooms.count > 1 {
            do {
                let builder = StructureBuilder(options: [.beautifyObjects])
                let structure = try await builder.capturedStructure(from: rooms)
                try structure.export(to: modelURL(project))
                project.hasModel = true
                if !structure.rooms.isEmpty { finalRooms = structure.rooms }
            } catch {
                print("StructureBuilder: \(error)")
            }
        } else if let room = rooms.first {
            do {
                try room.export(to: modelURL(project))
                project.hasModel = true
            } catch {
                print("Export USDZ: \(error)")
            }
        }
        project.rooms = finalRooms.enumerated().map { i, r in
            let n = i < result.names.count && finalRooms.count == result.names.count ? result.names[i] : "Pièce \(i + 1)"
            return RoomData(r, name: n)
        }
        let niches = result.niches.compactMap { $0.data(in: project.rooms) }
        if !niches.isEmpty { project.niches = niches }
        save(project)
        return project
    }

    /// Copie le JSON dans un fichier temporaire au nom lisible, pour le partage.
    func shareableJSON(_ p: Bat3DProject) -> URL {
        let safe = p.name.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(safe.isEmpty ? "projet" : safe).bat3d.json")
        if let data = try? Self.encoder.encode(p) { try? data.write(to: url, options: .atomic) }
        return url
    }
}
