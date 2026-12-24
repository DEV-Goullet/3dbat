import Foundation
import simd

typealias V = SIMD3<Float>
var echecs = 0
func verifie(_ ok: Bool, _ t: String) { print(ok ? "OK  " : "KO  ", t); if !ok { echecs += 1 } }
func proche(_ a: Float?, _ b: Float, _ tol: Float, _ t: String) { verifie(a.map { abs($0 - b) <= tol } ?? false, "\(t) : \(a.map { "\($0)" } ?? "nil") attendu \(b)") }

/// Carreaux de 4 cm bruités, dans le plan p + u*a + v*b
func pan(_ p: V, _ u: V, _ v: V, _ a: Float, _ b: Float, _ n: V, _ keep: (Float, Float) -> Bool = { _, _ in true }) -> [ReliefTriangle] {
    var out: [ReliefTriangle] = []
    let c: Float = 0.04
    for i in 0..<max(1, Int(a / c)) { for j in 0..<max(1, Int(b / c)) {
        let x = Float(i) * c, y = Float(j) * c
        guard keep(x + c / 2, y + c / 2) else { continue }
        func q(_ s: Float, _ t: Float) -> V { p + u * s + v * t + n * Float.random(in: -0.004...0.004) }
        let k = [q(x, y), q(x + c, y), q(x + c, y + c), q(x, y + c)]
        out.append(ReliefTriangle(a: k[0], b: k[1], c: k[2], normal: n)); out.append(ReliefTriangle(a: k[0], b: k[2], c: k[3], normal: n))
    } }
    return out
}
/// Mur de 4 m en z = 0, pièce du côté z > 0, ouverture au fond d'une embrasure
func relief(_ o: WallOpening, _ d: Float, fond: Bool, cadre: Bool, joues: Bool, decalage: Float = 0) -> [ReliefTriangle] {
    let X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), z = -decalage
    var t = pan(V(0, 0, z), X, Y, 4, 2.5, Z) { x, y in !(x > o.s && x < o.s + o.w && y > o.b && y < o.b + o.h) }
    let B = V(o.s, o.b, z - d)
    if fond { t += pan(B, X, Y, o.w, o.h, Z) }
    if cadre { t += pan(B, X, Y, o.w, o.h, Z) { x, y in x < 0.08 || x > o.w - 0.08 || y < 0.08 || y > o.h - 0.08 } }
    if joues {
        t += pan(B, Z, Y, d, o.h, X); t += pan(B + X * o.w, Z, Y, d, o.h, -X)
        t += pan(B, X, Z, o.w, d, Y); t += pan(B + Y * o.h, X, Z, o.w, d, -Y)
    }
    return t
}
func surface(_ c: String, _ a: V, _ b: V, _ h: Float, y: Float = 0) -> SurfaceData {
    let u = simd_normalize(b - a), m = (a + b) / 2 + V(0, y + h / 2, 0), n = V(-u.z, 0, u.x)
    return SurfaceData(id: UUID(), category: c, width: simd_length(b - a), height: h, depth: 0, transform: [u.x, 0, u.z, 0, 0, 1, 0, 0, n.x, 0, n.z, 0, m.x, m.y, m.z, 1])
}
func piece(_ n: String, _ x0: Float, _ x1: Float) -> RoomData {
    let c = [V(x0, 0, 0), V(x1, 0, 0), V(x1, 0, 3), V(x0, 0, 3)]
    let sol = SurfaceData(id: UUID(), category: "floor", width: x1 - x0, height: 3, depth: 0, transform: matrix_identity_float4x4.flat, polygon: c.map { [$0.x, 0, $0.z] })
    return RoomData(id: UUID(), name: n, walls: (0..<4).map { surface("wall", c[$0], c[($0 + 1) % 4], 2.5) }, doors: [], windows: [], openings: [], floors: [sol], objects: [])
}

func essais() {
    let f = WallOpening(s: 1.4, b: 0.92, w: 1.2, h: 1.24)
    var face = WallFace(id: UUID(), origin: V(0, 0, 0), along: V(1, 0, 0), outward: V(0, 0, -1), length: 4, height: 2.5)
    face.openings = [f]
    func trouve(_ r: [ReliefTriangle]) -> Float? { NicheDetector.depth(of: f, in: face, relief: r) }
    proche(trouve(relief(f, 0.44, fond: false, cadre: true, joues: true)), 0.44, 0.03, "fenêtre, cadre et joues vus")
    proche(trouve(relief(f, 0.44, fond: false, cadre: false, joues: true)), 0.44, 0.04, "fenêtre, joues seules")
    proche(trouve(relief(f, 0.44, fond: false, cadre: true, joues: false)), 0.44, 0.03, "fenêtre, cadre seul")
    proche(trouve(relief(f, 0.6, fond: true, cadre: false, joues: true, decalage: 0.03)), 0.6, 0.03, "porte, face décalée de 3 cm")
    verifie(trouve(relief(f, 0.44, fond: false, cadre: false, joues: false)) == nil, "rien tant que l'intérieur n'est pas filmé")
    let petite = WallOpening(s: 0.8, b: 1, w: 0.4, h: 0.4)
    proche(NicheDetector.depth(of: petite, in: face, relief: relief(petite, 0.2, fond: true, cadre: false, joues: true)), 0.2, 0.02, "niche de 40 cm")
    proche(NicheDetector.depth(of: petite, in: face, relief: relief(petite, 0.08, fond: true, cadre: false, joues: true)), 0.08, 0.02, "niche peu profonde")
    face.holes = [SIMD4(f.s - 0.08, f.s + f.w + 0.08, f.b - 0.08, f.b + f.h + 0.08)]
    let vu = NicheDetector.scan(faces: [face], relief: relief(f, 0.44, fond: false, cadre: true, joues: true))
    verifie(vu.reveals.count == 1 && vu.niches.isEmpty, "le scan relève l'embrasure, sans fausse niche (\(vu.niches.count))")
    let mince = NicheDetector.scan(faces: [face], relief: relief(f, 0.08, fond: false, cadre: true, joues: true))
    verifie(mince.reveals.isEmpty, "une fenêtre de mur ordinaire n'est pas une embrasure")

    let m = NicheMeasure([V(0, 0, 0), V(1.2, 1, 0.01), V(1.8, 1.5, 0)], depth: 0.317, wallLength: 4)
    verifie(m?.left == 1.2 && m?.w == 0.6 && m?.h == 0.5 && m?.b == 1 && m?.d == 0.32, "niche en 3 points : \(String(describing: m))")

    // Deux pièces séparées de 10 cm, une fenêtre sur la façade, une porte sur la cloison
    var p = Bat3DProject(id: UUID(), name: "t", createdAt: Date(), rooms: [piece("A", 0, 4), piece("B", 4.1, 8)], hasModel: false)
    p.rooms[0].windows = [surface("window", V(1.4, 0, 0.02), V(2.6, 0, 0.02), 1.24, y: 0.92)]
    p.rooms[0].doors = [surface("door", V(4, 0, 1), V(4, 0, 1.9), 2.04)]
    let o = p.wallOpenings, fen = p.rooms[0].windows[0].id, porte = p.rooms[0].doors[0].id, facade = p.rooms[0].walls[0].id.uuidString
    verifie(o.count == 2 && o[0].wallID.uuidString == facade && !o[0].isShared && o[1].isShared, "fenêtre sur la façade, porte sur la cloison")
    if var trouvee = vu.reveals.first {
        trouvee.wall = WallFace(p.rooms[0].walls[0], room: p.rooms[0])!
        verifie(trouvee.wall.outward.z < -0.9 && trouvee.opening(in: p.rooms) == fen, "embrasure relevée rattachée à sa fenêtre")
    }
    p.setReveal(0.44, wall: nil, of: [fen, porte])
    verifie(p.openingProps?[fen.uuidString]?.reveal == 0.44 && p.openingProps?.count == 2, "retrait noté sur les deux")
    proche(p.wallThickness?[facade], 0.64, 0.001, "façade épaissie"); verifie(p.wallThickness?.count == 1, "la cloison garde son épaisseur")
    p.setReveal(0.44, wall: 0.7, of: [fen]); proche(p.wallThickness?[facade], 0.7, 0.001, "épaisseur corrigée à la main")
    let json = String(data: try! JSONEncoder().encode(p), encoding: .utf8)!
    verifie(json.contains("\"openingProps\"") && json.contains("\"reveal\""), "format envoyé à la WebApp")
    let murB = p.rooms[1].walls[1].id
    p.addNiche(NicheData(id: UUID(), wallId: murB, s: 1, w: 0.5, h: 0.5, b: 1, d: 0.35)); proche(p.wallThickness?[murB.uuidString], 0.45, 0.001, "mur épaissi pour une niche profonde")
    p.removeReveal(of: fen); verifie(p.wallThickness?[facade] == nil && p.openingProps?.count == 1, "retrait effacé")
    // mur de pierre de 80 cm entre deux pièces
    var q = Bat3DProject(id: UUID(), name: "t", createdAt: Date(), rooms: [piece("A", 0, 4), piece("B", 4.8, 8)], hasModel: false)
    q.rooms[0].doors = [surface("door", V(4, 0, 1), V(4, 0, 1.9), 2.04)]
    q.setReveal(0.7, wall: nil, of: [q.rooms[0].doors[0].id]); proche(q.wallThickness?.values.first, 0.8, 0.001, "mur borné par la pièce voisine")
    q.rooms[1] = piece("B", 4.2, 8); q.forgetMissingOpenings(); verifie(q.wallThickness == nil, "pièce voisine scannée ensuite")
    print(echecs == 0 ? "ESSAIS OK" : "ESSAIS KO \(echecs)")
}
