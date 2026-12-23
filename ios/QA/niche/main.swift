import SwiftUI
import RealityKit
import SceneKit
struct SurfaceData { var id = UUID(); var width: Float; var height: Float; var center: SIMD3<Float>; var axisX: SIMD3<Float>; var polygon: [[Float]]?
    var endpoints2D: (CGPoint, CGPoint) { let d = axisX * (width / 2)
        return (CGPoint(x: CGFloat(center.x - d.x), y: CGFloat(center.z - d.z)), CGPoint(x: CGFloat(center.x + d.x), y: CGFloat(center.z + d.z))) } }
struct RoomData { var walls: [SurfaceData]; var doors: [SurfaceData] = []; var windows: [SurfaceData] = []; var openings: [SurfaceData] = []; var floors: [SurfaceData] = [] }
struct NicheData { var id: UUID; var wallId: UUID; var s: Float; var w: Float; var h: Float; var b: Float; var d: Float; var label: String? }

// Pièce 4 x 3 m ; mur du fond z = -1.5, porte à droite, niche à 1,2 m du bord gauche.
let H: Float = 2.5
let wallsD = [SurfaceData(width: 4, height: H, center: [0, H/2, -1.5], axisX: [1, 0, 0]),
              SurfaceData(width: 3, height: H, center: [2, H/2, 0], axisX: [0, 0, 1]),
              SurfaceData(width: 4, height: H, center: [0, H/2, 1.5], axisX: [-1, 0, 0]),
              SurfaceData(width: 3, height: H, center: [-2, H/2, 0], axisX: [0, 0, 1])]
let floorD = SurfaceData(width: 4, height: 3, center: .zero, axisX: [1, 0, 0], polygon: [[-2,0,-1.5],[2,0,-1.5],[2,0,1.5],[-2,0,1.5]])
let door = SurfaceData(width: 0.8, height: 2.04, center: [1.3, 1.02, -1.5], axisX: [1, 0, 0])
let scene = ProcessInfo.processInfo.environment["SCENE"] ?? "trouvee"
let low = scene == "sol"
let N = (x0: Float(-0.8), x1: Float(-0.18), y0: Float(low ? 0 : 1.1), y1: Float(low ? 2.1 : 1.5), d: Float(0.18))
var rng = SystemRandomNumberGenerator()
typealias V = SIMD3<Float>
var tris: [ReliefTriangle] = []
func patch(_ o: SIMD3<Float>, _ u: SIMD3<Float>, _ v: SIMD3<Float>, _ n: SIMD3<Float>, keep: (SIMD3<Float>) -> Bool = { _ in true }) {
    let lu = simd_length(u), lv = simd_length(v), nu = max(1, Int(lu / 0.05)), nv = max(1, Int(lv / 0.05))
    var g: [[SIMD3<Float>]] = []
    for i in 0...nu {
        var row: [SIMD3<Float>] = []
        for j in 0...nv {
            let fi: Float = Float(i) / Float(nu), fj: Float = Float(j) / Float(nv), e: Float = Float.random(in: -0.006...0.006)
            var p: SIMD3<Float> = o
            p += u * fi; p += v * fj; p += n * e
            row.append(p)
        }
        g.append(row)
    }
    for i in 0..<nu { for j in 0..<nv {
        let c = (g[i][j] + g[i+1][j+1]) / 2
        guard keep(c) else { continue }
        tris.append(ReliefTriangle(a: g[i][j], b: g[i+1][j], c: g[i+1][j+1], normal: n))
        tris.append(ReliefTriangle(a: g[i][j], b: g[i+1][j+1], c: g[i][j+1], normal: n)) } }
}
func build() {
    // mur avec ses trous
    patch(V(-2, 0, -1.5), V(N.x0 + 2, 0, 0), V(0, H, 0), V(0, 0, 1))
    patch(V(N.x0, N.y1, -1.5), V(N.x1 - N.x0, 0, 0), V(0, H - N.y1, 0), V(0, 0, 1))
    if N.y0 > 0 { patch(V(N.x0, 0, -1.5), V(N.x1 - N.x0, 0, 0), V(0, N.y0, 0), V(0, 0, 1)) }
    patch(V(N.x1, 0, -1.5), V(2 - N.x1, 0, 0), V(0, H, 0), V(0, 0, 1)) { !($0.x > 0.9 && $0.x < 1.7 && $0.y < 2.04) }
    patch(V(0.9, 0, -1.8), V(0.8, 0, 0), V(0, 2.04, 0), V(0, 0, 1)) // vu à travers la porte
    patch(V(-2, 0, -1.72), V(4, 0, 0), V(0, H, 0), V(0, 0, -1)) // pièce voisine
    let back: Float = scene == "partiel" ? 0.35 : 1
    if scene != "murs" { patch(V(N.x0, N.y0, -1.5 - N.d), V((N.x1 - N.x0) * back, 0, 0), V(0, (N.y1 - N.y0) * back, 0), V(0, 0, 1)) }
    patch(V(N.x0, N.y0, -1.5), V(0, 0, -N.d), V(0, N.y1 - N.y0, 0), V(1, 0, 0))
    patch(V(N.x1, N.y0, -1.5), V(0, 0, -N.d), V(0, N.y1 - N.y0, 0), V(-1, 0, 0))
    patch(V(N.x0, N.y1, -1.5), V(N.x1 - N.x0, 0, 0), V(0, 0, -N.d), V(0, -1, 0))
    if N.y0 > 0 { patch(V(N.x0, N.y0, -1.5), V(N.x1 - N.x0, 0, 0), V(0, 0, -N.d), V(0, 1, 0)) }
}
build()
let room = RoomData(walls: wallsD, doors: [door], floors: [floorD])
let faces = WallFace.all(in: room)
let t0 = Date()
let result = NicheDetector.scan(faces: faces, relief: tris)
let ms = Int(Date().timeIntervalSince(t0) * 1000)
var log = "\(tris.count) tri \(ms) ms, \(result.niches.count) niches, \(result.tiles.count) cases"
for (w, f) in zip(wallsD, faces) { if simd_dot(f.outward, w.center - SIMD3(0, H/2, 0)) <= 0 { log += " KO-sens" } }
let expected = ["trouvee", "sol"].contains(scene) || scene.hasPrefix("p") && scene != "partiel" ? 1 : 0
if result.niches.count != expected { log += " KO-nombre" }
if let n = result.niches.first {
    let data = n.data(in: [room])
    log += String(format: " s%.3f b%.3f w%.3f h%.3f d%.3f", data?.s ?? -1, n.b, n.w, n.h, n.d)
    if abs(n.w - 0.62) > 0.03 || abs(n.h - (N.y1 - N.y0)) > 0.05 || abs(n.b - N.y0) > 0.03 || abs(n.d - 0.18) > 0.02 || abs((data?.s ?? 0) - 1.51) > 0.03 || data?.wallId != wallsD[0].id { log += " KO-mesure" }
}
struct Scene3D: UIViewRepresentable {
    func makeUIView(context: Context) -> ARView {
        let v = ARView(frame: .zero)
        v.environment.background = .color(.init(white: 0.55, alpha: 1))
        let root = AnchorEntity(world: .zero)
        let sides: [(V, Double)] = [(V(0, 0, 1), 0.9), (V(1, 0, 0), 0.68), (V(-1, 0, 0), 0.74), (V(0, 1, 0), 0.8), (V(0, -1, 0), 0.62)]
        for (n, white) in sides {
            let list = tris.filter { simd_dot($0.normal, n) > 0.9 }
            guard !list.isEmpty else { continue }
            var positions: [V] = [], indices: [UInt32] = []
            for t in list {
                let k = UInt32(positions.count)
                positions.append(t.a); positions.append(t.b); positions.append(t.c)
                for o in [0, 1, 2, 0, 2, 1] as [UInt32] { indices.append(k + o) }
            }
            var d = MeshDescriptor()
            d.positions = MeshBuffer(positions)
            d.primitives = .triangles(indices)
            root.addChild(ModelEntity(mesh: try! .generate(from: [d]), materials: [UnlitMaterial(color: .init(white: white, alpha: 1))]))
        }
        let cam = PerspectiveCamera(); cam.camera.fieldOfViewInDegrees = 60
        let measuring = scene.hasPrefix("p") && scene != "partiel"
        let aim: V = measuring ? V(-0.9, 0.9, -1.5) : V(-0.45, 1.1, -1.5)
        let eye: V = measuring ? V(-0.4, 1.4, 1.3) : V(0.1, 1.45, 0.6)
        cam.look(at: aim, from: eye, relativeTo: nil)
        root.addChild(cam); v.scene.addAnchor(root)
        let walls = NicheOutline(), niche = NicheOutline()
        v.scene.addAnchor(walls.anchor); v.scene.addAnchor(niche.anchor)
        let A = SIMD3<Float>(-2, 0, -1.5), B = SIMD3<Float>(N.x0, N.y0, -1.5), C = SIMD3<Float>(N.x1, N.y1, -1.5)
        switch scene {
        case "p1": niche.show(NicheShape.segments(points: [A], target: B))
        case "p2": niche.show(NicheShape.segments(points: [A, B], target: C - V(0.1, 0.05, 0)))
        case "p3": niche.show(NicheShape.segments(points: [A, B, C], target: V(-0.5, 1.3, -1.68)))
        default:
            walls.show(faces.flatMap { NicheShape.loop($0.corners, width: 0.004) })
            niche.show(result.niches.flatMap { NicheShape.segments($0) }); niche.show(tiles: result.tiles)
        }
        context.coordinator.keep = [walls, niche]
        return v
    }
    final class C { var keep: [NicheOutline] = [] }
    func makeCoordinator() -> C { C() }
    func updateUIView(_ v: ARView, context: Context) {}
}
/// Secours si RealityKit ne tourne pas sur la machine : mêmes données de contour, dessinées par SceneKit.
struct Secours: UIViewRepresentable {
    func makeUIView(context: Context) -> SCNView {
        let v = SCNView(); let s = SCNScene(); v.scene = s
        s.background.contents = UIColor(white: 0.55, alpha: 1)
        func mat(_ c: UIColor) -> SCNMaterial { let m = SCNMaterial(); m.lightingModel = .constant; m.diffuse.contents = c; return m }
        func mesh(_ p: [V], _ m: SCNMaterial) {
            m.isDoubleSided = true
            let src = SCNGeometrySource(vertices: p.map { SCNVector3($0) })
            let g = SCNGeometry(sources: [src], elements: [SCNGeometryElement(indices: Array(0..<UInt32(p.count)), primitiveType: .triangles)])
            g.materials = [m]; s.rootNode.addChildNode(SCNNode(geometry: g))
        }
        let sides: [(V, CGFloat)] = [(V(0, 0, 1), 0.9), (V(1, 0, 0), 0.68), (V(-1, 0, 0), 0.74), (V(0, 1, 0), 0.8), (V(0, -1, 0), 0.62)]
        for (n, w) in sides {
            var p: [V] = []
            for t in tris where simd_dot(t.normal, n) > 0.9 { p.append(t.a); p.append(t.b); p.append(t.c) }
            if !p.isEmpty { mesh(p, mat(UIColor(white: w, alpha: 1))) }
        }
        func line(_ o: OutlineSegment) {
            let len = simd_distance(o.a, o.b)
            guard len > 0.005 else { return }
            for (k, c) in [(Float(1), UIColor.white), (Float(1.7), UIColor(Theme.skyInk))] {
                let m = mat(c); if k > 1 { m.cullMode = .front }
                let b = SCNBox(width: CGFloat(o.width * k), height: CGFloat(o.width * k), length: CGFloat(len + o.width), chamferRadius: 0)
                b.materials = [m]
                let e = SCNNode(geometry: b); e.simdPosition = (o.a + o.b) / 2
                e.simdOrientation = simd_quatf(from: V(0, 0, 1), to: (o.b - o.a).z < 0 ? (o.a - o.b) / len : (o.b - o.a) / len)
                s.rootNode.addChildNode(e)
            }
        }
        let A = V(-2, 0, -1.5), B = V(N.x0, N.y0, -1.5), C = V(N.x1, N.y1, -1.5)
        let measuring = scene.hasPrefix("p") && scene != "partiel"
        switch scene {
        case "p1": NicheShape.segments(points: [A], target: B).forEach(line)
        case "p2": NicheShape.segments(points: [A, B], target: C - V(0.1, 0.05, 0)).forEach(line)
        case "p3": NicheShape.segments(points: [A, B, C], target: V(-0.5, 1.3, -1.68)).forEach(line)
        default:
            faces.forEach { NicheShape.loop($0.corners, width: 0.004).forEach(line) }
            result.niches.forEach { NicheShape.segments($0).forEach(line) }
            var p: [V] = []
            for q in result.tiles { for i in [0, 1, 2, 0, 2, 3] { p.append(q[i]) } }
            if !p.isEmpty { mesh(p, mat(UIColor(Theme.sun).withAlphaComponent(0.4))) }
        }
        let cam = SCNNode(); cam.camera = SCNCamera(); cam.camera?.fieldOfView = 60; cam.camera?.zNear = 0.01
        cam.simdPosition = measuring ? V(-0.4, 1.4, 1.3) : V(0.1, 1.45, 0.6)
        s.rootNode.addChildNode(cam)
        cam.look(at: measuring ? SCNVector3(-0.9, 0.9, -1.5) : SCNVector3(-0.45, 1.1, -1.5))
        v.pointOfView = cam
        return v
    }
    func updateUIView(_ v: SCNView, context: Context) {}
}
let secours = ProcessInfo.processInfo.environment["SECOURS"] != nil
struct QAApp: App { var body: some SwiftUI.Scene { WindowGroup {
    ZStack { Group { if secours { Secours() } else { Scene3D() } }.ignoresSafeArea()
        VStack { if !scene.hasPrefix("p") || scene == "partiel" { NicheScanCoach(niches: result.niches, hasTiles: !result.tiles.isEmpty) }
            Spacer(); Text(log).font(.caption2).accessibilityIdentifier("log") } }
    .fontDesign(.rounded) } } }
QAApp.main()
