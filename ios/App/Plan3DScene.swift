import SceneKit
import SwiftUI

/// Maquette 3D du logement, construite à partir des mêmes données que le plan 2D : ce qui est affiché est
/// exactement ce que l'app a compris du scan (murs percés de leurs ouvertures, niches, meubles repérés).
final class Plan3DModel: NSObject, SCNSceneRendererDelegate {
    /// Cotes affichées quand on touche un élément.
    struct Info: Equatable { let title: String; let detail: String }

    private(set) var stage: OrbitStage!
    private var infos: [String: Info] = [:]
    private let scene = SCNScene()
    private let furniture = SCNNode()
    private var lidar: SCNNode?
    private var walls: [Wall] = []
    private var labels: [RoomLabel] = []

    // Partagés avec le fil de rendu
    private let lock = NSLock()
    private var viewSize = CGSize(width: 390, height: 600)
    private var opensNearWalls = true

    private final class Wall {
        let node = SCNNode()
        let point: SIMD3<Float>
        let outward: SIMD3<Float>
        var faded = false
        init(point: SIMD3<Float>, outward: SIMD3<Float>) { self.point = point; self.outward = outward }
    }

    private struct RoomLabel { let node: SCNNode; let size: CGSize; let area: Float }

    /// nil si le projet n'a aucun mur ni sol.
    init?(rooms: [RoomData], niches: [NicheData], reveals: [String: OpeningProps] = [:], thickness: [String: Float] = [:]) {
        super.init()
        let frames = rooms.enumerated().flatMap { i, r in
            r.walls.compactMap { w -> WallFrame? in
                var f = WallFrame(w, room: r, index: i)
                if let t = thickness[w.id.uuidString] { f?.thickness = max(t, WallFrame.thin) }
                return f
            }
        }
        var openings: [PlanOpening] = []
        for (i, r) in rooms.enumerated() {
            openings += r.doors.map { PlanOpening($0, .door, i) }
            openings += r.windows.map { PlanOpening($0, .window, i) }
            openings += r.openings.map { PlanOpening($0, .passage, i) }
        }
        for i in openings.indices { openings[i].reveal = reveals[openings[i].surface.id.uuidString]?.reveal ?? 0 }
        guard !frames.isEmpty else { return nil }

        for (i, room) in rooms.enumerated() { addFloor(room, index: i) }
        var placed = Set<UUID>()
        for f in frames {
            let cuts = openings.filter { f.holds($0) }
            placed.formUnion(cuts.map(\.surface.id))
            addWall(f, all: frames, cuts: cuts, niches: niches.filter { $0.wallId == f.id }, room: rooms[f.room])
        }
        // Une ouverture sans mur reconnu reste visible : c'est justement ce qu'on veut pouvoir repérer.
        for o in openings where !placed.contains(o.surface.id) {
            if let f = WallFrame(o.surface, room: rooms[o.room], index: o.room) {
                scene.rootNode.addChildNode(openingNode(o, on: f, from: 0, to: f.length))
            }
        }
        for o in rooms.flatMap(\.objects) { addObject(o) }
        scene.rootNode.addChildNode(furniture)
        addLights()

        var corners: [SIMD3<Float>] = []
        var lo = SIMD3<Float>(repeating: .greatestFiniteMagnitude), hi = -lo
        for f in frames {
            for o in [0, f.thickness] {
                corners += [f.at(0, f.bottom, o), f.at(f.length, f.bottom, o), f.at(0, f.top(at: 0.001), o), f.at(f.length, f.top(at: f.length - 0.001), o)]
            }
        }
        for p in corners { lo = simd_min(lo, p); hi = simd_max(hi, p) }
        // Vues de trois quarts par rapport aux murs. Le bas du plan 2D reste devant, pour s'y retrouver.
        let axis = frames.max { $0.length < $1.length }?.along ?? SIMD3(1, 0, 0)
        let heading = atan2(axis.z, axis.x)
        var directions: [SIMD3<Float>] = []
        for quarter in 0..<4 {
            for turn in [Float(-0.45), 0.45] {
                let a: Float = heading + Float(quarter) * Float.pi / 2 + turn
                let d = SIMD3<Float>(cos(a), 1.5, sin(a))
                if d.z > 0.25 { directions.append(d) }
            }
        }
        stage = OrbitStage(scene: scene, min: lo, max: hi, directions: directions, points: corners,
                           pitchRange: 0.08...1.5)
        refresh(camera: stage.camera)
    }

    // MARK: Réglages de la vue

    func resize(_ size: CGSize) { lock.withLock { viewSize = size } }

    func showFurniture(_ on: Bool) { furniture.isHidden = !on }

    /// Rend transparents les murs situés entre la caméra et l'intérieur.
    func openNearWalls(_ on: Bool, camera: SCNNode?) {
        lock.withLock { opensNearWalls = on }
        refresh(camera: camera ?? stage.camera)
    }

    func showLidar(_ node: SCNNode?) {
        lidar?.removeFromParentNode()
        lidar = node
        if let node { scene.rootNode.addChildNode(node) }
    }

    // MARK: Sélection

    private var selected: (SCNGeometry, [SCNMaterial])?

    /// Élément touché, mis en couleur. Un mur transparent laisse passer le doigt.
    func select(in view: SCNView, at point: CGPoint) -> Info? {
        clearSelection()
        let faded = lock.withLock { Set(walls.filter(\.faded).map { ObjectIdentifier($0.node) }) }
        let hits = view.hitTest(point, options: [.searchMode: SCNHitTestSearchMode.all.rawValue, .ignoreHiddenNodes: true])
        for hit in hits {
            guard let name = hit.node.name, let info = infos[name], let geometry = hit.node.geometry else { continue }
            if sequence(first: hit.node, next: \.parent).contains(where: { faded.contains(ObjectIdentifier($0)) }) { continue }
            selected = (geometry, geometry.materials)
            geometry.materials = geometry.materials.map { m in
                let c = m.copy() as! SCNMaterial
                c.diffuse.contents = UIColor(Theme.sky)
                return c
            }
            return info
        }
        return nil
    }

    func clearSelection() {
        if let (geometry, materials) = selected { geometry.materials = materials }
        selected = nil
    }

    // MARK: Mise à jour à chaque image

    func renderer(_ renderer: SCNSceneRenderer, updateAtTime time: TimeInterval) {
        if let camera = renderer.pointOfView { refresh(camera: camera) }
    }

    private func refresh(camera: SCNNode) {
        lock.withLock {
            let node = camera.presentation
            let eye = node.simdWorldPosition
            for w in walls {
                let fade = opensNearWalls && simd_dot(eye - w.point, w.outward) > 0
                guard fade != w.faded else { continue }
                w.faded = fade
                // Dessiné en dernier une fois transparent, sinon il masquerait ce qui est derrière lui.
                for n in w.node.childNodes { n.renderingOrder = fade ? 20 : 0 }
                w.node.removeAllActions()
                w.node.runAction(.fadeOpacity(to: fade ? 0.07 : 1, duration: 0.2))
            }
            guard let lens = camera.camera, viewSize.width > 0, viewSize.height > 0 else { return }
            // Noms des pièces : taille constante à l'écran, sans chevauchement (les grandes pièces d'abord).
            let slope = tan(Float(lens.fieldOfView) * .pi / 360)
            let side = Float(lens.projectionDirection == .horizontal ? viewSize.width : viewSize.height)
            var taken: [CGRect] = []
            for l in labels {
                let v = l.node.simdWorldPosition - eye
                let depth = simd_dot(v, node.simdWorldFront)
                guard depth > 0.1 else { l.node.isHidden = true; continue }
                let metersPerPoint = 2 * depth * slope / side
                let x = CGFloat(simd_dot(v, node.simdWorldRight) / metersPerPoint), y = CGFloat(simd_dot(v, node.simdWorldUp) / metersPerPoint)
                let r = CGRect(x: x - l.size.width / 2, y: y - l.size.height / 2, width: l.size.width, height: l.size.height)
                let free = !taken.contains { $0.insetBy(dx: -3, dy: -3).intersects(r) }
                l.node.isHidden = !free
                l.node.simdScale = SIMD3(repeating: metersPerPoint)
                if free { taken.append(r) }
            }
        }
    }

    // MARK: Construction

    private func addLights() {
        func light(_ type: SCNLight.LightType, _ intensity: CGFloat, from p: SCNVector3 = SCNVector3(0, 1, 0)) {
            let n = SCNNode()
            n.light = SCNLight()
            n.light?.type = type
            n.light?.intensity = intensity
            n.position = p
            if type == .directional { n.look(at: SCNVector3Zero) }
            scene.rootNode.addChildNode(n)
        }
        light(.ambient, 520)
        light(.directional, 420, from: SCNVector3(3, 6, 4.5))
        light(.directional, 160, from: SCNVector3(-5, 3, -2))
    }

    private func addFloor(_ room: RoomData, index: Int) {
        let m = room.metrics
        for (k, f) in room.floors.enumerated() {
            guard let poly = f.polygon?.filter({ $0.count == 3 }), poly.count >= 3 else { continue }
            let path = UIBezierPath()
            path.move(to: CGPoint(x: CGFloat(poly[0][0]), y: CGFloat(-poly[0][2])))
            for c in poly.dropFirst() { path.addLine(to: CGPoint(x: CGFloat(c[0]), y: CGFloat(-c[2]))) }
            path.close()
            let thickness: CGFloat = 0.04
            let shape = SCNShape(path: path, extrusionDepth: thickness)
            shape.materials = [Paint.floors[index % Paint.floors.count]]
            let y = poly.reduce(0) { $0 + $1[1] } / Float(poly.count)
            let node = SCNNode(geometry: shape)
            node.eulerAngles.x = -.pi / 2
            node.position.y = y - Float(thickness) / 2
            node.name = "sol-\(room.id.uuidString)-\(k)"
            infos[node.name!] = Info(title: room.name, detail: [m.floorArea.map { fmt($0, "m²", digits: 1) + " au sol" }, m.height > 0 ? "hauteur " + fmt(m.height, "m") : nil]
                .compactMap { $0 }.joined(separator: " · "))
            scene.rootNode.addChildNode(node)
            if k == 0 {
                let c = PlanGeometry.innerPoint(poly.map { SIMD2($0[0], $0[2]) })
                addLabel(room.name, at: SIMD3(c.x, y + 0.05, c.y), area: m.floorArea ?? 0)
            }
        }
    }

    private func addLabel(_ text: String, at p: SIMD3<Float>, area: Float) {
        let attributes: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 12, weight: .bold), .foregroundColor: UIColor(Theme.skyInk)]
        let t = (text as NSString).size(withAttributes: attributes)
        let size = CGSize(width: ceil(t.width) + 14, height: ceil(t.height) + 6)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 4
        format.opaque = false
        let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            UIColor.white.withAlphaComponent(0.88).setFill()
            UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: size.height / 2).fill()
            (text as NSString).draw(at: CGPoint(x: 7, y: 3), withAttributes: attributes)
        }
        let m = SCNMaterial()
        m.lightingModel = .constant
        m.diffuse.contents = image
        m.diffuse.mipFilter = .linear
        m.readsFromDepthBuffer = false
        m.writesToDepthBuffer = false
        let plane = SCNPlane(width: size.width, height: size.height)
        plane.materials = [m]
        let node = SCNNode(geometry: plane)
        node.simdPosition = p
        node.renderingOrder = 100
        node.constraints = [SCNBillboardConstraint()]
        scene.rootNode.addChildNode(node)
        labels.append(RoomLabel(node: node, size: size, area: area))
        labels.sort { $0.area > $1.area }
    }

    private func addWall(_ f: WallFrame, all: [WallFrame], cuts: [PlanOpening], niches: [NicheData], room: RoomData) {
        let wall = Wall(point: f.at(f.length / 2, f.bottom, 0), outward: f.outward)
        var holes: [PlanGeometry.Hole] = []
        for o in cuts {
            let r = f.span(of: o)
            holes.append(.init(s0: r.0, s1: r.1, y0: o.y0, y1: o.y1))
            wall.node.addChildNode(openingNode(o, on: f, from: r.0, to: r.1))
        }
        for n in niches {
            let s0 = max(0.01, n.s - n.w / 2), s1 = min(f.length - 0.01, n.s + n.w / 2)
            guard s1 - s0 > 0.02, n.h > 0.02 else { continue }
            let y0 = f.bottom + n.b, y1 = y0 + n.h, d = max(n.d, 0.02)
            holes.append(.init(s0: s0, s1: s1, y0: y0, y1: y1))
            var mesh = PlanMesh()
            mesh.recess(f, s0, s1, y0, y1, depth: d)
            let node = mesh.node([Paint.niche])
            node.name = n.id.uuidString
            infos[n.id.uuidString] = Info(title: n.label ?? "Niche", detail: "\(cm(n.w)) × \(cm(n.h)) cm · profondeur \(cm(n.d)) cm · à \(cm(n.b)) cm du sol")
            wall.node.addChildNode(node)
        }
        let ends = f.cornerExtensions(among: all)
        var body = PlanMesh(), trace = PlanMesh()
        PlanGeometry.wall(f, from: -ends.0, to: f.length + ends.1, holes: holes, body: &body, trace: &trace)
        let node = body.node([Paint.wall, Paint.cut])
        node.name = f.id.uuidString
        infos[f.id.uuidString] = Info(title: "Mur · \(room.name)", detail: "\(fmt(f.length, "m")) × \(fmt(f.top - f.bottom, "m")) de haut")
        wall.node.addChildNode(node)
        scene.rootNode.addChildNode(wall.node)
        // Trace au sol, toujours visible : le contour reste lisible quand le mur est transparent.
        scene.rootNode.addChildNode(trace.node([Paint.cut, Paint.threshold]))
        walls.append(wall)
    }

    private func openingNode(_ o: PlanOpening, on f: WallFrame, from s0: Float, to s1: Float) -> SCNNode {
        let t = WallFrame.thin, bar: Float = 0.045
        var mesh = PlanMesh()
        // Mur épais : l'encadrement recule au fond de l'embrasure.
        let back = o.reveal > 0 ? o.reveal : max(0, (f.thickness - t) / 2)
        // Cloison commune à deux pièces, dessinée mince : les joues relient le mur au cadre.
        if back + t > f.thickness + 0.01 { mesh.cheeks(f, s0, s1, o.y0, o.y1, depth: back + t, 2) }
        // Encadrement
        mesh.box(f, s0, s0 + bar, o.y0, o.y1, back - 0.012, back + t + 0.012, 0)
        mesh.box(f, s1 - bar, s1, o.y0, o.y1, back - 0.012, back + t + 0.012, 0)
        mesh.box(f, s0 + bar, s1 - bar, o.y1 - bar, o.y1, back - 0.012, back + t + 0.012, 0)
        if o.kind == .window { mesh.box(f, s0 + bar, s1 - bar, o.y0, o.y0 + bar, back - 0.012, back + t + 0.012, 0) }
        // Panneau de porte ou vitrage
        switch o.kind {
        case .door: mesh.box(f, s0 + bar, s1 - bar, o.y0, o.y1 - bar, back + t / 2 - 0.018, back + t / 2 + 0.018, 1)
        case .window: mesh.box(f, s0 + bar, s1 - bar, o.y0 + bar, o.y1 - bar, back + t / 2 - 0.006, back + t / 2 + 0.006, 1)
        case .passage: break
        }
        let node = mesh.node([o.kind.frame, o.kind.panel, Paint.niche])
        node.name = o.surface.id.uuidString
        var detail = "\(cm(o.surface.width)) × \(cm(o.surface.height)) cm"
        if o.kind == .window { detail += " · allège \(cm(max(0, o.y0 - f.bottom))) cm" }
        if o.reveal > 0 { detail += " · en retrait de \(cm(o.reveal)) cm" }
        infos[node.name!] = Info(title: o.kind.label, detail: detail)
        return node
    }

    private func addObject(_ o: ObjectData) {
        // Un peu plus petit que le relevé, pour ne pas scintiller contre les murs.
        func side(_ v: Float) -> CGFloat { CGFloat(max(v - 0.01, 0.01)) }
        let box = SCNBox(width: side(o.width), height: side(o.height), length: side(o.depth), chamferRadius: 0.01)
        box.materials = [Paint.object]
        let node = SCNNode(geometry: box)
        node.simdTransform = simd_float4x4(flat: o.transform)
        node.name = o.id.uuidString
        infos[o.id.uuidString] = Info(title: frenchObject(o.category), detail: "\(cm(o.width)) × \(cm(o.depth)) cm · hauteur \(cm(o.height)) cm")
        furniture.addChildNode(node)
    }

    private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }

    private func frenchObject(_ c: String) -> String {
        ["storage": "Rangement", "refrigerator": "Réfrigérateur", "stove": "Plaque de cuisson", "bed": "Lit", "sink": "Évier ou lavabo",
         "washerDryer": "Lave-linge ou sèche-linge", "toilet": "WC", "bathtub": "Baignoire", "oven": "Four", "dishwasher": "Lave-vaisselle",
         "table": "Table", "sofa": "Canapé", "chair": "Chaise", "fireplace": "Cheminée", "television": "Télévision", "stairs": "Escalier"][c] ?? "Meuble"
    }
}

/// Couleurs de la maquette, les mêmes repères que la légende du plan 2D.
private enum Paint {
    static func matte(_ c: UIColor, alpha: CGFloat = 1) -> SCNMaterial {
        let m = SCNMaterial()
        m.lightingModel = .lambert
        m.diffuse.contents = c
        m.transparency = alpha
        return m
    }
    static let wall = matte(UIColor(white: 0.97, alpha: 1))
    static let cut = matte(UIColor(red: 0.17, green: 0.29, blue: 0.32, alpha: 1))
    static let threshold = matte(UIColor(red: 0.85, green: 0.86, blue: 0.84, alpha: 1))
    static let niche = matte(UIColor(red: 0.93, green: 0.78, blue: 0.55, alpha: 1))
    static let object = matte(UIColor(red: 0.90, green: 0.72, blue: 0.55, alpha: 1))
    static let floors = [UIColor(red: 0.80, green: 0.89, blue: 0.91, alpha: 1), UIColor(red: 0.88, green: 0.90, blue: 0.86, alpha: 1),
                         UIColor(red: 0.90, green: 0.87, blue: 0.82, alpha: 1), UIColor(red: 0.84, green: 0.87, blue: 0.93, alpha: 1)].map { matte($0) }
    static let doorFrame = matte(UIColor(red: 0.80, green: 0.44, blue: 0.14, alpha: 1))
    static let door = matte(UIColor(red: 0.95, green: 0.64, blue: 0.32, alpha: 1))
    static let windowFrame = matte(UIColor(red: 0.10, green: 0.55, blue: 0.68, alpha: 1))
    static let glass = matte(UIColor(red: 0.45, green: 0.82, blue: 0.92, alpha: 1), alpha: 0.45)
    static let passage = matte(UIColor(red: 0.25, green: 0.66, blue: 0.38, alpha: 1))
}

private struct PlanOpening {
    enum Kind {
        case door, window, passage
        var label: String { self == .door ? "Porte" : self == .window ? "Fenêtre" : "Passage" }
        var frame: SCNMaterial { self == .door ? Paint.doorFrame : self == .window ? Paint.windowFrame : Paint.passage }
        var panel: SCNMaterial { self == .door ? Paint.door : Paint.glass }
    }
    let surface: SurfaceData
    let kind: Kind
    let room: Int
    /// Retrait du cadre dans un mur épais (m)
    var reveal: Float = 0
    var y0: Float { surface.center.y - surface.height / 2 }
    var y1: Float { surface.center.y + surface.height / 2 }
    init(_ s: SurfaceData, _ k: Kind, _ r: Int) { surface = s; kind = k; room = r }
}

/// Repère d'un mur : s le long du mur, y la hauteur, o la distance à la face intérieure, vers l'extérieur.
private struct WallFrame {
    /// Le scan ne donne que la face intérieure : épaisseur conventionnelle, ajoutée vers l'extérieur.
    /// Mur ordinaire, volontairement mince à l'écran
    static let thin: Float = 0.06
    var thickness: Float = WallFrame.thin

    let id: UUID
    let room: Int
    let start: SIMD3<Float>
    let along: SIMD3<Float>
    let outward: SIMD3<Float>
    let length: Float
    let bottom: Float
    let top: Float
    /// Contour (s, y) du mur s'il n'est pas rectangulaire (sous pente)
    let outline: [SIMD2<Float>]
    private let parents: Set<UUID>

    init?(_ w: SurfaceData, room r: RoomData, index: Int) {
        guard w.width > 0.02, w.height > 0.02 else { return nil }
        var u = w.axisX
        u.y = 0
        guard simd_length(u) > 0.5 else { return nil }
        u = simd_normalize(u)
        let c = w.center
        id = w.id
        room = index
        along = u
        length = w.width
        start = SIMD3(c.x, 0, c.z) - u * (w.width / 2)
        bottom = c.y - w.height / 2
        top = c.y + w.height / 2
        parents = Set(r.walls.map(\.id))

        // Côté extérieur : celui qui n'est pas dans le sol de la pièce, sinon à l'opposé du centre des murs.
        let n = SIMD3<Float>(-u.z, 0, u.x)
        let floor: [[SIMD2<Float>]] = r.floors.compactMap { f in
            let p = (f.polygon ?? []).filter { $0.count == 3 }.map { SIMD2<Float>($0[0], $0[2]) }
            return p.count >= 3 ? p : nil
        }
        func inside(_ d: Float) -> Bool {
            let p = SIMD2(c.x + n.x * d, c.z + n.z * d)
            return floor.contains { PlanGeometry.contains($0, p) }
        }
        if inside(0.12) != inside(-0.12) {
            outward = inside(0.12) ? -n : n
        } else {
            let m = r.walls.reduce(SIMD3<Float>()) { $0 + $1.center } / Float(max(r.walls.count, 1))
            outward = simd_dot(m - c, n) > 0 ? -n : n
        }

        let origin = start
        let poly: [SIMD2<Float>] = (w.polygon ?? []).filter { $0.count == 3 }.map { c in
            SIMD2<Float>(simd_dot(SIMD3<Float>(c[0], 0, c[2]) - origin, u), c[1])
        }
        let wide = (poly.map(\.x).max() ?? 0) - (poly.map(\.x).min() ?? 0)
        outline = poly.count >= 3 && abs(wide - w.width) < 0.1 ? poly : []
    }

    func at(_ s: Float, _ y: Float, _ o: Float) -> SIMD3<Float> {
        var p = start + along * s + outward * o
        p.y = y
        return p
    }

    /// Hauteur du haut du mur en s (rampant compris).
    func top(at s: Float) -> Float {
        var y: Float?
        for i in outline.indices {
            let a = outline[i], b = outline[(i + 1) % outline.count]
            guard abs(b.x - a.x) > 1e-4, s >= min(a.x, b.x), s <= max(a.x, b.x) else { continue }
            let v = a.y + (b.y - a.y) * (s - a.x) / (b.x - a.x)
            y = max(y ?? v, v)
        }
        return min(y ?? top, top + 0.01)
    }

    private func position(of o: PlanOpening) -> (s: Float, out: Float) {
        let v = o.surface.center - start
        return (simd_dot(SIMD3(v.x, 0, v.z), along), simd_dot(v, outward))
    }

    func span(of o: PlanOpening) -> (Float, Float) {
        let s = position(of: o).s
        return (max(0.005, s - o.surface.width / 2), min(length - 0.005, s + o.surface.width / 2))
    }

    /// L'ouverture perce-t-elle ce mur ? Une porte entre deux pièces perce aussi le mur de la pièce voisine.
    func holds(_ o: PlanOpening) -> Bool {
        guard abs(simd_dot(o.surface.axisX, along)) > 0.96, o.y1 > bottom + 0.1, o.y0 < top - 0.1 else { return false }
        let (_, out) = position(of: o)
        let (s0, s1) = span(of: o)
        guard s1 - s0 > o.surface.width * 0.5 else { return false }
        if o.room == room {
            if let parent = o.surface.parentId, parents.contains(parent) { return parent == id }
            return abs(out) < 0.3
        }
        return out > -0.05 && out < 0.3
    }

    /// Prolonge le mur aux angles sortants pour fermer le coin extérieur.
    func cornerExtensions(among all: [WallFrame]) -> (Float, Float) {
        func extend(_ corner: SIMD3<Float>) -> Float {
            for w in all where w.room == room && w.id != id {
                for (end, dir) in [(w.at(0, 0, 0), w.along), (w.at(w.length, 0, 0), -w.along)]
                where simd_distance(end, corner) < 0.12 && simd_dot(dir, outward) < -0.3 { return w.thickness }
            }
            return 0
        }
        return (extend(at(0, 0, 0)), extend(at(length, 0, 0)))
    }
}

/// Triangles rangés par matériau, avec des normales franches.
private struct PlanMesh {
    private var points: [SCNVector3] = []
    private var normals: [SCNVector3] = []
    private var faces: [Int: [Int32]] = [:]

    mutating func quad(_ a: SIMD3<Float>, _ b: SIMD3<Float>, _ c: SIMD3<Float>, _ d: SIMD3<Float>, facing n: SIMD3<Float>, _ material: Int) {
        var cross = simd_cross(b - a, c - a)
        if simd_length_squared(cross) < 1e-12 { cross = simd_cross(c - a, d - a) }
        guard simd_length_squared(cross) > 1e-12 else { return }
        let ordered = simd_dot(cross, n) >= 0 ? [a, b, c, d] : [d, c, b, a]
        let normal = simd_normalize(simd_dot(cross, n) >= 0 ? cross : -cross)
        let i = Int32(points.count)
        points += ordered.map { SCNVector3($0) }
        normals += Array(repeating: SCNVector3(normal), count: 4)
        faces[material, default: []] += [i, i + 1, i + 2, i, i + 2, i + 3]
    }

    mutating func box(_ f: WallFrame, _ s0: Float, _ s1: Float, _ y0: Float, _ y1: Float, _ o0: Float, _ o1: Float, _ m: Int) {
        guard s1 > s0, y1 > y0 else { return }
        let up = SIMD3<Float>(0, 1, 0)
        quad(f.at(s0, y0, o0), f.at(s1, y0, o0), f.at(s1, y1, o0), f.at(s0, y1, o0), facing: -f.outward, m)
        quad(f.at(s0, y0, o1), f.at(s1, y0, o1), f.at(s1, y1, o1), f.at(s0, y1, o1), facing: f.outward, m)
        quad(f.at(s0, y0, o0), f.at(s0, y0, o1), f.at(s0, y1, o1), f.at(s0, y1, o0), facing: -f.along, m)
        quad(f.at(s1, y0, o0), f.at(s1, y0, o1), f.at(s1, y1, o1), f.at(s1, y1, o0), facing: f.along, m)
        quad(f.at(s0, y1, o0), f.at(s1, y1, o0), f.at(s1, y1, o1), f.at(s0, y1, o1), facing: up, m)
        quad(f.at(s0, y0, o0), f.at(s1, y0, o0), f.at(s1, y0, o1), f.at(s0, y0, o1), facing: -up, m)
    }

    /// Niche : fond et quatre côtés, visibles depuis la pièce, et l'arrière du volume.
    mutating func recess(_ f: WallFrame, _ s0: Float, _ s1: Float, _ y0: Float, _ y1: Float, depth d: Float) {
        quad(f.at(s0, y0, d), f.at(s1, y0, d), f.at(s1, y1, d), f.at(s0, y1, d), facing: -f.outward, 0)
        cheeks(f, s0, s1, y0, y1, depth: d, 0)
        quad(f.at(s0, y0, d + 0.005), f.at(s1, y0, d + 0.005), f.at(s1, y1, d + 0.005), f.at(s0, y1, d + 0.005), facing: f.outward, 0)
    }

    /// Les quatre côtés d'un renfoncement, vus des deux faces.
    mutating func cheeks(_ f: WallFrame, _ s0: Float, _ s1: Float, _ y0: Float, _ y1: Float, depth d: Float, _ m: Int) {
        let up = SIMD3<Float>(0, 1, 0)
        for side in [Float(1), -1] {
            quad(f.at(s0, y0, 0), f.at(s0, y0, d), f.at(s0, y1, d), f.at(s0, y1, 0), facing: f.along * side, m)
            quad(f.at(s1, y0, 0), f.at(s1, y0, d), f.at(s1, y1, d), f.at(s1, y1, 0), facing: f.along * side, m)
            quad(f.at(s0, y0, 0), f.at(s1, y0, 0), f.at(s1, y0, d), f.at(s0, y0, d), facing: up * side, m)
            quad(f.at(s0, y1, 0), f.at(s1, y1, 0), f.at(s1, y1, d), f.at(s0, y1, d), facing: up * side, m)
        }
    }

    func node(_ materials: [SCNMaterial]) -> SCNNode {
        let used = faces.keys.sorted()
        let g = SCNGeometry(sources: [SCNGeometrySource(vertices: points), SCNGeometrySource(normals: normals)],
                            elements: used.map { SCNGeometryElement(indices: faces[$0]!, primitiveType: .triangles) })
        g.materials = used.map { materials[$0] }
        return SCNNode(geometry: g)
    }
}

private enum PlanGeometry {
    struct Hole { let s0: Float, s1: Float, y0: Float, y1: Float }
    /// Partie pleine d'une tranche de mur, le haut pouvant être en pente.
    private struct Solid { let y0: Float, top0: Float, top1: Float, isTop: Bool }

    /// Découpe le mur en tranches verticales entre les ouvertures et les cassures du rampant.
    static func wall(_ f: WallFrame, from start: Float, to end: Float, holes: [Hole], body: inout PlanMesh, trace: inout PlanMesh) {
        let t = f.thickness, up = SIMD3<Float>(0, 1, 0)
        var stops: [Float] = [start, end]
        stops += holes.flatMap { [$0.s0, $0.s1] }
        stops += f.outline.map(\.x)
        stops = stops.filter { $0 >= start && $0 <= end }.sorted()
        stops = stops.reduce(into: []) { kept, s in
            if let last = kept.last, s - last < 0.002 { return }
            kept.append(s)
        }
        var previous: [Solid] = []
        for i in 0..<max(0, stops.count - 1) {
            let s0 = stops[i], s1 = stops[i + 1], mid = (s0 + s1) / 2
            func top(_ s: Float) -> Float { f.top(at: min(max(s, 0.001), f.length - 0.001)) }
            let t0 = top(s0 + 0.001), t1 = top(s1 - 0.001)
            var solids: [Solid] = []
            var y = f.bottom
            for h in holes.filter({ $0.s0 < mid && $0.s1 > mid }).sorted(by: { $0.y0 < $1.y0 }) {
                if h.y0 > y + 0.05 { solids.append(Solid(y0: y, top0: min(h.y0, t0), top1: min(h.y0, t1), isTop: false)) }
                y = max(y, h.y1)
            }
            if y < max(t0, t1) - 0.02 { solids.append(Solid(y0: y, top0: max(t0, y), top1: max(t1, y), isTop: true)) }

            for p in solids {
                body.quad(f.at(s0, p.y0, 0), f.at(s1, p.y0, 0), f.at(s1, p.top1, 0), f.at(s0, p.top0, 0), facing: -f.outward, 0)
                body.quad(f.at(s0, p.y0, t), f.at(s1, p.y0, t), f.at(s1, p.top1, t), f.at(s0, p.top0, t), facing: f.outward, 0)
                body.quad(f.at(s0, p.top0, 0), f.at(s1, p.top1, 0), f.at(s1, p.top1, t), f.at(s0, p.top0, t), facing: up, p.isTop ? 1 : 0)
                if p.y0 > f.bottom + 0.01 {
                    body.quad(f.at(s0, p.y0, 0), f.at(s1, p.y0, 0), f.at(s1, p.y0, t), f.at(s0, p.y0, t), facing: -up, 0)
                }
            }
            sides(f, at: s0, left: previous.map { ($0.y0, $0.top1) }, right: solids.map { ($0.y0, $0.top0) }, body: &body)
            previous = solids

            let solidAtFloor = solids.first.map { $0.y0 <= f.bottom + 0.01 } ?? false
            let y1 = f.bottom + 0.004
            trace.quad(f.at(s0, y1, 0.003), f.at(s1, y1, 0.003), f.at(s1, y1, t - 0.003), f.at(s0, y1, t - 0.003), facing: up, solidAtFloor ? 0 : 1)
        }
        sides(f, at: end, left: previous.map { ($0.y0, $0.top1) }, right: [], body: &body)
    }

    /// Tableaux d'ouvertures et bouts de mur : seulement là où l'autre côté est vide.
    private static func sides(_ f: WallFrame, at s: Float, left: [(Float, Float)], right: [(Float, Float)], body: inout PlanMesh) {
        for (a, b, normal) in [(left, right, f.along), (right, left, -f.along)] {
            for (y0, y1) in a.flatMap({ subtract($0, b) }) where y1 - y0 > 0.001 {
                body.quad(f.at(s, y0, 0), f.at(s, y0, f.thickness), f.at(s, y1, f.thickness), f.at(s, y1, 0), facing: normal, 0)
            }
        }
    }

    private static func subtract(_ r: (Float, Float), _ others: [(Float, Float)]) -> [(Float, Float)] {
        others.reduce([r]) { rest, o in
            rest.flatMap { p in
                o.1 <= p.0 || o.0 >= p.1 ? [p] : [(p.0, o.0), (o.1, p.1)].filter { $0.1 > $0.0 }
            }
        }
    }

    static func contains(_ poly: [SIMD2<Float>], _ p: SIMD2<Float>) -> Bool {
        var inside = false
        var j = poly.count - 1
        for i in poly.indices {
            let a = poly[i], b = poly[j]
            if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { inside.toggle() }
            j = i
        }
        return inside
    }

    /// Point bien à l'intérieur du sol, même pour une pièce en L.
    static func innerPoint(_ poly: [SIMD2<Float>]) -> SIMD2<Float> {
        let lo = poly.reduce(poly[0]) { simd_min($0, $1) }, hi = poly.reduce(poly[0]) { simd_max($0, $1) }
        var best = poly.reduce(SIMD2<Float>(), +) / Float(poly.count), clearance: Float = -1
        for i in 1..<16 { for j in 1..<16 {
            let p = lo + (hi - lo) * SIMD2(Float(i), Float(j)) / 16
            guard contains(poly, p) else { continue }
            var d = Float.greatestFiniteMagnitude
            for k in poly.indices {
                let a = poly[k], e = poly[(k + 1) % poly.count] - a
                let s = min(max(simd_dot(p - a, e) / max(simd_length_squared(e), 1e-6), 0), 1)
                d = min(d, simd_distance(p, a + e * s))
            }
            if d > clearance + 0.001 { clearance = d; best = p }
        } }
        return best
    }
}

/// Relevé LiDAR brut, à superposer à la maquette pour repérer ce qui manque.
enum LidarOverlay {
    static func node(_ mesh: MeshData) -> SCNNode? {
        guard let p = Data(base64Encoded: mesh.positions), let q = Data(base64Encoded: mesh.indices) else { return nil }
        let flat = p.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        var indices = q.withUnsafeBytes { Array($0.bindMemory(to: UInt32.self)) }
        let count = flat.count / 3
        guard count > 2, indices.count >= 3, indices.count % 3 == 0, indices.allSatisfy({ $0 < count }) else { return nil }
        let points = (0..<count).map { SIMD3(flat[$0 * 3], flat[$0 * 3 + 1], flat[$0 * 3 + 2]) }
        var normals = [SIMD3<Float>](repeating: .zero, count: count)
        let floor = points.reduce(Float.greatestFiniteMagnitude) { min($0, $1.y) } + 0.25
        var facing: Float = 0
        for t in stride(from: 0, to: indices.count, by: 3) {
            let a = Int(indices[t]), b = Int(indices[t + 1]), c = Int(indices[t + 2])
            let n = simd_cross(points[b] - points[a], points[c] - points[a])
            normals[a] += n; normals[b] += n; normals[c] += n
            if points[a].y < floor { facing += n.y }
        }
        // Seule la face vue pendant le scan est dessinée : le plafond et les murs proches ne cachent pas l'intérieur.
        // Le sol doit regarder vers le haut, sinon tous les triangles sont à retourner.
        if facing < 0 {
            for t in stride(from: 0, to: indices.count, by: 3) { indices.swapAt(t + 1, t + 2) }
            for i in normals.indices { normals[i] = -normals[i] }
        }
        for i in normals.indices { normals[i] = simd_length_squared(normals[i]) > 0 ? simd_normalize(normals[i]) : SIMD3(0, 1, 0) }
        // Décalé de 3 cm vers l'intérieur : un mur bien placé se couvre d'une teinte unie au lieu de scintiller.
        let shifted = points.indices.map { SCNVector3(points[$0] + normals[$0] * 0.03) }
        let g = SCNGeometry(sources: [SCNGeometrySource(vertices: shifted), SCNGeometrySource(normals: normals.map { SCNVector3($0) })],
                            elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
        let m = SCNMaterial()
        m.lightingModel = .lambert
        m.diffuse.contents = UIColor(Theme.sun)
        m.transparency = 0.6
        g.materials = [m]
        let node = SCNNode(geometry: g)
        node.renderingOrder = 10
        return node
    }
}
