import SwiftUI
import RealityKit

// Contour blanc d'une niche, dessiné dans la vue caméra.

struct OutlineSegment: Equatable {
    var a: SIMD3<Float>
    var b: SIMD3<Float>
    /// Épaisseur en mètres
    var width: Float = 0.007
}

enum NicheShape {
    /// Tracé pendant la mesure en 4 points, selon les points déjà posés et le point visé.
    static func segments(points: [SIMD3<Float>], target: SIMD3<Float>?) -> [OutlineSegment] {
        let p = points + (points.count < 4 ? [target].compactMap { $0 } : [])
        guard p.count >= 2 else { return [] }
        // Du coin du mur au bas de la niche : le long du sol, puis à la verticale.
        let foot = SIMD3(p[1].x, p[0].y, p[1].z)
        var out = [OutlineSegment(a: p[0], b: foot, width: 0.004), OutlineSegment(a: foot, b: p[1], width: 0.004)]
        guard p.count >= 3 else { return out }
        let B = p[1], C = p[2]
        let front = [B, SIMD3(C.x, B.y, C.z), C, SIMD3(B.x, C.y, B.z)]
        out += loop(front)
        guard p.count >= 4 else { return out }
        let run = SIMD3(C.x - B.x, 0, C.z - B.z)
        guard simd_length(run) > 0.03 else { return out }
        let u = simd_normalize(run)
        let n = SIMD3(-u.z, 0, u.x)
        // Même calcul de profondeur que NicheMeasure.
        let depth = simd_dot(p[3] - p[0], n)
        if abs(depth) > 0.02 { out += box(front, front.map { $0 + n * depth }) }
        return out
    }

    static func segments(_ niche: FoundNiche) -> [OutlineSegment] {
        let front = niche.corners(depth: 0)
        return loop(front, width: 0.01) + box(front, niche.corners(depth: niche.d))
    }

    static func loop(_ c: [SIMD3<Float>], width: Float = 0.007) -> [OutlineSegment] {
        c.indices.map { OutlineSegment(a: c[$0], b: c[($0 + 1) % c.count], width: width) }
    }

    /// Fond de la niche et arêtes qui le relient à l'ouverture.
    private static func box(_ front: [SIMD3<Float>], _ back: [SIMD3<Float>]) -> [OutlineSegment] {
        loop(back, width: 0.004) + zip(front, back).map { OutlineSegment(a: $0, b: $1, width: 0.004) }
    }
}

/// Traits et zones colorées placés dans le repère du monde.
final class NicheOutline {
    let anchor = AnchorEntity(world: .zero)
    private var lines: [Entity] = []
    private var shown: [OutlineSegment] = []
    private var tiles: ModelEntity?

    func show(_ segments: [OutlineSegment]) {
        guard segments != shown else { return }
        shown = segments
        while lines.count < segments.count {
            let line = Self.makeLine()
            anchor.addChild(line)
            lines.append(line)
        }
        for (i, line) in lines.enumerated() {
            guard i < segments.count else { line.isEnabled = false; continue }
            let s = segments[i]
            let length = simd_distance(s.a, s.b)
            line.isEnabled = length > 0.005
            guard line.isEnabled else { continue }
            var direction = (s.b - s.a) / length
            if direction.z < 0 { direction = -direction } // évite la rotation indéfinie à 180°
            line.position = (s.a + s.b) / 2
            line.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: direction)
            // Les bouts se recouvrent pour des angles pleins.
            line.scale = SIMD3(s.width, s.width, length + s.width)
        }
    }

    /// Colore les zones en retrait déjà vues.
    func show(tiles quads: [[SIMD3<Float>]]) {
        guard !quads.isEmpty else { tiles?.isEnabled = false; return }
        var d = MeshDescriptor(name: "creux")
        d.positions = MeshBuffer(quads.flatMap { $0 })
        // Deux faces, visibles des deux côtés.
        d.primitives = .triangles((0..<UInt32(quads.count)).flatMap { q -> [UInt32] in
            let i = q * 4
            return [i, i + 1, i + 2, i, i + 2, i + 3, i, i + 2, i + 1, i, i + 3, i + 2]
        })
        guard let mesh = try? MeshResource.generate(from: [d]) else { return }
        if let tiles {
            tiles.model?.mesh = mesh
            tiles.isEnabled = true
        } else {
            var material = UnlitMaterial(color: UIColor(Theme.sun))
            material.blending = .transparent(opacity: 0.4)
            let entity = ModelEntity(mesh: mesh, materials: [material])
            anchor.addChild(entity)
            tiles = entity
        }
    }

    func clear() { show([]); show(tiles: []) }

    /// Trait blanc avec un liseré sombre, lisible sur un mur blanc.
    private static func makeLine() -> Entity {
        let root = Entity()
        root.addChild(ModelEntity(mesh: .generateBox(size: 1), materials: [UnlitMaterial(color: .white)]))
        if let rim = rimMesh {
            let entity = ModelEntity(mesh: rim, materials: [UnlitMaterial(color: UIColor(Theme.skyInk))])
            entity.scale = SIMD3(1.7, 1.7, 1)
            root.addChild(entity)
        }
        return root
    }

    /// Cube retourné : seules ses faces arrière se voient, il déborde donc autour du trait sans le cacher.
    private static let rimMesh: MeshResource? = {
        var d = MeshDescriptor(name: "lisere")
        d.positions = MeshBuffer((0..<8).map { i in
            SIMD3<Float>(i & 1 == 0 ? -0.5 : 0.5, i & 2 == 0 ? -0.5 : 0.5, i & 4 == 0 ? -0.5 : 0.5)
        })
        d.primitives = .triangles([0, 1, 3, 0, 3, 2, 4, 7, 5, 4, 6, 7, 0, 5, 1, 0, 4, 5,
                                   2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 7, 3, 1, 5, 7])
        return try? MeshResource.generate(from: [d])
    }()
}

/// Consigne affichée pendant le passage « détails ».
struct NicheScanCoach: View {
    let niches: [FoundNiche]
    let hasTiles: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: niches.isEmpty ? "viewfinder" : "checkmark.circle.fill")
                .foregroundStyle(niches.isEmpty ? Theme.sunDeep : Theme.leaf)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.subheadline.weight(.bold))
                Text(detail).font(.subheadline)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.94), in: RoundedRectangle(cornerRadius: 20))
        .foregroundStyle(Theme.bark)
        .padding(.horizontal)
    }

    private var title: String {
        if niches.count > 1 { return "\(niches.count) niches repérées" }
        if let n = niches.first { return "Niche repérée : environ \(cm(n.w)) × \(cm(n.h)) cm, profondeur \(cm(n.d)) cm" }
        return hasTiles ? "Un creux apparaît, continuez à le balayer" : "Balayez lentement la niche, à 1 m environ"
    }

    private var detail: String {
        niches.isEmpty
            ? "Les creux pris en compte se colorent, puis un contour blanc entoure la niche. Passez aussi le long des corniches."
            : "Si le contour ne couvre pas toute la niche, continuez à la balayer. Pour des cotes précises, « Mesurer une niche » se trouve dans la fiche du projet."
    }

    private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }
}
