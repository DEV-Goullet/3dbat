import SwiftUI
import ARKit
import RealityKit

// Mesure guidée d'une niche sur place : choisir le mur sur le plan, viser 4 points, vérifier l'aperçu.

/// Repère d'un mur du projet, vu depuis l'intérieur de la pièce.
struct WallRef {
    let wall: SurfaceData
    let roomName: String
    let a: CGPoint
    let b: CGPoint
    let length: Float
    let height: Float
    /// true si la gauche (vue depuis la pièce) correspond à la fin du mur
    let mirror: Bool

    init(wall: SurfaceData, room: RoomData) {
        self.wall = wall
        roomName = room.name
        let (pa, pb) = wall.endpoints2D
        a = pa; b = pb
        let L = max(hypot(pb.x - pa.x, pb.y - pa.y), 0.001)
        length = Float(L)
        height = wall.height
        let u = CGPoint(x: (pb.x - pa.x) / L, y: (pb.y - pa.y) / L)
        var n = CGPoint(x: -u.y, y: u.x)
        let pts: [CGPoint]
        if let poly = room.floors.compactMap({ $0.polygon }).first(where: { $0.count >= 3 }) {
            pts = poly.map { CGPoint(x: CGFloat($0[0]), y: CGFloat($0[2])) }
        } else {
            pts = room.walls.map { CGPoint(x: CGFloat($0.center.x), y: CGFloat($0.center.z)) }
        }
        let c = CGPoint(x: pts.map(\.x).reduce(0, +) / CGFloat(max(pts.count, 1)), y: pts.map(\.y).reduce(0, +) / CGFloat(max(pts.count, 1)))
        let mid = CGPoint(x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2)
        // n vers l'extérieur de la pièce (on regarde le mur dans ce sens)
        if (c.x - mid.x) * n.x + (c.y - mid.y) * n.y > 0 { n = CGPoint(x: -n.x, y: -n.y) }
        let right = CGPoint(x: -n.y, y: n.x)
        mirror = u.x * right.x + u.y * right.y < 0
    }

    /// Centre de la niche le long du mur, depuis le bord gauche vu de la pièce.
    func center(left: Float, width: Float) -> Float { mirror ? length - left - width / 2 : left + width / 2 }
}

// MARK: - Choix du mur

private func planFit(_ walls: [SurfaceData], _ size: CGSize, margin: CGFloat = 24) -> (CGPoint) -> CGPoint {
    var minX = CGFloat.greatestFiniteMagnitude, minY = CGFloat.greatestFiniteMagnitude
    var maxX = -CGFloat.greatestFiniteMagnitude, maxY = -CGFloat.greatestFiniteMagnitude
    for w in walls {
        let (a, b) = w.endpoints2D
        for p in [a, b] { minX = min(minX, p.x); maxX = max(maxX, p.x); minY = min(minY, p.y); maxY = max(maxY, p.y) }
    }
    if walls.isEmpty { return { $0 } }
    let scale = min((size.width - 2 * margin) / max(maxX - minX, 0.1), (size.height - 2 * margin) / max(maxY - minY, 0.1))
    let offX = (size.width - (maxX - minX) * scale) / 2
    let offY = (size.height - (maxY - minY) * scale) / 2
    return { p in CGPoint(x: offX + (p.x - minX) * scale, y: offY + (p.y - minY) * scale) }
}

private func distToSeg(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
    let dx = b.x - a.x, dy = b.y - a.y
    let l2 = max(dx * dx + dy * dy, 0.0001)
    let t = max(0, min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2))
    return hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

struct WallPickerPlan: View {
    let rooms: [RoomData]
    @Binding var selected: UUID?

    var body: some View {
        GeometryReader { geo in
            let walls = rooms.flatMap { $0.walls }
            let tr = planFit(walls, geo.size)
            Canvas { ctx, _ in
                for room in rooms {
                    for f in room.floors {
                        guard let poly = f.polygon, poly.count >= 3 else { continue }
                        var path = Path()
                        path.move(to: tr(CGPoint(x: CGFloat(poly[0][0]), y: CGFloat(poly[0][2]))))
                        for c in poly.dropFirst() { path.addLine(to: tr(CGPoint(x: CGFloat(c[0]), y: CGFloat(c[2])))) }
                        path.closeSubpath()
                        ctx.fill(path, with: .color(Theme.sky.opacity(0.22)))
                    }
                }
                for w in walls {
                    let (a, b) = w.endpoints2D
                    var path = Path()
                    path.move(to: tr(a)); path.addLine(to: tr(b))
                    let on = w.id == selected
                    ctx.stroke(path, with: .color(on ? Theme.sunDeep : Color(red: 0.36, green: 0.23, blue: 0.1)),
                               style: StrokeStyle(lineWidth: on ? 11 : 6, lineCap: .round))
                }
                for room in rooms where !room.walls.isEmpty {
                    let pts = room.walls.map { tr(CGPoint(x: CGFloat($0.center.x), y: CGFloat($0.center.z))) }
                    let c = CGPoint(x: pts.map(\.x).reduce(0, +) / CGFloat(pts.count), y: pts.map(\.y).reduce(0, +) / CGFloat(pts.count))
                    ctx.draw(Text(room.name).font(.caption.bold()).foregroundColor(Theme.skyInk), at: c)
                }
            }
            .contentShape(Rectangle())
            .gesture(SpatialTapGesture().onEnded { e in
                var best: (UUID, CGFloat)?
                for w in walls {
                    let (a, b) = w.endpoints2D
                    let d = distToSeg(e.location, tr(a), tr(b))
                    if d < 34, best == nil || d < best!.1 { best = (w.id, d) }
                }
                if let best { selected = best.0 }
            })
        }
    }
}

// MARK: - Illustration animée de chaque étape

struct NicheStepIllustration: View {
    let step: Int

    var body: some View {
        TimelineView(.animation) { tl in
            let t = tl.date.timeIntervalSinceReferenceDate
            let pulse = 0.5 + 0.5 * sin(t * 4)
            Canvas { ctx, size in
                let W = size.width, H = size.height
                let wall = CGRect(x: 8, y: 6, width: W - 16, height: H - 14)
                ctx.fill(Path(wall), with: .color(Color(red: 1, green: 0.99, blue: 0.95)))
                ctx.stroke(Path(wall), with: .color(Theme.bark), lineWidth: 2)
                var floor = Path(); floor.move(to: CGPoint(x: 0, y: wall.maxY)); floor.addLine(to: CGPoint(x: W, y: wall.maxY))
                ctx.stroke(floor, with: .color(Theme.bark), lineWidth: 4)
                let niche = CGRect(x: wall.minX + wall.width * 0.38, y: wall.minY + wall.height * 0.25, width: wall.width * 0.32, height: wall.height * 0.36)
                let back = niche.insetBy(dx: niche.width * 0.14, dy: niche.height * 0.14)
                ctx.fill(Path(niche), with: .color(Color(red: 0.91, green: 0.88, blue: 0.83)))
                ctx.fill(Path(back), with: .color(Color(red: 0.84, green: 0.80, blue: 0.74)))
                for (p, q) in [(niche.origin, back.origin), (CGPoint(x: niche.maxX, y: niche.minY), CGPoint(x: back.maxX, y: back.minY)),
                               (CGPoint(x: niche.minX, y: niche.maxY), CGPoint(x: back.minX, y: back.maxY)), (CGPoint(x: niche.maxX, y: niche.maxY), CGPoint(x: back.maxX, y: back.maxY))] {
                    var l = Path(); l.move(to: p); l.addLine(to: q)
                    ctx.stroke(l, with: .color(Theme.bark.opacity(0.4)), lineWidth: 1)
                }
                ctx.stroke(Path(niche), with: .color(Theme.bark), lineWidth: 2)
                let targets: [CGPoint] = [
                    CGPoint(x: wall.minX, y: wall.maxY),
                    CGPoint(x: niche.minX, y: niche.maxY),
                    CGPoint(x: niche.maxX, y: niche.minY),
                    CGPoint(x: back.midX, y: back.midY),
                ]
                for (i, p) in targets.enumerated() where i < step {
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10)), with: .color(Theme.leaf))
                }
                if step < targets.count {
                    let p = targets[step]
                    let r = 9 + 7 * pulse
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)), with: .color(Theme.sun.opacity(0.35)))
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - 7, y: p.y - 7, width: 14, height: 14)), with: .color(Theme.sunDeep))
                }
            }
        }
    }
}

// MARK: - Aperçu du mur avec la niche

struct NicheElevationPreview: View {
    let wallLength: Float
    let wallHeight: Float
    let left: Float
    let w: Float
    let h: Float
    let b: Float

    var body: some View {
        Canvas { ctx, size in
            let k = min((size.width - 20) / CGFloat(max(wallLength, 0.1)), (size.height - 20) / CGFloat(max(wallHeight, 0.1)))
            let ox = (size.width - CGFloat(wallLength) * k) / 2, oy = (size.height + CGFloat(wallHeight) * k) / 2
            func P(_ x: Float, _ y: Float) -> CGPoint { CGPoint(x: ox + CGFloat(x) * k, y: oy - CGFloat(y) * k) }
            let wall = CGRect(origin: P(0, wallHeight), size: CGSize(width: CGFloat(wallLength) * k, height: CGFloat(wallHeight) * k))
            ctx.fill(Path(wall), with: .color(Color(red: 1, green: 0.99, blue: 0.95)))
            ctx.stroke(Path(wall), with: .color(Theme.bark), lineWidth: 3)
            let n = CGRect(origin: P(left, b + h), size: CGSize(width: CGFloat(w) * k, height: CGFloat(h) * k))
            ctx.fill(Path(n), with: .color(Theme.sun.opacity(0.45)))
            ctx.stroke(Path(n), with: .color(Theme.sunDeep), lineWidth: 2)
            let red = Color(red: 0.88, green: 0.11, blue: 0.28)
            ctx.draw(Text("\(Int((w * 100).rounded())) cm").font(.caption.bold()).foregroundColor(red), at: CGPoint(x: n.midX, y: n.minY - 9))
            ctx.draw(Text("\(Int((h * 100).rounded()))").font(.caption.bold()).foregroundColor(red), at: CGPoint(x: n.maxX + 16, y: n.midY))
            if b > 0.02 { ctx.draw(Text("\(Int((b * 100).rounded()))").font(.caption.bold()).foregroundColor(red), at: CGPoint(x: n.minX - 16, y: (n.maxY + wall.maxY) / 2)) }
            if left > 0.02 { ctx.draw(Text("\(Int((left * 100).rounded()))").font(.caption.bold()).foregroundColor(red), at: CGPoint(x: (wall.minX + n.minX) / 2, y: n.maxY + 10)) }
        }
    }
}

// MARK: - Session AR

final class NicheARModel: ObservableObject {
    let arView = ARView(frame: .zero)
    let tracker = AimTracker()
    @Published var points: [SIMD3<Float>] = []
    @Published var live: String = ""
    @Published var error: String?
    private var anchors: [AnchorEntity] = []
    private let outline = NicheOutline()
    private var timer: Timer?

    func start() {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { config.sceneReconstruction = .mesh }
        arView.session.run(config)
        if outline.anchor.scene == nil { arView.scene.addAnchor(outline.anchor) }
        tracker.start(arView) { [weak self] target in self?.drawOutline(to: target) }
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.updateLive() }
    }

    func stop() { timer?.invalidate(); timer = nil; tracker.stop(); arView.session.pause() }

    /// Le contour suit le point visé, pour voir ce qui sera retenu avant de valider.
    private func drawOutline(to target: SIMD3<Float>?) {
        outline.show(NicheShape.segments(points: points, target: target))
    }

    private func updateLive() {
        guard let p = tracker.aim()?.point else { live = ""; return }
        let n = points.count
        let horiz: (SIMD3<Float>, SIMD3<Float>) -> Float = { a, b in hypot(b.x - a.x, b.z - a.z) }
        switch n {
        case 1: live = "À \(cm(horiz(points[0], p))) cm du coin, \(cm(p.y - points[0].y)) cm du sol"
        case 2: live = "Largeur ≈ \(cm(horiz(points[1], p))) cm, hauteur ≈ \(cm(p.y - points[1].y)) cm"
        case 3:
            let shape = NicheMeasure(points + [p])
            live = shape.map { "Profondeur ≈ \(cm($0.d)) cm" } ?? ""
        default: live = ""
        }
    }

    func add() -> Bool {
        guard let p = tracker.aim()?.point else { error = "Aucune surface trouvée ici. Reculez un peu et visez à nouveau."; return false }
        error = nil
        let anchor = AnchorEntity(world: p)
        let colors: [UIColor] = [.systemGreen, .systemYellow, .systemOrange, .systemPurple]
        let sphere = ModelEntity(mesh: .generateSphere(radius: 0.012), materials: [SimpleMaterial(color: colors[min(points.count, 3)], isMetallic: false)])
        anchor.addChild(sphere)
        arView.scene.addAnchor(anchor)
        anchors.append(anchor)
        points.append(p)
        drawOutline(to: nil)
        return true
    }

    func undo() {
        guard !points.isEmpty else { return }
        points.removeLast()
        if let a = anchors.popLast() { arView.scene.removeAnchor(a) }
        drawOutline(to: nil)
    }

    func reset() { while !points.isEmpty { undo() } }
}

private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }

struct NicheARContainer: UIViewRepresentable {
    let model: NicheARModel
    func makeUIView(context: Context) -> ARView { model.arView }
    func updateUIView(_ uiView: ARView, context: Context) {}
}

/// Résultat calculé à partir des 4 points.
struct NicheMeasure {
    var left: Float, w: Float, h: Float, b: Float, d: Float

    init?(_ p: [SIMD3<Float>]) {
        guard p.count == 4 else { return nil }
        let A = p[0], B = p[1], C = p[2], D = p[3]
        var ux = C.x - B.x, uz = C.z - B.z
        let l = hypot(ux, uz)
        guard l > 0.03 else { return nil }
        ux /= l; uz /= l
        w = l
        h = max(0.03, C.y - B.y)
        b = max(0, B.y - A.y)
        left = max(0, (B.x - A.x) * ux + (B.z - A.z) * uz)
        let nx = -uz, nz = ux
        d = max(0.02, abs((D.x - A.x) * nx + (D.z - A.z) * nz))
    }
}

// MARK: - Écran principal

struct NicheMeasureView: View {
    let project: Bat3DProject
    let onSave: (NicheData) -> Void
    @Environment(\.dismiss) private var dismiss
    @StateObject private var ar = NicheARModel()
    @State private var wallId: UUID?
    @State private var phase = 0 // 0 mur, 1 mesure, 2 aperçu
    @State private var label = "Étagère encastrée"

    private let steps: [(String, String)] = [
        ("Le coin du mur, au ras du sol", "Placez-vous face au mur. Visez le coin à gauche du mur, tout en bas, là où le mur touche le sol."),
        ("Le coin en bas à gauche de la niche", "Visez l'angle en bas à gauche de l'ouverture. Un trait blanc relie le coin du mur au point visé."),
        ("Le coin en haut à droite de la niche", "Visez l'angle en haut à droite. Le cadre blanc doit suivre le bord de la niche."),
        ("Le fond de la niche", "Visez le milieu du fond. Le contour prend la profondeur de la niche."),
    ]
    private let labels = ["Étagère encastrée", "Niche de douche", "Niche au-dessus des WC", "Renfoncement du sol au plafond"]

    private var wallRef: WallRef? {
        for r in project.rooms { if let w = r.walls.first(where: { $0.id == wallId }) { return WallRef(wall: w, room: r) } }
        return nil
    }

    var body: some View {
        ZStack {
            if phase == 1 { measureScreen } else {
                Theme.background.ignoresSafeArea()
                Group { if phase == 0 { wallScreen } else { previewScreen } }.upright()
            }
        }
        .tracksDeviceFlip()
        .keepsScreenAwake()
        .onDisappear { ar.stop() }
    }

    private var header: some View {
        HStack {
            Button { ar.stop(); dismiss() } label: { Image(systemName: "xmark").font(.headline.bold()).frame(width: 40, height: 40) }
                .buttonStyle(.candySky)
            Spacer()
            Text("Mesurer une niche").font(.headline.weight(.bold)).foregroundStyle(Theme.skyInk)
            Spacer()
            Color.clear.frame(width: 40, height: 40)
        }
        .padding(.horizontal)
    }

    private var wallScreen: some View {
        VStack(spacing: 14) {
            header
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    Text("1. Sur quel mur est la niche ?").font(.headline).foregroundStyle(Theme.bark)
                    Text("Touchez ce mur sur le plan. Il devient orange.").font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                    WallPickerPlan(rooms: project.rooms, selected: $wallId).frame(height: 320)
                    if let w = wallRef {
                        Text("Mur de « \(w.roomName) », \(fmt(w.length, "m"))").font(.subheadline.bold()).foregroundStyle(Theme.leafDeep)
                    }
                }
            }
            .padding(.horizontal)
            Spacer()
            Button { phase = 1; ar.start() } label: { Label("Mesurer sur place", systemImage: "camera.viewfinder").frame(maxWidth: .infinity) }
                .buttonStyle(.candySun).controlSize(.large).disabled(wallId == nil).opacity(wallId == nil ? 0.5 : 1)
                .padding(.horizontal).padding(.bottom, 24)
        }
    }

    private var measureScreen: some View {
        ZStack {
            NicheARContainer(model: ar).ignoresSafeArea()
            ReticleOverlay(tracker: ar.tracker)
            VStack(spacing: 10) {
                HStack {
                    Button { ar.reset(); phase = 0; ar.stop() } label: { Image(systemName: "chevron.left").font(.headline.bold()).frame(width: 40, height: 40) }
                        .buttonStyle(.candySky)
                    Spacer()
                    HStack(spacing: 6) {
                        ForEach(0..<4, id: \.self) { i in
                            Circle().fill(i < ar.points.count ? Theme.leaf : (i == ar.points.count ? Theme.sun : .white.opacity(0.6))).frame(width: 12, height: 12)
                        }
                    }
                    .padding(10).background(.ultraThinMaterial, in: Capsule())
                }
                .padding(.horizontal)
                let i = min(ar.points.count, 3)
                HStack(alignment: .top, spacing: 12) {
                    NicheStepIllustration(step: i).frame(width: 110, height: 90)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Point \(i + 1) sur 4 · \(steps[i].0)").font(.headline).foregroundStyle(Theme.skyInk)
                        Text(steps[i].1).font(.subheadline).foregroundStyle(Theme.bark)
                    }
                }
                .padding(12)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
                .padding(.horizontal)
                if let e = ar.error {
                    Text(e).font(.subheadline.bold()).foregroundStyle(.white).padding(8).background(Theme.coral, in: Capsule())
                }
                Spacer()
                if !ar.live.isEmpty {
                    Text(ar.live).font(.headline.monospacedDigit()).foregroundStyle(.white).padding(10).background(.black.opacity(0.45), in: Capsule())
                }
                HStack(spacing: 12) {
                    Button { ar.undo() } label: { Label("Refaire", systemImage: "arrow.uturn.backward").frame(maxWidth: .infinity) }
                        .buttonStyle(.candySky).disabled(ar.points.isEmpty)
                    Button {
                        if ar.add(), ar.points.count == 4 {
                            if NicheMeasure(ar.points) == nil {
                                ar.error = "Les deux coins de la niche sont trop proches. Refaites les points 2 et 3."
                                ar.undo(); ar.undo(); ar.undo()
                            } else {
                                ar.stop()
                                if let m = NicheMeasure(ar.points), m.b < 0.05, let w = wallRef, m.h > w.height - 0.3 { label = labels[3] }
                                phase = 2
                            }
                        }
                    } label: { Label("Valider ce point", systemImage: "checkmark.circle.fill").frame(maxWidth: .infinity) }
                        .buttonStyle(.candySun)
                }
                .controlSize(.large)
                .padding(.horizontal).padding(.bottom, 30)
            }
            .upright()
        }
    }

    private var previewScreen: some View {
        ScrollView {
            VStack(spacing: 14) {
                header
                if let m = NicheMeasure(ar.points), let w = wallRef {
                    Card {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("2. Vérifiez la niche").font(.headline).foregroundStyle(Theme.bark)
                            NicheElevationPreview(wallLength: w.length, wallHeight: w.height, left: min(m.left, max(0, w.length - m.w)), w: m.w, h: m.h, b: m.b)
                                .frame(height: 220)
                            HStack(spacing: 8) {
                                Pill(text: "↔ \(cm(m.w)) cm")
                                Pill(text: "↕ \(cm(m.h)) cm")
                                Pill(text: "⤒ \(cm(m.b)) cm du sol")
                            }
                            HStack(spacing: 8) {
                                Pill(text: "Profondeur \(cm(m.d)) cm")
                                Pill(text: "⇤ \(cm(m.left)) cm du coin")
                            }
                            if m.left + m.w > w.length + 0.05 {
                                Text("La niche dépasse du mur choisi. Vérifiez le mur ou refaites la mesure.")
                                    .font(.subheadline.bold()).foregroundStyle(Theme.coral)
                            }
                        }
                    }
                    Card {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("3. Quel type de niche ?").font(.headline).foregroundStyle(Theme.bark)
                            ForEach(labels, id: \.self) { l in
                                Button { label = l } label: {
                                    HStack { Text(l); Spacer(); if label == l { Image(systemName: "checkmark.circle.fill") } }
                                        .frame(maxWidth: .infinity)
                                }
                                .buttonStyle(label == l ? CandyButtonStyle.candyLeaf : CandyButtonStyle.candySky)
                            }
                        }
                    }
                    HStack(spacing: 12) {
                        Button { ar.reset(); phase = 1; ar.start() } label: { Label("Refaire", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity) }
                            .buttonStyle(.candySky)
                        Button {
                            let left = min(m.left, max(0, w.length - m.w))
                            onSave(NicheData(id: UUID(), wallId: w.wall.id, s: w.center(left: left, width: m.w), w: m.w, h: m.h, b: m.b, d: m.d, label: label))
                            dismiss()
                        } label: { Label("Enregistrer", systemImage: "checkmark").frame(maxWidth: .infinity) }
                            .buttonStyle(.candySun)
                    }
                    .controlSize(.large)
                }
            }
            .padding(.horizontal)
            .padding(.bottom, 30)
        }
    }
}
