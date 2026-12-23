import Foundation
import simd

// Pièces ajoutées à un projet au fil des scans : repère commun, identifiants conservés, accrochage aux murs.
// Ce fichier ne dépend ni d'ARKit ni de RoomPlan.

/// Position d'un groupe de pièces dans le plan du projet : rotation autour de la verticale, puis déplacement (m).
struct Placement: Codable, Hashable {
    var angle: Float = 0
    var x: Float = 0
    var y: Float = 0
    var z: Float = 0

    static let identity = Placement()

    /// Rotation autour d'un point, suivie d'un déplacement.
    init(turning angle: Float, around c: SIMD3<Float>, then move: SIMD3<Float>) {
        let turned = Placement(angle: angle).apply(c)
        self.init(angle: angle, x: c.x - turned.x + move.x, y: move.y, z: c.z - turned.z + move.z)
    }

    init(angle: Float = 0, x: Float = 0, y: Float = 0, z: Float = 0) {
        self.angle = angle; self.x = x; self.y = y; self.z = z
    }

    var matrix: simd_float4x4 {
        let (c, s) = (cosf(angle), sinf(angle))
        return simd_float4x4(SIMD4(c, 0, -s, 0), SIMD4(0, 1, 0, 0), SIMD4(s, 0, c, 0), SIMD4(x, y, z, 1))
    }

    func apply(_ p: SIMD3<Float>) -> SIMD3<Float> {
        let r = matrix * SIMD4(p.x, p.y, p.z, 1)
        return SIMD3(r.x, r.y, r.z)
    }

    /// `self` d'abord, `next` ensuite.
    func followed(by next: Placement) -> Placement {
        let o = next.apply(SIMD3(x, y, z))
        return Placement(angle: angle + next.angle, x: o.x, y: o.y, z: o.z)
    }
}

extension SurfaceData {
    func placed(_ p: Placement) -> SurfaceData {
        var s = self
        s.transform = (p.matrix * matrix).flat
        s.polygon = polygon?.map { c in
            guard c.count == 3 else { return c }
            let q = p.apply(SIMD3(c[0], c[1], c[2]))
            return [q.x, q.y, q.z]
        }
        return s
    }
}

extension RoomData {
    func placed(_ p: Placement) -> RoomData {
        guard p != .identity else { return self }
        var r = self
        r.walls = walls.map { $0.placed(p) }
        r.doors = doors.map { $0.placed(p) }
        r.windows = windows.map { $0.placed(p) }
        r.openings = openings.map { $0.placed(p) }
        r.floors = floors.map { $0.placed(p) }
        r.objects = objects.map { o in
            var o = o
            o.transform = (p.matrix * simd_float4x4(flat: o.transform)).flat
            return o
        }
        return r
    }

    /// Reprend les identifiants de l'ancienne version de la pièce : niches, noms et retouches de la WebApp y restent attachés.
    func keepingIDs(of old: RoomData) -> RoomData {
        var r = self
        r.id = old.id
        var renamed: [UUID: UUID] = [:]
        func match(_ new: [SurfaceData], _ previous: [SurfaceData], reach: Float) -> [SurfaceData] {
            var pairs: [(d: Float, i: Int, j: Int)] = []
            for (i, a) in new.enumerated() {
                for (j, b) in previous.enumerated() where abs(simd_dot(a.axisX, b.axisX)) > 0.97 {
                    let d = simd_distance(a.center, b.center)
                    if d < reach { pairs.append((d, i, j)) }
                }
            }
            var out = new
            var doneNew = Set<Int>(), doneOld = Set<Int>()
            for p in pairs.sorted(by: { $0.d < $1.d }) where !doneNew.contains(p.i) && !doneOld.contains(p.j) {
                doneNew.insert(p.i); doneOld.insert(p.j)
                renamed[new[p.i].id] = previous[p.j].id
                out[p.i].id = previous[p.j].id
            }
            return out
        }
        r.walls = match(walls, old.walls, reach: 0.6)
        r.doors = match(doors, old.doors, reach: 0.4)
        r.windows = match(windows, old.windows, reach: 0.4)
        r.openings = match(openings, old.openings, reach: 0.4)
        func reattach(_ list: [SurfaceData]) -> [SurfaceData] {
            list.map { s in
                var s = s
                if let p = s.parentId, let known = renamed[p] { s.parentId = known }
                return s
            }
        }
        r.doors = reattach(r.doors); r.windows = reattach(r.windows); r.openings = reattach(r.openings)
        if let f = old.floors.first, !r.floors.isEmpty { r.floors[0].id = f.id }
        return r
    }

    var floorLevel: Float { walls.map { $0.center.y - $0.height / 2 }.min() ?? 0 }

    /// Milieu de la pièce, au sol.
    var middle: SIMD3<Float> {
        let ends = walls.flatMap { w -> [SIMD3<Float>] in
            let half = w.axisX * (w.width / 2)
            return [w.center - half, w.center + half]
        }
        guard let first = ends.first else { return .zero }
        let lo = ends.reduce(first) { simd_min($0, $1) }, hi = ends.reduce(first) { simd_max($0, $1) }
        return SIMD3((lo.x + hi.x) / 2, floorLevel, (lo.z + hi.z) / 2)
    }

    /// Le point (x, z) est-il sur le sol de la pièce ?
    func covers(_ p: SIMD3<Float>) -> Bool {
        guard let poly = floors.compactMap({ $0.polygon }).first(where: { $0.count >= 3 }) else { return false }
        var inside = false
        var j = poly.count - 1
        for i in poly.indices {
            let (xi, zi, xj, zj) = (poly[i][0], poly[i][2], poly[j][0], poly[j][2])
            if (zi > p.z) != (zj > p.z), p.x < (xj - xi) * (p.z - zi) / (zj - zi) + xi { inside.toggle() }
            j = i
        }
        return inside
    }
}

enum RoomAlignment {
    /// Écart laissé entre deux faces d'une même cloison (m).
    static let partition: Float = 0.1

    static func bounds(_ rooms: [RoomData]) -> (lo: SIMD2<Float>, hi: SIMD2<Float>)? {
        var lo = SIMD2<Float>(repeating: .infinity), hi = SIMD2<Float>(repeating: -.infinity)
        for w in rooms.flatMap({ $0.walls }) {
            let (a, b) = w.endpoints2D
            for p in [a, b] {
                let v = SIMD2(Float(p.x), Float(p.y))
                lo = simd_min(lo, v); hi = simd_max(hi, v)
            }
        }
        return lo.x.isFinite ? (lo, hi) : nil
    }

    /// Centre du groupe, au niveau de son sol.
    static func center(_ rooms: [RoomData]) -> SIMD3<Float> {
        guard let b = bounds(rooms) else { return .zero }
        return SIMD3((b.lo.x + b.hi.x) / 2, rooms.map(\.floorLevel).min() ?? 0, (b.lo.y + b.hi.y) / 2)
    }

    /// Direction dominante des murs, modulo 90° (radians).
    static func direction(_ rooms: [RoomData]) -> Float {
        var c: Float = 0, s: Float = 0
        for w in rooms.flatMap({ $0.walls }) {
            let a = atan2f(-w.axisX.z, w.axisX.x) * 4
            c += cosf(a) * w.width; s += sinf(a) * w.width
        }
        return atan2f(s, c) / 4
    }

    /// Première position de pièces scannées sans repère commun : murs parallèles, même sol, à droite du plan
    /// ou à la place de la pièce refaite.
    static func firstGuess(_ moving: [RoomData], beside fixed: [RoomData], replacing old: RoomData? = nil) -> Placement {
        let c = center(moving)
        var turn = direction(fixed + (old.map { [$0] } ?? [])) - direction(moving)
        while turn > .pi / 4 { turn -= .pi / 2 }
        while turn < -.pi / 4 { turn += .pi / 2 }
        let spun = moving.map { $0.placed(Placement(turning: turn, around: c, then: .zero)) }
        var target = SIMD3<Float>(c.x, fixed.map(\.floorLevel).min() ?? c.y, c.z)
        if let old {
            target = old.middle
        } else if let f = bounds(fixed), let m = bounds(spun) {
            target.x = f.hi.x + 1 + (m.hi.x - m.lo.x) / 2
            target.z = (f.lo.y + f.hi.y) / 2
        }
        let now = center(spun)
        return Placement(turning: turn, around: c, then: target - now)
    }

    /// Déplacement (x, z) qui accroche les pièces déplacées au plan : porte sur porte d'abord, sinon mur contre mur.
    static func snap(_ moving: [RoomData], to fixed: [RoomData]) -> SIMD3<Float> {
        var best: (d: Float, shift: SIMD3<Float>)?
        func flat(_ v: SIMD3<Float>) -> SIMD3<Float> { SIMD3(v.x, 0, v.z) }

        for room in moving {
            for a in room.doors + room.openings {
                for b in fixed.flatMap({ $0.doors + $0.openings }) where abs(simd_dot(a.axisX, b.axisX)) > 0.95 {
                    let v = flat(a.center - b.center)
                    let d = simd_length(v)
                    guard d < 0.6, d < (best?.d ?? .infinity) else { continue }
                    let n = SIMD3<Float>(-b.axisX.z, 0, b.axisX.x)
                    let side: Float = simd_dot(flat(room.middle - a.center), n) >= 0 ? 1 : -1
                    // Une épaisseur de cloison plausible est gardée telle quelle.
                    let gap = simd_dot(v, n) * side
                    let wanted = (0.04...0.35).contains(gap) ? gap : partition
                    best = (d, n * side * wanted - v)
                }
            }
        }
        if let best { return best.shift }

        // Un seul accrochage par direction : deux murs perpendiculaires calent un angle.
        var found: [(d: Float, shift: SIMD3<Float>)] = []
        for room in moving {
            for a in room.walls {
                for b in fixed.flatMap({ $0.walls }) where abs(simd_dot(a.axisX, b.axisX)) > 0.99 {
                    let v = flat(a.center - b.center)
                    let n = SIMD3<Float>(-b.axisX.z, 0, b.axisX.x)
                    let off = simd_dot(v, n)
                    guard abs(off) < 0.35, abs(simd_dot(v, b.axisX)) < (a.width + b.width) / 2 - 0.2 else { continue }
                    let side: Float = simd_dot(flat(room.middle - a.center), n) >= 0 ? 1 : -1
                    let shift = n * (side * partition - off)
                    found.append((simd_length(shift), shift))
                }
            }
        }
        found.sort { $0.d < $1.d }
        guard let first = found.first else { return .zero }
        let across = found.first { $0.d > 0.001 && first.d > 0.001 && abs(simd_dot(simd_normalize($0.shift), simd_normalize(first.shift))) < 0.1 }
        return first.shift + (across?.shift ?? .zero)
    }

    /// Niches gardées sur leur mur quand celui-ci a été recalculé ; celles d'un mur disparu sont retirées.
    static func reattach(_ niches: [NicheData], from old: [RoomData], to new: [RoomData]) -> [NicheData] {
        let before = Dictionary(old.flatMap(\.walls).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let after = Dictionary(new.flatMap(\.walls).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return niches.compactMap { n in
            guard let wall = after[n.wallId] else { return nil }
            guard let was = before[n.wallId], was.transform != wall.transform || was.width != wall.width else { return n }
            let spot = was.center + was.axisX * (n.s - was.width / 2)
            var n = n
            let s = simd_dot(spot - wall.center, wall.axisX) + wall.width / 2
            n.s = max(0, min(wall.width, s))
            return n
        }
    }
}

extension MeshData {
    func merged(placed p: Placement) -> MeshData {
        p == .identity ? self : MeshData(vertexCount: 0, triangleCount: 0, positions: "", indices: "").merged(with: self, placed: p)
    }

    /// Réunit deux relevés LiDAR ; `other` est d'abord placé dans le repère de `self`.
    func merged(with other: MeshData, placed p: Placement) -> MeshData {
        guard let a = Data(base64Encoded: positions), let b = Data(base64Encoded: other.positions),
              let ia = Data(base64Encoded: indices), let ib = Data(base64Encoded: other.indices) else { return self }
        var points = a.floats
        let added = b.floats
        points.reserveCapacity(points.count + added.count)
        for i in stride(from: 0, to: added.count - 2, by: 3) {
            let q = p.apply(SIMD3(added[i], added[i + 1], added[i + 2]))
            points += [q.x, q.y, q.z]
        }
        let base = UInt32(vertexCount)
        let triangles = ia.uint32s + ib.uint32s.map { $0 + base }
        return MeshData(vertexCount: points.count / 3, triangleCount: triangles.count / 3,
                        positions: points.withUnsafeBufferPointer { Data(buffer: $0) }.base64EncodedString(),
                        indices: triangles.withUnsafeBufferPointer { Data(buffer: $0) }.base64EncodedString())
    }
}

private extension Data {
    var floats: [Float] { uint32s.map { Float(bitPattern: $0) } }
    var uint32s: [UInt32] {
        withUnsafeBytes { raw in (0..<raw.count / 4).map { raw.loadUnaligned(fromByteOffset: $0 * 4, as: UInt32.self) } }
    }
}

extension SectionData {
    func placed(_ p: Placement) -> SectionData {
        guard center.count == 3 else { return self }
        let q = p.apply(SIMD3(center[0], center[1], center[2]))
        var z = self
        z.center = [q.x, q.y, q.z]
        return z
    }
}

extension FoundNiche {
    func placed(_ p: Placement) -> FoundNiche {
        let turn = Placement(angle: p.angle)
        var n = self
        n.wall.origin = p.apply(wall.origin)
        n.wall.along = turn.apply(wall.along)
        n.wall.outward = turn.apply(wall.outward)
        return n
    }
}
