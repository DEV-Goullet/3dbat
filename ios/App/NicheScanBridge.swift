import Foundation
import ARKit

// Liens entre le relief ARKit, les murs du projet et le repérage des niches.

extension WallFace {
    static func all(in room: RoomData) -> [WallFace] { room.walls.compactMap { WallFace($0, room: room) } }

    init?(_ wall: SurfaceData, room: RoomData) {
        guard wall.width > 0.2, wall.height > 0.2 else { return nil }
        let (p, q) = wall.endpoints2D
        let a = SIMD3(Float(p.x), wall.center.y - wall.height / 2, Float(p.y))
        let run = SIMD3(Float(q.x - p.x), 0, Float(q.y - p.y))
        let u = simd_normalize(run)
        var n = SIMD3(-u.z, 0, u.x)
        let middle = a + run / 2
        if Self.isInside(middle + n * 0.15, room) { n = -n }
        self.init(id: wall.id, origin: a, along: u, outward: n, length: wall.width, height: wall.height)
        let onWall: [(SurfaceData, Float, Float)] = (room.doors + room.windows + room.openings).compactMap { o in
            let v = o.center - a
            guard abs(simd_dot(v, n)) < 0.6, abs(simd_dot(o.axisX, u)) > 0.8 else { return nil }
            let s = simd_dot(v, u)
            guard s > 0, s < wall.width else { return nil }
            return (o, s, v.y)
        }
        holes = onWall.map { o, s, y in SIMD4(s - o.width / 2 - 0.08, s + o.width / 2 + 0.08, y - o.height / 2 - 0.08, y + o.height / 2 + 0.08) }
        openings = onWall.map { o, s, y in WallOpening(s: s - o.width / 2, b: y - o.height / 2, w: o.width, h: o.height) }
    }

    /// Le point est-il du côté pièce ? D'après le contour du sol, sinon d'après le centre des murs.
    private static func isInside(_ p: SIMD3<Float>, _ room: RoomData) -> Bool {
        if let poly = room.floors.compactMap({ $0.polygon }).first(where: { $0.count >= 3 }) {
            var inside = false
            var j = poly.count - 1
            for i in poly.indices {
                let (xi, zi, xj, zj) = (poly[i][0], poly[i][2], poly[j][0], poly[j][2])
                if (zi > p.z) != (zj > p.z), p.x < (xj - xi) * (p.z - zi) / (zj - zi) + xi { inside.toggle() }
                j = i
            }
            return inside
        }
        // Le mur le plus proche fait face au centre : on compare les deux côtés.
        let c = room.walls.reduce(SIMD3<Float>.zero) { $0 + $1.center } / Float(max(room.walls.count, 1))
        guard let w = room.walls.min(by: { simd_distance($0.center, p) < simd_distance($1.center, p) }) else { return false }
        return simd_dot(p - w.center, c - w.center) > 0
    }
}

extension FoundNiche {
    /// Niche rattachée au mur du projet final : l'assemblage des pièces peut avoir changé les murs.
    func data(in rooms: [RoomData]) -> NicheData? {
        let middle = wall.point(s + w / 2, b)
        var best: (wall: SurfaceData, s: Float, gap: Float)?
        for room in rooms {
            for candidate in room.walls {
                guard let f = WallFace(candidate, room: room), simd_dot(f.outward, wall.outward) > 0.95 else { continue }
                let v = middle - f.origin
                let along = simd_dot(v, f.along), gap = abs(simd_dot(v, f.outward))
                guard along > 0, along < f.length, gap < 0.25, gap < (best?.gap ?? .infinity) else { continue }
                best = (candidate, along, gap)
            }
        }
        guard let best else { return nil }
        func round2(_ v: Float) -> Float { (v * 100).rounded() / 100 }
        return NicheData(id: UUID(), wallId: best.wall.id, s: best.s, w: round2(w), h: round2(h), b: round2(b), d: round2(d), label: "Détectée (LiDAR)")
    }
}

extension ARMeshAnchor {
    /// Triangles du relief en coordonnées monde.
    var reliefTriangles: [ReliefTriangle] {
        let vs = geometry.vertices, ns = geometry.normals, f = geometry.faces
        guard f.indexCountPerPrimitive == 3 else { return [] }
        func read(_ source: ARGeometrySource, _ i: Int) -> SIMD3<Float> {
            let p = source.buffer.contents().advanced(by: source.offset + source.stride * i)
            return SIMD3(p.load(as: Float.self), p.load(fromByteOffset: 4, as: Float.self), p.load(fromByteOffset: 8, as: Float.self))
        }
        func world(_ v: SIMD3<Float>, _ w: Float) -> SIMD3<Float> {
            let r = transform * SIMD4(v.x, v.y, v.z, w)
            return SIMD3(r.x, r.y, r.z)
        }
        let points = (0..<vs.count).map { world(read(vs, $0), 1) }
        let normals = (0..<ns.count).map { world(read(ns, $0), 0) }
        let indices = f.buffer.contents()
        return (0..<f.count).compactMap { t in
            func index(_ k: Int) -> Int {
                let p = indices.advanced(by: (t * 3 + k) * f.bytesPerIndex)
                return f.bytesPerIndex == 4 ? Int(p.load(as: UInt32.self)) : Int(p.load(as: UInt16.self))
            }
            let (i, j, k) = (index(0), index(1), index(2))
            guard max(i, j, k) < min(points.count, normals.count) else { return nil }
            let sum = normals[i] + normals[j] + normals[k]
            guard simd_length(sum) > 0.01 else { return nil }
            return ReliefTriangle(a: points[i], b: points[j], c: points[k], normal: simd_normalize(sum))
        }
    }
}
