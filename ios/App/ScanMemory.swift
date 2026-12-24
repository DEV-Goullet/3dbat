import Foundation
import ARKit
import RoomPlan

// Ce qu'un projet garde de ses scans pour pouvoir être repris plus tard :
// - scans.json : quelles pièces ont été scannées dans le même repère, et où ce repère se trouve sur le plan ;
// - piece-{id}.json : le résultat RoomPlan de chaque pièce, pour réassembler le logement ;
// - repere.armap et repere.jpg : la carte des lieux et la dernière image vue, pour que l'iPhone se repère à la reprise.

struct ScanMemory: Codable {
    struct Block: Codable {
        var id = UUID()
        var rooms: [UUID] = []
        var placement = Placement.identity
    }
    var blocks: [Block] = []
    /// Groupe de pièces auquel correspond la carte des lieux
    var mapBlock: UUID?
}

/// Reprise d'un projet : ajouter des pièces, ou refaire l'une d'elles.
struct ScanResume: Identifiable {
    let id = UUID()
    var map: ARWorldMap?
    var snapshot: UIImage?
    /// Pièces déjà dans le projet
    var roomCount: Int
    var redo: RoomData?
}

struct ScannedRoom {
    var id = UUID()
    var room: CapturedRoom
    var name: String
}

struct ScanResult {
    var rooms: [ScannedRoom]
    var mesh: MeshData?
    var niches: [FoundNiche] = []
    /// Portes et fenêtres en retrait dans un mur épais
    var reveals: [FoundNiche] = []
    var map: ARWorldMap?
    var snapshot: Data?
    /// L'iPhone s'est repéré : les nouvelles pièces sont dans le même repère que les précédentes
    var located = false
}

/// Fichiers de reprise d'un projet, rangés dans son dossier.
struct ScanArchive {
    let folder: URL

    private var memoryURL: URL { folder.appendingPathComponent("scans.json") }
    private var mapURL: URL { folder.appendingPathComponent("repere.armap") }
    private var snapshotURL: URL { folder.appendingPathComponent("repere.jpg") }
    private func captureURL(_ id: UUID) -> URL { folder.appendingPathComponent("piece-\(id.uuidString).json") }

    func memory() -> ScanMemory {
        (try? Data(contentsOf: memoryURL)).flatMap { try? JSONDecoder().decode(ScanMemory.self, from: $0) } ?? ScanMemory()
    }

    func save(_ m: ScanMemory) {
        if let d = try? JSONEncoder().encode(m) { try? d.write(to: memoryURL, options: .atomic) }
    }

    func capture(_ id: UUID) -> CapturedRoom? {
        (try? Data(contentsOf: captureURL(id))).flatMap { try? JSONDecoder().decode(CapturedRoom.self, from: $0) }
    }

    func save(_ room: CapturedRoom, id: UUID) {
        if let d = try? JSONEncoder().encode(room) { try? d.write(to: captureURL(id), options: .atomic) }
    }

    func removeCapture(_ id: UUID) { try? FileManager.default.removeItem(at: captureURL(id)) }

    func map() -> ARWorldMap? {
        (try? Data(contentsOf: mapURL)).flatMap { try? NSKeyedUnarchiver.unarchivedObject(ofClass: ARWorldMap.self, from: $0) }
    }

    var snapshot: UIImage? { UIImage(contentsOfFile: snapshotURL.path) }

    func save(map: ARWorldMap, snapshot: Data?) -> Bool {
        guard let d = try? NSKeyedArchiver.archivedData(withRootObject: map, requiringSecureCoding: true),
              (try? d.write(to: mapURL, options: .atomic)) != nil else { return false }
        try? FileManager.default.removeItem(at: snapshotURL)
        if let snapshot { try? snapshot.write(to: snapshotURL, options: .atomic) }
        return true
    }
}
