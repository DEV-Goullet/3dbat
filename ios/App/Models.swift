import Foundation
import simd
import RoomPlan

/// Format d'échange "bat3d" partagé entre l'app et la WebApp.
/// Unités : mètres. Repère RoomPlan : y vers le haut. Matrices 4x4 en colonnes (16 valeurs).
struct Bat3DProject: Codable, Identifiable, Hashable {
    var format: String = "bat3d"
    var version: Int = 1
    var id: UUID
    var name: String
    var createdAt: Date
    var rooms: [RoomData]
    var hasModel: Bool
    /// Zones reconnues par RoomPlan (cuisine, chambre…), pour nommer et découper les pièces
    var zones: [SectionData]? = nil
    /// Maillage LiDAR brut (niches, corniches), en coordonnées monde
    var mesh: MeshData? = nil
    /// Niches mesurées sur place (même format que la WebApp)
    var niches: [NicheData]? = nil
    /// Objets scannés avec Object Capture (meubles, équipements)
    var objects: [ScannedObject]? = nil
    /// Portes et fenêtres en retrait dans un mur épais (identifiant de l'ouverture -> réglages, comme dans la WebApp)
    var openingProps: [String: OpeningProps]? = nil
    /// Épaisseur des murs épais (identifiant du mur -> m)
    var wallThickness: [String: Float]? = nil
}

struct OpeningProps: Codable, Hashable {
    /// Retrait du cadre depuis la face intérieure du mur (m)
    var reveal: Float? = nil
}

/// Objet scanné : dimensions réelles en mètres (largeur, hauteur, profondeur).
/// Le modèle GLB est rangé à côté du projet ; il n'est ajouté au JSON (base64) que pour l'envoi à la WebApp.
struct ScannedObject: Codable, Hashable, Identifiable {
    var id: UUID
    var name: String
    var w: Float
    var h: Float
    var d: Float
    var createdAt: Date
    var glb: String? = nil
}

/// Niche : s = centre le long du mur depuis son début (m), w largeur, h hauteur, b hauteur du bas, d profondeur.
struct NicheData: Codable, Hashable, Identifiable {
    var id: UUID
    var wallId: UUID
    var s: Float
    var w: Float
    var h: Float
    var b: Float
    var d: Float
    var label: String?
}

struct SectionData: Codable, Hashable {
    var label: String
    var center: [Float]
    var story: Int
}

struct MeshData: Codable, Hashable {
    var vertexCount: Int
    var triangleCount: Int
    /// Float32 x, y, z en base64 (petit-boutiste)
    var positions: String
    /// UInt32 par triangle en base64
    var indices: String
}

struct RoomData: Codable, Identifiable, Hashable {
    var id: UUID
    var name: String
    var walls: [SurfaceData]
    var doors: [SurfaceData]
    var windows: [SurfaceData]
    var openings: [SurfaceData]
    var floors: [SurfaceData]
    var objects: [ObjectData]
    /// Date du scan, pour que la WebApp reconnaisse une pièce ajoutée ou refaite après coup
    var scannedAt: Date? = nil
}

struct SurfaceData: Codable, Identifiable, Hashable {
    var id: UUID
    var category: String
    /// Longueur (m)
    var width: Float
    var height: Float
    var depth: Float
    var transform: [Float]
    /// Coins du polygone en coordonnées monde (sols), [[x, y, z], ...]
    var polygon: [[Float]]?
    var parentId: UUID?
}

struct ObjectData: Codable, Identifiable, Hashable {
    var id: UUID
    var category: String
    var width: Float
    var height: Float
    var depth: Float
    var transform: [Float]
}

extension Bat3DProject {
    var totalArea: Float { rooms.reduce(0) { $0 + ($1.metrics.floorArea ?? 0) } }
}

// MARK: - Conversion depuis RoomPlan

extension simd_float4x4 {
    var flat: [Float] {
        [columns.0.x, columns.0.y, columns.0.z, columns.0.w,
         columns.1.x, columns.1.y, columns.1.z, columns.1.w,
         columns.2.x, columns.2.y, columns.2.z, columns.2.w,
         columns.3.x, columns.3.y, columns.3.z, columns.3.w]
    }

    init(flat a: [Float]) {
        guard a.count == 16 else { self = matrix_identity_float4x4; return }
        self.init(SIMD4(a[0], a[1], a[2], a[3]),
                  SIMD4(a[4], a[5], a[6], a[7]),
                  SIMD4(a[8], a[9], a[10], a[11]),
                  SIMD4(a[12], a[13], a[14], a[15]))
    }
}

extension SurfaceData {
    init(_ s: CapturedRoom.Surface) {
        id = s.identifier
        switch s.category {
        case .wall: category = "wall"
        case .door: category = "door"
        case .window: category = "window"
        case .opening: category = "opening"
        case .floor: category = "floor"
        @unknown default: category = "other"
        }
        width = s.dimensions.x
        height = s.dimensions.y
        depth = s.dimensions.z
        transform = s.transform.flat
        let m = s.transform
        let corners = s.polygonCorners
        polygon = corners.isEmpty ? nil : corners.map { c in
            let w = m * SIMD4<Float>(c.x, c.y, c.z, 1)
            return [w.x, w.y, w.z]
        }
        parentId = s.parentIdentifier
    }
}

extension ObjectData {
    init(_ o: CapturedRoom.Object) {
        id = o.identifier
        category = String(describing: o.category)
        width = o.dimensions.x
        height = o.dimensions.y
        depth = o.dimensions.z
        transform = o.transform.flat
    }
}

extension RoomData {
    init(_ r: CapturedRoom, name: String, id: UUID = UUID()) {
        self.id = id
        self.name = name
        walls = r.walls.map(SurfaceData.init)
        doors = r.doors.map(SurfaceData.init)
        windows = r.windows.map(SurfaceData.init)
        openings = r.openings.map(SurfaceData.init)
        floors = r.floors.map(SurfaceData.init)
        objects = r.objects.map(ObjectData.init)
    }
}

extension SectionData {
    init(_ s: CapturedRoom.Section) {
        switch s.label {
        case .bathroom: label = "bathroom"
        case .bedroom: label = "bedroom"
        case .diningRoom: label = "diningRoom"
        case .kitchen: label = "kitchen"
        case .livingRoom: label = "livingRoom"
        default: label = "unidentified"
        }
        center = [s.center.x, s.center.y, s.center.z]
        story = s.story
    }

    var frenchName: String {
        switch label {
        case "bathroom": return "Salle de bain"
        case "bedroom": return "Chambre"
        case "diningRoom": return "Salle à manger"
        case "kitchen": return "Cuisine"
        case "livingRoom": return "Séjour"
        default: return "Pièce"
        }
    }
}

// MARK: - Géométrie et métrés

extension SurfaceData {
    var matrix: simd_float4x4 { simd_float4x4(flat: transform) }
    var center: SIMD3<Float> { let c = matrix.columns.3; return SIMD3(c.x, c.y, c.z) }
    var axisX: SIMD3<Float> {
        let c = matrix.columns.0
        let v = SIMD3(c.x, c.y, c.z)
        return simd_length(v) > 0 ? simd_normalize(v) : SIMD3(1, 0, 0)
    }
    /// Extrémités vues de dessus (x, z)
    var endpoints2D: (CGPoint, CGPoint) {
        let c = center
        let d = axisX * (width / 2)
        return (CGPoint(x: CGFloat(c.x - d.x), y: CGFloat(c.z - d.z)),
                CGPoint(x: CGFloat(c.x + d.x), y: CGFloat(c.z + d.z)))
    }
    var area: Float { width * height }
}

struct RoomMetrics {
    var floorArea: Float?
    var wallGross: Float
    var openingsArea: Float
    var wallNet: Float { max(0, wallGross - openingsArea) }
    var perimeter: Float
    var height: Float
    var skirting: Float
    var paintLiters: Float { wallNet * 2 / 10 }
}

extension RoomData {
    var metrics: RoomMetrics {
        let gross = walls.reduce(0) { $0 + $1.area }
        let open = (doors + windows + openings).reduce(0) { $0 + $1.area }
        let perim = walls.reduce(0) { $0 + $1.width }
        let h = walls.isEmpty ? 0 : walls.reduce(0) { $0 + $1.height } / Float(walls.count)
        let doorWidth = doors.reduce(0) { $0 + $1.width } + openings.reduce(0) { $0 + $1.width }
        var floor: Float? = nil
        let polys = floors.compactMap { $0.polygon }.filter { $0.count >= 3 }
        if !polys.isEmpty {
            floor = polys.reduce(0) { acc, p in
                var s: Float = 0
                for i in 0..<p.count {
                    let a = p[i], b = p[(i + 1) % p.count]
                    s += a[0] * b[2] - b[0] * a[2]
                }
                return acc + abs(s) / 2
            }
        }
        return RoomMetrics(floorArea: floor, wallGross: gross, openingsArea: open,
                           perimeter: perim, height: h, skirting: max(0, perim - doorWidth))
    }
}

/// Nom de pièce → émoji, pour des listes faciles à lire
func roomEmoji(_ name: String) -> String {
    let n = name.lowercased()
    if n.contains("bain") || n.contains("douche") || n.contains("eau") { return "🛁" }
    if n.contains("wc") || n.contains("toilette") { return "🚽" }
    if n.contains("cuisine") { return "🍳" }
    if n.contains("chambre") { return "🛏️" }
    if n.contains("séjour") || n.contains("salon") || n.contains("manger") { return "🛋️" }
    if n.contains("bureau") { return "💻" }
    if n.contains("entrée") || n.contains("couloir") || n.contains("dégagement") { return "🚪" }
    if n.contains("buanderie") || n.contains("cellier") { return "🧺" }
    return "🏠"
}

let frenchLocale = Locale(identifier: "fr_FR")

func frenchDate(_ d: Date) -> String {
    d.formatted(.dateTime.day().month(.wide).hour().minute().locale(frenchLocale))
}

func fmt(_ v: Float, _ unit: String, digits: Int = 2) -> String {
    String(format: "%.\(digits)f %@", v, unit).replacingOccurrences(of: ".", with: ",")
}
