import SwiftUI
import simd

// Cartes de la mesure d'un renfoncement. Ce fichier ne dépend pas d'ARKit.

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

// MARK: - Cotes

/// Niche mesurée : `left` depuis le coin gauche du mur, `b` hauteur du bas, `d` profondeur.
struct NicheMeasure {
    var left: Float, w: Float, h: Float, b: Float, d: Float

    /// Coin du mur au sol, coin bas gauche puis coin haut droit de la niche.
    init?(_ p: [SIMD3<Float>], depth: Float, wallLength: Float) {
        guard p.count == 3 else { return nil }
        let A = p[0], B = p[1], C = p[2]
        let run = SIMD3(C.x - B.x, 0, C.z - B.z)
        w = simd_length(run)
        guard w > 0.03 else { return nil }
        h = max(0.03, C.y - B.y)
        b = max(0, B.y - A.y)
        left = max(0, simd_dot(B - A, run / w))
        d = max(0.02, depth)
        for k in [\NicheMeasure.left, \.w, \.h, \.b, \.d] { self[keyPath: k] = (self[keyPath: k] * 100).rounded() / 100 }
        left = min(left, max(0, wallLength - w))
    }
}

private func cm(_ v: Float) -> Int { Int((v * 100).rounded()) }

/// Cote corrigée au centimètre avec − et +. Un appui long fait défiler.
struct CmStepper: View {
    let label: String
    @Binding var value: Float
    var range: ClosedRange<Float> = 0...10
    var step: Float = 0.01
    var strong = false

    var body: some View {
        HStack(spacing: 10) {
            Text(label).font(strong ? .headline : .subheadline.weight(.semibold)).foregroundStyle(Theme.bark)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            button("minus", -step)
            Text("\(cm(value)) cm").font((strong ? Font.title3 : .headline).bold().monospacedDigit()).foregroundStyle(Theme.skyInk)
                .frame(minWidth: 74)
            button("plus", step)
        }
    }

    private func button(_ icon: String, _ by: Float) -> some View {
        Button { value = min(range.upperBound, max(range.lowerBound, ((value + by) * 100).rounded() / 100)) } label: {
            Image(systemName: icon).font(.headline.bold()).foregroundStyle(Theme.skyInk)
                .frame(width: 44, height: 44)
                .background(Theme.sand2, in: Circle())
        }
        .buttonStyle(.plain)
        .buttonRepeatBehavior(.enabled)
        .accessibilityLabel("\(label), \(by < 0 ? "moins" : "plus")")
    }
}

struct WallChoiceCard: View {
    let rooms: [RoomData]
    @Binding var selected: UUID?

    var body: some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                Text("1. Sur quel mur ?").font(.headline).foregroundStyle(Theme.bark)
                Text("Touchez ce mur sur le plan. Il devient orange.").font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                WallPickerPlan(rooms: rooms, selected: $selected).frame(height: 300)
                if let w = rooms.wallRef(selected) {
                    Text("Mur de « \(w.roomName) », \(fmt(w.length, "m"))").font(.subheadline.bold()).foregroundStyle(Theme.leafDeep)
                }
            }
        }
    }
}

extension [RoomData] {
    func wallRef(_ id: UUID?) -> WallRef? {
        for r in self { if let w = r.walls.first(where: { $0.id == id }) { return WallRef(wall: w, room: r) } }
        return nil
    }
}

// MARK: - Choix : niche, ou porte et fenêtre déjà scannées

struct RecessChoiceCard: View {
    let openings: [WallOpeningRef]
    /// `nil` pour une niche
    let onPick: (WallOpeningRef?) -> Void

    var body: some View {
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("2. Que mesurez-vous ?").font(.headline).foregroundStyle(Theme.bark)
                if !openings.isEmpty {
                    Text("Mur épais : la porte ou la fenêtre est au fond d'un renfoncement.")
                        .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(openings) { o in
                        Button { onPick(o) } label: {
                            Label(o.title, systemImage: o.kind == .window ? "window.vertical.closed" : "door.left.hand.closed").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.candySun)
                    }
                    Text("Ou un creux sans porte ni fenêtre :").font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                }
                Button { onPick(nil) } label: { Label("Une niche", systemImage: "square.dashed").frame(maxWidth: .infinity) }
                    .buttonStyle(openings.isEmpty ? CandyButtonStyle.candySun : CandyButtonStyle.candySky)
            }
        }
    }
}

// MARK: - Consigne de chaque étape

struct MeasureStepCard: View {
    let opening: WallOpeningRef?
    /// Points déjà posés
    let count: Int
    let found: Float?
    let aiming: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Group {
                if opening == nil { NicheStepIllustration(step: min(count, 3)) } else { RevealIllustration(step: min(count, 1)) }
            }
            .frame(width: 104, height: 86)
            VStack(alignment: .leading, spacing: 4) {
                Text(text.0).font(.headline).foregroundStyle(Theme.skyInk)
                Text(text.1).font(.subheadline).foregroundStyle(Theme.bark)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
    }

    private var text: (String, String) {
        if let o = opening {
            return count == 0
                ? ("1 sur 2 · Le mur, à côté", "Visez la face du mur côté pièce, à une main du bord de la \(o.name).".replacingOccurrences(of: "de la passage", with: "du passage"))
                : ("2 sur 2 · Le cadre", o.kind == .window ? "Visez le bois ou le PVC de la fenêtre, pas la vitre." : "Visez le cadre de la porte, au fond.")
        }
        switch count {
        case 0: return ("1 sur 3 · Le coin du mur, au sol", "Face au mur, visez son coin gauche, là où il touche le sol.")
        case 1: return ("2 sur 3 · En bas à gauche", "Visez l'angle en bas à gauche de la niche.")
        case 2: return ("3 sur 3 · En haut à droite", "Le cadre blanc doit suivre le bord de la niche.")
        default:
            if aiming { return ("Visez le fond", "Le fond de la niche, ou le cadre s'il y a une vitre.") }
            if let d = found { return ("Profondeur trouvée : \(cm(d)) cm", "Le contour doit toucher le fond. Vous pourrez encore corriger.") }
            return ("Je cherche la profondeur…", "Filmez doucement l'intérieur de la niche.")
        }
    }
}

/// Mur épais vu de dessus : la pièce en bas, le dehors en haut, le cadre au fond de l'embrasure.
struct RevealSection: View {
    let reveal: Float
    let wall: Float
    let kind: WallOpeningRef.Kind
    var labels = true
    /// Faux pour une cloison commune, dont l'épaisseur se lit sur le plan
    var showsWall = true
    /// Point à montrer : 0 le mur, 1 le cadre
    var target: Int?

    var body: some View {
        TimelineView(.animation(paused: target == nil)) { tl in
            Canvas { ctx, size in
                let k = min((size.height * (labels ? 0.62 : 0.7)) / CGFloat(max(wall, 0.2)), size.width * 1.1)
                let t = CGFloat(wall) * k, r = min(CGFloat(reveal), CGFloat(wall)) * k
                let inner = size.height * (labels ? 0.82 : 0.86), outer = inner - t
                let gap = size.width * 0.44, x0 = (size.width - gap) / 2, x1 = x0 + gap
                let stone = Color(red: 0.80, green: 0.76, blue: 0.69)
                for rect in [CGRect(x: 0, y: outer, width: x0, height: t), CGRect(x: x1, y: outer, width: size.width - x1, height: t)] {
                    ctx.fill(Path(rect), with: .color(stone))
                    ctx.stroke(Path(rect), with: .color(Theme.bark), lineWidth: 1.5)
                }
                let y = inner - r
                let frame = CGRect(x: x0, y: y - 4, width: gap, height: 8)
                ctx.fill(Path(frame), with: .color(kind == .window ? Theme.sky.opacity(0.55) : Color(red: 0.65, green: 0.45, blue: 0.27)))
                for x in [x0, x1 - 7] { ctx.fill(Path(CGRect(x: x, y: y - 6, width: 7, height: 12)), with: .color(Theme.skyInk)) }
                if labels {
                    ctx.draw(Text(showsWall ? "Dehors" : "Autre pièce").font(.caption).foregroundColor(Theme.bark.opacity(0.6)), at: CGPoint(x: size.width / 2, y: max(8, outer - 10)))
                    ctx.draw(Text("Pièce").font(.caption).foregroundColor(Theme.bark.opacity(0.6)), at: CGPoint(x: size.width / 2, y: size.height - 8))
                    let red = Color(red: 0.88, green: 0.11, blue: 0.28)
                    func dim(_ x: CGFloat, _ a: CGFloat, _ b: CGFloat, _ text: String) {
                        var p = Path()
                        p.move(to: CGPoint(x: x, y: a)); p.addLine(to: CGPoint(x: x, y: b))
                        for yy in [a, b] { p.move(to: CGPoint(x: x - 5, y: yy)); p.addLine(to: CGPoint(x: x + 5, y: yy)) }
                        ctx.stroke(p, with: .color(red), lineWidth: 1.5)
                        ctx.draw(Text(text).font(.subheadline.bold()).foregroundColor(red), at: CGPoint(x: x + 8, y: (a + b) / 2), anchor: .leading)
                    }
                    if r > 14 { dim(x0 + gap * 0.3, y + 6, inner, "\(cm(reveal)) cm") }
                    if showsWall { dim(x1 + (size.width - x1) * 0.3, outer, inner, "\(cm(wall))") }
                }
                if let target {
                    let p = target == 0 ? CGPoint(x: x0 * 0.55, y: inner) : CGPoint(x: x0 + 4, y: y)
                    let pulse = 0.5 + 0.5 * sin(tl.date.timeIntervalSinceReferenceDate * 4), rr = 9 + 7 * pulse
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - rr, y: p.y - rr, width: 2 * rr, height: 2 * rr)), with: .color(Theme.sun.opacity(0.35)))
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - 7, y: p.y - 7, width: 14, height: 14)), with: .color(Theme.sunDeep))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

struct RevealIllustration: View {
    let step: Int
    var body: some View { RevealSection(reveal: 0.4, wall: 0.6, kind: .window, labels: false, target: step) }
}

// MARK: - Vérification

struct ReviewButtons: View {
    let onRedo: () -> Void
    let onSave: () -> Void
    var body: some View {
        HStack(spacing: 12) {
            Button(action: onRedo) { Label("Refaire", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity) }
                .buttonStyle(.candySky)
            Button(action: onSave) { Label("Enregistrer", systemImage: "checkmark").frame(maxWidth: .infinity) }
                .buttonStyle(.candySun)
        }
        .controlSize(.large)
    }
}

struct NicheReview: View {
    @State var measure: NicheMeasure
    let wallLength: Float
    let wallHeight: Float
    let onRedo: () -> Void
    let onSave: (NicheMeasure, String) -> Void
    @State private var label = ""

    private static let labels = ["Étagère encastrée", "Niche de douche", "Niche au-dessus des WC", "Renfoncement du sol au plafond"]

    var body: some View {
        VStack(spacing: 14) {
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Vérifiez la niche").font(.headline).foregroundStyle(Theme.bark)
                    NicheElevationPreview(wallLength: wallLength, wallHeight: wallHeight, left: measure.left, w: measure.w, h: measure.h, b: measure.b)
                        .frame(height: 200)
                    CmStepper(label: "Profondeur", value: $measure.d, range: 0.02...1.5, strong: true)
                    Divider()
                    CmStepper(label: "Largeur", value: $measure.w, range: 0.05...max(0.05, wallLength - measure.left))
                    CmStepper(label: "Hauteur", value: $measure.h, range: 0.05...max(0.05, wallHeight - measure.b))
                    CmStepper(label: "Depuis le sol", value: $measure.b, range: 0...max(0, wallHeight - measure.h))
                    CmStepper(label: "Depuis le coin gauche", value: $measure.left, range: 0...max(0, wallLength - measure.w))
                }
            }
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Quel type de niche ?").font(.headline).foregroundStyle(Theme.bark)
                    ForEach(Self.labels, id: \.self) { l in
                        Button { label = l } label: {
                            HStack { Text(l); Spacer(); if label == l { Image(systemName: "checkmark.circle.fill") } }
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(label == l ? CandyButtonStyle.candyLeaf : CandyButtonStyle.candySky)
                    }
                }
            }
            ReviewButtons(onRedo: onRedo) { onSave(measure, label) }
        }
        .onAppear { if label.isEmpty { label = measure.b < 0.05 && measure.h > wallHeight - 0.3 ? Self.labels[3] : Self.labels[0] } }
    }
}

struct RevealReview: View {
    let opening: WallOpeningRef
    let others: [WallOpeningRef]
    let onRedo: () -> Void
    let onSave: (Float, Float, [UUID]) -> Void
    @State private var reveal: Float
    @State private var beyond: Float = Bat3DProject.beyondFrame
    @State private var picked: Set<UUID>

    init(opening: WallOpeningRef, others: [WallOpeningRef], reveal: Float, onRedo: @escaping () -> Void, onSave: @escaping (Float, Float, [UUID]) -> Void) {
        self.opening = opening
        self.others = others.filter { $0.id != opening.id && $0.kind != .passage && $0.isShared == opening.isShared }
        self.onRedo = onRedo
        self.onSave = onSave
        _reveal = State(initialValue: reveal)
        _picked = State(initialValue: [opening.id])
    }

    var body: some View {
        VStack(spacing: 14) {
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text(opening.title).font(.headline).foregroundStyle(Theme.bark)
                    RevealSection(reveal: reveal, wall: reveal + beyond, kind: opening.kind, showsWall: !opening.isShared).frame(height: 190)
                    CmStepper(label: "Du mur au cadre", value: $reveal, range: 0.02...1.5, strong: true)
                    if !opening.isShared {
                        CmStepper(label: "Épaisseur du mur", value: Binding(get: { reveal + beyond }, set: { beyond = max(0.02, $0 - reveal) }), range: (reveal + 0.02)...2)
                        Text("Épaisseur estimée : le LiDAR ne voit pas le dehors. Corrigez-la si vous la connaissez.")
                            .font(.caption).foregroundStyle(Theme.bark.opacity(0.7))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if !others.isEmpty {
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Mêmes cotes ailleurs ?").font(.headline).foregroundStyle(Theme.bark)
                            Spacer()
                            Button(all ? "Aucune" : "Toutes") { picked = all ? [opening.id] : Set(others.map(\.id) + [opening.id]) }
                                .font(.subheadline.bold()).foregroundStyle(Theme.leaf)
                                .frame(minHeight: 44)
                        }
                        Text("Cochez les portes et fenêtres dans un mur aussi épais.")
                            .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        ForEach(others) { o in row(o) }
                    }
                }
            }
            ReviewButtons(onRedo: onRedo) { onSave(reveal, reveal + beyond, Array(picked)) }
        }
    }

    private var all: Bool { picked.count == others.count + 1 }

    private func row(_ o: WallOpeningRef) -> some View {
        let on = picked.contains(o.id)
        return Button { if on { picked.remove(o.id) } else { picked.insert(o.id) } } label: {
            HStack(spacing: 10) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(on ? Theme.leaf : Theme.bark.opacity(0.35))
                VStack(alignment: .leading, spacing: 1) {
                    Text(o.title).font(.subheadline.bold()).foregroundStyle(Theme.bark)
                    Text(o.roomName).font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
                }
                Spacer()
            }
            .padding(10)
            .frame(minHeight: 48)
            .background(on ? Theme.leaf.opacity(0.12) : Theme.sand, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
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
            func dim(_ p: CGPoint, _ q: CGPoint, _ v: Float, label at: CGPoint, _ anchor: UnitPoint) {
                var line = Path(); line.move(to: p); line.addLine(to: q)
                let t: CGFloat = 4, flat = abs(p.y - q.y) < 0.5
                for e in [p, q] {
                    line.move(to: CGPoint(x: e.x - (flat ? 0 : t), y: e.y - (flat ? t : 0)))
                    line.addLine(to: CGPoint(x: e.x + (flat ? 0 : t), y: e.y + (flat ? t : 0)))
                }
                ctx.stroke(line, with: .color(red), lineWidth: 1)
                ctx.draw(Text("\(Int((v * 100).rounded()))").font(.caption.bold()).foregroundColor(red), at: at, anchor: anchor)
            }
            if b > 0.02 {
                dim(CGPoint(x: n.midX, y: n.maxY), CGPoint(x: n.midX, y: wall.maxY), b, label: CGPoint(x: n.midX + 6, y: (n.maxY + wall.maxY) / 2), .leading)
            }
            if left > 0.02 {
                dim(CGPoint(x: wall.minX, y: n.midY), CGPoint(x: n.minX, y: n.midY), left, label: CGPoint(x: (wall.minX + n.minX) / 2, y: n.midY - 3), .bottom)
            }
        }
    }
}
