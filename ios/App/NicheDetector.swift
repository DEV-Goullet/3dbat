import Foundation
import simd

// Repérage des niches dans le relief LiDAR : on cherche, derrière la face des murs déjà scannés,
// les surfaces en retrait tournées vers la pièce. Ce fichier ne dépend ni d'ARKit ni de RoomPlan.

/// Face d'un mur, vue depuis la pièce, dans le repère du monde.
struct WallFace {
    var id: UUID
    /// Coin bas au début du mur
    var origin: SIMD3<Float>
    /// Direction du mur, horizontale
    var along: SIMD3<Float>
    /// Vers l'extérieur de la pièce, donc vers le fond des niches
    var outward: SIMD3<Float>
    var length: Float
    var height: Float
    /// Portes et fenêtres à ignorer : début, fin, bas, haut
    var holes: [SIMD4<Float>] = []
    /// Portes et fenêtres du mur, dont on relève l'embrasure
    var openings: [WallOpening] = []

    func point(_ s: Float, _ y: Float, _ d: Float = 0) -> SIMD3<Float> {
        origin + along * s + SIMD3(0, y, 0) + outward * d
    }

    var corners: [SIMD3<Float>] { [point(0, 0), point(length, 0), point(length, height), point(0, height)] }
}

/// Porte, fenêtre ou passage : s début le long du mur, b hauteur du bas, w largeur, h hauteur.
struct WallOpening {
    var s: Float
    var b: Float
    var w: Float
    var h: Float
}

/// Niche repérée sur un mur : s début le long du mur, b hauteur du bas, w largeur, h hauteur, d profondeur.
struct FoundNiche {
    var wall: WallFace
    var s: Float
    var b: Float
    var w: Float
    var h: Float
    var d: Float

    func corners(depth: Float) -> [SIMD3<Float>] {
        [wall.point(s, b, depth), wall.point(s + w, b, depth), wall.point(s + w, b + h, depth), wall.point(s, b + h, depth)]
    }
}

/// Triangle du relief, avec sa normale tournée vers le côté visible.
struct ReliefTriangle {
    var a: SIMD3<Float>
    var b: SIMD3<Float>
    var c: SIMD3<Float>
    var normal: SIMD3<Float>
}

struct NicheScan {
    var niches: [FoundNiche] = []
    /// Carrés en retrait déjà vus, posés sur le fond : 4 coins par carré
    var tiles: [[SIMD3<Float>]] = []
    /// Portes et fenêtres en retrait dans l'épaisseur du mur
    var reveals: [FoundNiche] = []
}

enum NicheDetector {
    static let cell: Float = 0.05
    private static let depthRange: ClosedRange<Float> = 0.05...0.8
    private static let sampling: Float = 0.02

    private struct Cell {
        var onFace = 0
        /// Points en retrait : le long du mur, hauteur, profondeur
        var recessed: [SIMD3<Float>] = []
        var isRecessed: Bool { recessed.count >= 3 && recessed.count > onFace }
    }

    static func scan(faces: [WallFace], relief: [ReliefTriangle]) -> NicheScan {
        var result = NicheScan()
        for face in faces {
            scan(face, relief, into: &result)
            for o in face.openings {
                // En dessous de 15 cm, c'est une cloison ou un mur ordinaire.
                guard let d = depth(of: o, in: face, relief: relief), d >= 0.15 else { continue }
                result.reveals.append(FoundNiche(wall: face, s: o.s, b: o.b, w: o.w, h: o.h, d: d))
            }
        }
        return result
    }

    /// Profondeur d'un renfoncement dont on connaît l'ouverture : d'après son fond, ou d'après ses joues
    /// quand le fond est vitré ou ouvert. `nil` tant que l'intérieur n'a pas été assez filmé.
    static func depth(of o: WallOpening, in face: WallFace, relief: [ReliefTriangle]) -> Float? {
        let reach: Float = 1.2, around: Float = 0.2
        var wall: [Float] = [], back: [Float] = [], cheeks: [Float] = []
        var seen = Set<Int>()
        for t in relief {
            let v = (t.a + t.b + t.c) / 3 - face.origin
            let z = simd_dot(v, face.outward)
            guard z > -0.1, z < reach else { continue }
            let x = simd_dot(v, face.along) - o.s, y = v.y - o.b
            guard x > -around, x < o.w + around, y > -around, y < o.h + around else { continue }
            let facing = simd_dot(t.normal, face.outward)
            let inside = x > 0 && x < o.w && y > 0 && y < o.h
            if facing < -0.8, !inside, abs(z) < 0.08 {
                wall.append(z)
            } else if facing < -0.8, inside, z > 0.03 {
                back.append(z)
                seen.insert(Int(x / cell) + Int(y / cell) * 1000)
            } else if abs(facing) < 0.4, z > 0.03, near(x, 0, o.w) || near(y, 0, o.h) {
                cheeks.append(z)
            }
        }
        // La face relevée par le scan peut être décalée de 1 ou 2 cm par rapport au relief.
        let zero = wall.count >= 8 ? median(wall) : 0
        // Le cadre d'une fenêtre couvre environ un dixième de l'ouverture.
        if Float(seen.count) * cell * cell >= 0.1 * o.w * o.h { return at(back, 0.6) - zero }
        guard cheeks.count >= 12 else { return nil }
        return at(cheeks, 0.97) - zero
    }

    private static func near(_ v: Float, _ a: Float, _ b: Float) -> Bool { min(abs(v - a), abs(v - b)) < 0.2 }
    private static func at(_ v: [Float], _ q: Float) -> Float { v.sorted()[min(v.count - 1, Int(q * Float(v.count)))] }

    private static func scan(_ face: WallFace, _ relief: [ReliefTriangle], into result: inout NicheScan) {
        let nx = Int((face.length / cell).rounded(.up)), ny = Int((face.height / cell).rounded(.up))
        guard nx > 0, ny > 0, nx * ny < 200_000 else { return }
        var cells = [Cell](repeating: Cell(), count: nx * ny)

        func local(_ p: SIMD3<Float>) -> SIMD3<Float> {
            let v = p - face.origin
            return SIMD3(simd_dot(v, face.along), v.y, simd_dot(v, face.outward))
        }
        for t in relief {
            // Seules comptent les surfaces tournées vers la pièce : ni la pièce voisine, ni les joues de la niche.
            guard simd_dot(t.normal, face.outward) < -0.3 else { continue }
            let a = local(t.a), b = local(t.b), c = local(t.c)
            let lo = simd_min(a, simd_min(b, c)), hi = simd_max(a, simd_max(b, c))
            guard hi.x > 0, lo.x < face.length, hi.y > 0, lo.y < face.height, hi.z > -0.04, lo.z < depthRange.upperBound else { continue }
            let edge = max(simd_distance(a, b), max(simd_distance(b, c), simd_distance(c, a)))
            let n = min(20, max(1, Int((edge / sampling).rounded(.up))))
            for i in 0..<n {
                for j in 0..<(n - i) {
                    let u = (Float(i) + 0.33) / Float(n), v = (Float(j) + 0.33) / Float(n)
                    let p = a + (b - a) * u + (c - a) * v
                    // Marge de 5 cm : les angles arrondis du relief ne sont pas des niches.
                    guard p.x > 0.05, p.x < face.length - 0.05, p.y > 0.03, p.y < face.height - 0.03 else { continue }
                    if face.holes.contains(where: { p.x > $0.x && p.x < $0.y && p.y > $0.z && p.y < $0.w }) { continue }
                    let k = Int(p.x / cell) + Int(p.y / cell) * nx
                    if abs(p.z) <= 0.04 { cells[k].onFace += 1 } else if depthRange.contains(p.z) { cells[k].recessed.append(p) }
                }
            }
        }

        var seen = [Bool](repeating: false, count: cells.count)
        for start in cells.indices where !seen[start] && cells[start].isRecessed {
            var stack = [start], group: [Int] = []
            seen[start] = true
            while let k = stack.popLast() {
                group.append(k)
                let x = k % nx, y = k / nx
                for (ax, ay) in [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)] where ax >= 0 && ay >= 0 && ax < nx && ay < ny {
                    let next = ax + ay * nx
                    if !seen[next], cells[next].isRecessed { seen[next] = true; stack.append(next) }
                }
            }
            guard group.count >= 4 else { continue } // bruit isolé
            for k in group {
                let d = median(cells[k].recessed.map(\.z)) - 0.01
                let s = Float(k % nx) * cell, y = Float(k / nx) * cell
                result.tiles.append([face.point(s, y, d), face.point(s + cell, y, d), face.point(s + cell, y + cell, d), face.point(s, y + cell, d)])
            }
            // Au bord, une case à cheval sur le mur compte surtout du mur : on garde quand même ses points en retrait,
            // sinon la niche perd jusqu'à une demi-case de chaque côté.
            var covered = Set(group)
            for k in group {
                let x = k % nx, y = k / nx
                for ay in max(0, y - 1)...min(ny - 1, y + 1) {
                    for ax in max(0, x - 1)...min(nx - 1, x + 1) { covered.insert(ax + ay * nx) }
                }
            }
            if let niche = outline(covered.flatMap { cells[$0].recessed }, count: group.count, face: face) { result.niches.append(niche) }
        }
    }

    /// Rectangle de la niche, ou `nil` tant que la zone vue est trop petite ou trop irrégulière.
    private static func outline(_ points: [SIMD3<Float>], count: Int, face: WallFace) -> FoundNiche? {
        let xs = points.map(\.x).sorted(), ys = points.map(\.y).sorted()
        func at(_ v: [Float], _ q: Float) -> Float { v[min(v.count - 1, Int(q * Float(v.count)))] }
        let s0 = at(xs, 0.01), s1 = at(xs, 0.99), y0 = at(ys, 0.01), y1 = at(ys, 0.99)
        let w = s1 - s0, h = y1 - y0
        guard w >= 0.15, h >= 0.15, w < face.length * 0.9 else { return nil }
        guard Float(count) * cell * cell / (w * h) >= 0.55 else { return nil }
        // Une niche qui descend presque au sol y va vraiment : le relief manque souvent dans l'angle.
        let b = y0 < 0.08 ? 0 : y0
        // Profondeur un peu au-delà de la médiane : les bords arrondis du relief la sous-estiment.
        return FoundNiche(wall: face, s: s0, b: b, w: w, h: y1 - b, d: at(points.map(\.z).sorted(), 0.7))
    }

    private static func median(_ v: [Float]) -> Float { v.sorted()[v.count / 2] }
}
