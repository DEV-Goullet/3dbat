import Foundation
import simd

// Portes et fenêtres au fond d'une embrasure, dans un mur épais.

/// Porte ou fenêtre du projet, avec le mur qui la porte.
struct WallOpeningRef: Identifiable {
    enum Kind { case door, window, passage }
    let surface: SurfaceData
    let kind: Kind
    let wallID: UUID
    let roomName: String
    /// Distance jusqu'au mur de la pièce voisine, si elle est scannée
    let behind: Float?

    /// Cloison commune à deux pièces (même limite que la WebApp) : son épaisseur est déjà connue
    var isShared: Bool { behind.map { $0 < 0.6 } ?? false }

    var id: UUID { surface.id }
    var name: String { kind == .window ? "fenêtre" : kind == .door ? "porte" : "passage" }
    var title: String { "\(name.prefix(1).uppercased())\(name.dropFirst()) \(cm(surface.width)) × \(cm(surface.height)) cm" }
    private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }
}

extension Bat3DProject {
    /// Le dehors ne se scanne pas à travers une vitre : reste supposé du mur, derrière le cadre.
    static let beyondFrame: Float = 0.2

    var wallOpenings: [WallOpeningRef] {
        let faces = rooms.map { r in WallFace.all(in: r) }
        return rooms.indices.flatMap { i -> [WallOpeningRef] in
            let r = rooms[i]
            let all: [(SurfaceData, WallOpeningRef.Kind)] = r.windows.map { ($0, .window) } + r.doors.map { ($0, .door) } + r.openings.map { ($0, .passage) }
            return all.compactMap { o, kind in
                guard let host = faces[i].filter({ $0.holds(o) }).min(by: { $0.gap(to: o.center) < $1.gap(to: o.center) }) else { return nil }
                let behind = faces.indices.filter { $0 != i }.flatMap { faces[$0].compactMap { host.distance(toBack: $0) } }.min()
                return WallOpeningRef(surface: o, kind: kind, wallID: host.id, roomName: r.name, behind: behind)
            }
        }
    }

    /// Note le retrait du cadre et, pour un mur donnant dehors, son épaisseur totale (estimée si `wall` est nil).
    mutating func setReveal(_ depth: Float, wall: Float?, of ids: [UUID]) {
        for o in wallOpenings where ids.contains(o.id) {
            openingProps = (openingProps ?? [:]).merging([o.id.uuidString: OpeningProps(reveal: depth)]) { $1 }
            guard !o.isShared else { continue }
            let key = o.wallID.uuidString
            var t = max(depth + 0.05, wall ?? max(wallThickness?[key] ?? 0, depth + Self.beyondFrame))
            if let behind = o.behind { t = min(t, behind) }
            wallThickness = (wallThickness ?? [:]).merging([key: t]) { $1 }
        }
    }

    mutating func removeReveal(of id: UUID) {
        guard let o = wallOpenings.first(where: { $0.id == id }) else { return }
        openingProps?[id.uuidString] = nil
        // Le mur reste épais tant qu'une autre ouverture ou une niche l'exige.
        let others = wallOpenings.contains { $0.wallID == o.wallID && openingProps?[$0.id.uuidString]?.reveal != nil }
        if !others, !(niches ?? []).contains(where: { $0.wallId == o.wallID }) { wallThickness?[o.wallID.uuidString] = nil }
        tidyReveals()
    }

    /// Une niche plus profonde que le mur supposé l'épaissit, sinon elle serait rognée sur le plan.
    mutating func addNiche(_ n: NicheData) {
        niches = (niches ?? []) + [n]
        let faces = rooms.flatMap { WallFace.all(in: $0) }
        guard let host = faces.first(where: { $0.id == n.wallId }), !faces.contains(where: { host.distance(toBack: $0) != nil }) else { return }
        let key = n.wallId.uuidString, need = n.d + 0.1
        if need > max(wallThickness?[key] ?? 0, 0.2) { wallThickness = (wallThickness ?? [:]).merging([key: need]) { $1 } }
    }

    /// Oublie les réglages d'ouvertures et de murs disparus.
    mutating func forgetMissingOpenings() {
        let openings = Set(rooms.flatMap { $0.doors + $0.windows + $0.openings }.map(\.id.uuidString))
        let walls = Set(rooms.flatMap(\.walls).map(\.id.uuidString))
        openingProps = openingProps?.filter { openings.contains($0.key) }
        wallThickness = wallThickness?.filter { walls.contains($0.key) }
        // Une pièce scannée ensuite de l'autre côté donne la vraie épaisseur du mur.
        for o in wallOpenings where o.isShared { wallThickness?[o.wallID.uuidString] = nil }
        tidyReveals()
    }

    private mutating func tidyReveals() {
        if openingProps?.isEmpty ?? false { openingProps = nil }
        if wallThickness?.isEmpty ?? false { wallThickness = nil }
    }
}

extension WallFace {
    func gap(to p: SIMD3<Float>) -> Float { abs(simd_dot(p - origin, outward)) }

    func holds(_ o: SurfaceData) -> Bool {
        let s = simd_dot(o.center - origin, along)
        return abs(simd_dot(o.axisX, along)) > 0.9 && s > 0 && s < length && gap(to: o.center) < 0.6
    }

    /// Distance jusqu'à `f` si c'est l'autre face du même mur, vue depuis la pièce voisine.
    func distance(toBack f: WallFace) -> Float? {
        guard simd_dot(outward, f.outward) < -0.9 else { return nil }
        let d = simd_dot(f.origin - origin, outward)
        guard d > -0.06, d < 1.3 else { return nil }
        let a = simd_dot(f.origin - origin, along), b = a + simd_dot(f.along, along) * f.length
        return min(length, max(a, b)) - max(0, min(a, b)) > 0.3 ? max(0, d) : nil
    }
}

extension FoundNiche {
    /// Porte ou fenêtre du projet qui se trouve à cet endroit.
    func opening(in rooms: [RoomData]) -> UUID? {
        let p = wall.point(s + w / 2, b + h / 2)
        let all = rooms.flatMap { $0.doors + $0.windows + $0.openings }
        guard let best = all.min(by: { simd_distance($0.center, p) < simd_distance($1.center, p) }), simd_distance(best.center, p) < 0.3 else { return nil }
        return best.id
    }
}
