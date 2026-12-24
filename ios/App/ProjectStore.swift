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

    // MARK: Scans, en une ou plusieurs fois

    private func archive(_ p: Bat3DProject) -> ScanArchive { ScanArchive(folder: folder(p)) }

    /// De quoi reprendre le scan d'un projet, avec la carte des lieux si le dernier scan en a laissé une.
    func resume(_ p: Bat3DProject, redo: RoomData? = nil) -> ScanResume {
        let a = archive(p)
        let map = a.memory().mapBlock == nil ? nil : a.map()
        return ScanResume(map: map, snapshot: map == nil ? nil : a.snapshot, roomCount: p.rooms.count, redo: redo)
    }

    /// Crée un projet à partir des pièces scannées.
    func create(name: String, result: ScanResult) async -> Bat3DProject {
        var project = Bat3DProject(id: UUID(), name: name, createdAt: Date(), rooms: [], hasModel: false)
        await add(result, to: &project)
        return project
    }

    /// Ajoute des pièces scannées au projet, ou remplace celles qui ont été refaites.
    /// Renvoie les pièces à placer à la main, quand l'iPhone n'a pas pu se repérer.
    @discardableResult
    func add(_ result: ScanResult, to project: inout Bat3DProject) async -> Set<UUID> {
        guard !result.rooms.isEmpty else { return [] }
        try? FileManager.default.createDirectory(at: folder(project), withIntermediateDirectories: true)
        let files = archive(project)
        var memory = files.memory()
        let before = project.rooms
        let ids = result.rooms.map(\.id)
        let replaced = before.first { ids.contains($0.id) }

        // Une pièce refaite quitte son ancien groupe
        for i in memory.blocks.indices { memory.blocks[i].rooms.removeAll { ids.contains($0) } }
        for r in result.rooms { files.save(r.room, id: r.id) }

        let known = result.located ? memory.blocks.firstIndex { $0.id == memory.mapBlock } : nil
        let index: Int
        if let known {
            index = known
            memory.blocks[index].rooms += ids
        } else {
            memory.blocks.append(ScanMemory.Block(rooms: ids))
            index = memory.blocks.count - 1
        }
        let block = memory.blocks[index]
        var captures = result.rooms.map { ($0.id, $0.room) }
        for id in block.rooms where !ids.contains(id) { if let r = files.capture(id) { captures.append((id, r)) } }
        captures.sort { (block.rooms.firstIndex(of: $0.0) ?? 0) < (block.rooms.firstIndex(of: $1.0) ?? 0) }

        let others = before.filter { r in !block.rooms.contains(r.id) }
        let assembled = await assemble(captures, exportTo: others.isEmpty ? modelURL(project) : nil)
        project.hasModel = others.isEmpty && assembled.exported
        if !project.hasModel { try? FileManager.default.removeItem(at: modelURL(project)) }

        // Sans repère commun avec le plan existant, une première position est proposée, à ajuster ensuite
        let toPlace = known == nil && !others.isEmpty
        if toPlace {
            memory.blocks[index].placement = RoomAlignment.firstGuess(assembled.rooms, beside: others, replacing: replaced)
        }
        let placement = memory.blocks[index].placement

        let now = Date()
        var rooms = before
        for fresh in assembled.rooms {
            var room = fresh.placed(placement)
            if let i = rooms.firstIndex(where: { $0.id == room.id }) {
                room = room.keepingIDs(of: rooms[i])
                room.name = result.rooms.first { $0.id == room.id }?.name ?? rooms[i].name
                room.scannedAt = ids.contains(room.id) ? now : rooms[i].scannedAt
                rooms[i] = room
            } else {
                room.name = result.rooms.first { $0.id == room.id }?.name ?? "Pièce \(rooms.count + 1)"
                room.scannedAt = now
                rooms.append(room)
            }
        }
        project.rooms = rooms

        project.niches = RoomAlignment.reattach(project.niches ?? [], from: before, to: rooms)
        let detected = result.niches.compactMap { $0.placed(placement).data(in: rooms.filter { ids.contains($0.id) }) }
        project.niches = (project.niches ?? []) + detected
        if project.niches?.isEmpty ?? true { project.niches = nil }
        for r in result.reveals {
            let r = r.placed(placement)
            let here = project.rooms.filter { ids.contains($0.id) }
            if let id = r.opening(in: here) { project.setReveal(r.d, wall: nil, of: [id]) }
        }
        project.forgetMissingOpenings()

        let zones = result.rooms.flatMap { $0.room.sections.map(SectionData.init) }.map { $0.placed(placement) }
        let kept = (project.zones ?? []).filter { z in
            guard let replaced, z.center.count == 3 else { return true }
            return !replaced.covers(SIMD3(z.center[0], z.center[1], z.center[2]))
        }
        project.zones = kept + zones
        if let mesh = result.mesh {
            project.mesh = project.mesh?.merged(with: mesh, placed: placement) ?? mesh.merged(placed: placement)
        }

        if let map = result.map, files.save(map: map, snapshot: result.snapshot) { memory.mapBlock = memory.blocks[index].id }
        memory.blocks.removeAll { $0.rooms.isEmpty && $0.id != memory.mapBlock }
        files.save(memory)
        save(project)
        return toPlace ? Set(block.rooms) : []
    }

    /// Réunit des pièces d'un même repère avec StructureBuilder. Chaque pièce garde l'identifiant de sa capture.
    private func assemble(_ captures: [(UUID, CapturedRoom)], exportTo url: URL?) async -> (rooms: [RoomData], exported: Bool) {
        let raw = captures.map { id, room in RoomData(room, name: "", id: id) }
        guard captures.count > 1 else {
            guard let url, let room = captures.first?.1 else { return (raw, false) }
            do { try room.export(to: url); return (raw, true) } catch { print("Export USDZ: \(error)"); return (raw, false) }
        }
        do {
            let structure = try await StructureBuilder(options: [.beautifyObjects]).capturedStructure(from: captures.map { $0.1 })
            var exported = false
            if let url { do { try structure.export(to: url); exported = true } catch { print("Export USDZ: \(error)") } }
            // Les pièces réunies en une seule par l'assemblage restent séparées : on garde alors les scans d'origine.
            guard structure.rooms.count == captures.count else { return (raw, exported) }
            let byID = Dictionary(structure.rooms.map { ($0.identifier, $0) }, uniquingKeysWith: { a, _ in a })
            let sameIDs = captures.allSatisfy { byID[$0.1.identifier] != nil }
            return (captures.enumerated().map { i, c in RoomData(sameIDs ? byID[c.1.identifier]! : structure.rooms[i], name: "", id: c.0) }, exported)
        } catch {
            print("StructureBuilder: \(error)")
            return (raw, false)
        }
    }

    /// Dernières pièces ajoutées sans repère commun : elles peuvent être déplacées sur le plan.
    func movableRooms(_ p: Bat3DProject) -> Set<UUID> {
        let here = Set(p.rooms.map(\.id))
        guard let last = archive(p).memory().blocks.last(where: { !here.isDisjoint(with: $0.rooms) }) else { return [] }
        let ids = here.intersection(last.rooms)
        return ids.count < here.count ? ids : []
    }

    /// Déplace un groupe de pièces sur le plan.
    func move(_ ids: Set<UUID>, by step: Placement, in project: inout Bat3DProject) {
        let files = archive(project)
        var memory = files.memory()
        for i in memory.blocks.indices where !ids.isDisjoint(with: memory.blocks[i].rooms) {
            memory.blocks[i].placement = memory.blocks[i].placement.followed(by: step)
        }
        files.save(memory)
        let moved = project.rooms.filter { ids.contains($0.id) }
        project.zones = project.zones?.map { z in
            z.center.count == 3 && moved.contains { $0.covers(SIMD3(z.center[0], z.center[1], z.center[2])) } ? z.placed(step) : z
        }
        project.rooms = project.rooms.map { r in
            guard ids.contains(r.id) else { return r }
            var r = r.placed(step)
            r.scannedAt = Date() // la WebApp reprend la nouvelle position
            return r
        }
        save(project)
    }

    /// Retire une pièce du projet. Le modèle à projeter ne correspond plus : il est refait au prochain scan.
    func removeRoom(_ id: UUID, from project: inout Bat3DProject) {
        let files = archive(project)
        var memory = files.memory()
        for i in memory.blocks.indices { memory.blocks[i].rooms.removeAll { $0 == id } }
        files.save(memory)
        files.removeCapture(id)
        let before = project.rooms
        project.rooms.removeAll { $0.id == id }
        project.niches = project.niches.map { RoomAlignment.reattach($0, from: before, to: project.rooms) }
        project.forgetMissingOpenings()
        project.hasModel = false
        try? FileManager.default.removeItem(at: modelURL(project))
        save(project)
    }

    /// Copie le JSON dans un fichier temporaire au nom lisible, pour le partage.
    func shareableJSON(_ p: Bat3DProject) -> URL {
        let safe = p.name.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(safe.isEmpty ? "projet" : safe).bat3d.json")
        if let data = try? Self.encoder.encode(p) { try? data.write(to: url, options: .atomic) }
        return url
    }
}
