import SwiftUI

// Infographies de l'aide visuelle, dessinées dans un repère de 320 unités de large puis mises à l'échelle.

struct HelpDrawing: View {
    let topic: HelpTopic
    /// Étape en cours : son numéro est entouré d'un halo animé
    var current: Int?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Couleur d'un numéro. Les trois premières sont celles des repères posés dans l'image pendant la mesure.
    static func color(_ i: Int) -> Color {
        [Color(red: 0.36, green: 0.80, blue: 0.45), Color(red: 1, green: 0.82, blue: 0.2), Color(red: 1, green: 0.62, blue: 0.26), Color(red: 0.55, green: 0.82, blue: 0.87)][i % 4]
    }

    private var height: CGFloat {
        switch topic {
        case .reveal: return 292
        case .recess: return 156
        default: return 200
        }
    }

    var body: some View {
        TimelineView(.animation(paused: current == nil || reduceMotion)) { tl in
            Canvas { ctx, size in
                let k = size.width / 320
                ctx.scaleBy(x: k, y: k)
                let pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * sin(tl.date.timeIntervalSinceReferenceDate * 4)
                draw(HelpSketch(ctx: ctx, current: current, pulse: pulse))
            }
        }
        .aspectRatio(320 / height, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private func draw(_ s: HelpSketch) {
        switch topic {
        case .room: room(s)
        case .locate: locate(s)
        case .details: details(s)
        case .measure: measure(s)
        case .recess: recess(s)
        case .niche: niche(s)
        case .reveal(let kind): reveal(s, kind)
        case .orbit: orbit(s)
        case .turntable: turntable(s)
        case .placement: placement(s)
        }
    }

    // MARK: Pièces, vues de dessus

    private func room(_ s: HelpSketch) {
        s.rect(CGRect(x: 196, y: 28, width: 106, height: 150), fill: .white, stroke: HelpSketch.wall.opacity(0.45), width: 3, dash: [7, 6])
        s.rect(CGRect(x: 20, y: 28, width: 176, height: 150), fill: .white, stroke: HelpSketch.wall, width: 6)
        s.line([p(196, 118), p(196, 156)], .white, 8)
        s.line([p(82, 28), p(136, 28)], HelpSketch.glass, 6)
        var loop = Path()
        loop.move(to: p(52, 146))
        loop.addArc(tangent1End: p(52, 66), tangent2End: p(166, 66), radius: 18)
        loop.addArc(tangent1End: p(166, 66), tangent2End: p(166, 146), radius: 18)
        loop.addArc(tangent1End: p(166, 146), tangent2End: p(110, 146), radius: 18)
        loop.addLine(to: p(126, 146))
        s.ctx.stroke(loop, with: .color(Theme.sunDeep), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [6, 5]))
        s.head(at: p(122, 146), angle: .pi, Theme.sunDeep)
        s.cone(from: p(109, 64), angle: -.pi / 2, length: 34, spread: 0.45)
        s.phoneTop(at: p(109, 66), angle: -.pi / 2)
        s.text("Vous tournez ici", p(109, 106), 12)
        s.text("Pièce voisine", p(249, 74), 12)
        s.arrow(p(176, 137), p(226, 137), Theme.sunDeep)
        s.badge(0, p(52, 146)); s.badge(1, p(148, 48)); s.badge(2, p(107, 146)); s.badge(3, p(243, 137))
    }

    private func locate(_ s: HelpSketch) {
        s.rect(CGRect(x: 196, y: 28, width: 106, height: 150), fill: .white, stroke: HelpSketch.wall.opacity(0.45), width: 3, dash: [7, 6])
        s.rect(CGRect(x: 20, y: 28, width: 176, height: 150), fill: Theme.sky.opacity(0.22), stroke: HelpSketch.wall, width: 6)
        s.line([p(196, 118), p(196, 156)], .white, 8)
        // canapé et table basse
        s.rect(CGRect(x: 40, y: 38, width: 76, height: 26), fill: Theme.sun.opacity(0.35), stroke: Theme.sunDeep, width: 1.5, radius: 5)
        s.line([p(46, 46), p(110, 46)], Theme.sunDeep, 1.5)
        s.cone(from: p(92, 124), angle: -.pi / 2 - 0.2, length: 66, spread: 0.5)
        s.phoneTop(at: p(92, 126), angle: -.pi / 2 - 0.2)
        s.text("Déjà scannée", p(100, 162), 12)
        s.text("À scanner", p(249, 74), 12)
        s.arrow(p(176, 137), p(226, 137), Theme.sunDeep)
        s.badge(0, p(118, 126)); s.badge(1, p(78, 78)); s.badge(2, p(243, 137))
    }

    private func placement(_ s: HelpSketch) {
        s.rect(CGRect(x: 20, y: 24, width: 134, height: 152), fill: Theme.sand2, stroke: Theme.bark.opacity(0.7), width: 5)
        s.text("Plan existant", p(84, 60), 12)
        s.rect(CGRect(x: 154, y: 74, width: 88, height: 96), fill: .clear, stroke: Theme.skyDeep.opacity(0.6), width: 2, dash: [5, 5])
        s.line([p(154, 106), p(154, 134)], HelpSketch.door, 7)
        s.rect(CGRect(x: 208, y: 34, width: 88, height: 96), fill: Theme.sky.opacity(0.45), stroke: Theme.skyDeep, width: 5)
        s.line([p(208, 66), p(208, 94)], HelpSketch.door, 7)
        s.arrow(p(238, 90), p(182, 126), Theme.sunDeep)
        // quart de tour
        var turn = Path()
        turn.addArc(center: p(270, 60), radius: 15, startAngle: .degrees(-200), endAngle: .degrees(20), clockwise: false)
        s.ctx.stroke(turn, with: .color(Theme.skyInk), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
        s.head(at: p(284, 67), angle: .pi * 0.58, Theme.skyInk)
        s.badge(0, p(252, 98)); s.badge(1, p(136, 120)); s.badge(2, p(270, 62))
    }

    private func details(_ s: HelpSketch) {
        let front: CGFloat = 78
        let wall = [p(0, 26), p(320, 26), p(320, front), p(206, front), p(206, 44), p(114, 44), p(114, front), p(0, front)]
        s.poly(wall, fill: HelpSketch.stone, stroke: Theme.bark, width: 2)
        s.text("Mur vu de dessus", p(8, 13), 12, anchor: .leading)
        s.cone(from: p(96, 150), angle: -1.05, length: 92, spread: 0.32)
        s.cone(from: p(224, 150), angle: -.pi + 1.05, length: 92, spread: 0.32)
        s.line([p(114, front), p(114, 44), p(206, 44), p(206, front)], Theme.bark, 6)
        s.line([p(114, front), p(114, 44), p(206, 44), p(206, front)], .white, 3)
        s.text("Niche", p(160, 92), 12)
        s.phoneTop(at: p(96, 152), angle: -1.05)
        s.phoneTop(at: p(224, 152), angle: -.pi + 1.05)
        var sweep = Path()
        sweep.move(to: p(112, 162)); sweep.addQuadCurve(to: p(202, 164), control: p(157, 190))
        s.ctx.stroke(sweep, with: .color(Theme.sunDeep), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [6, 5]))
        s.head(at: p(206, 161), angle: -0.6, Theme.sunDeep)
        s.dimension(p(282, front + 3), p(282, 152), "1 m", labelAt: p(290, 115), anchor: .leading)
        s.badge(0, p(262, 115)); s.badge(1, p(157, 174)); s.badge(2, p(160, 58))
    }

    // MARK: Murs, vus de face

    private func measure(_ s: HelpSketch) {
        s.wallFace(CGRect(x: 0, y: 0, width: 320, height: 172))
        let w = CGRect(x: 92, y: 44, width: 130, height: 75)
        s.window(w)
        s.line([p(w.minX, w.maxY), p(w.maxX, w.maxY), p(w.maxX, w.minY)], Theme.sunDeep, 3)
        s.pill("1,30 m", p(w.midX, w.maxY + 17))
        s.pill("75 cm", p(w.maxX + 32, w.midY))
        s.reticle(p(w.maxX, w.minY))
        s.point(0, p(w.minX, w.maxY), badge: p(w.minX - 20, w.maxY + 16))
        s.point(1, p(w.maxX, w.maxY), badge: p(w.maxX + 20, w.maxY + 16))
        s.point(2, p(w.maxX, w.minY), badge: p(w.maxX + 30, w.minY - 22))
    }

    private func niche(_ s: HelpSketch) {
        s.room(back: CGRect(x: 44, y: 18, width: 232, height: 132))
        let n = CGRect(x: 138, y: 46, width: 88, height: 60)
        s.nicheHole(n, inset: 15)
        s.text("Sol", p(160, 178), 12)
        s.arrow(p(n.maxX - 2, n.maxY - 2), p(n.maxX - 14, n.maxY - 14), HelpSketch.red, 2)
        s.point(0, p(44, 150), badge: p(66, 170))
        s.point(1, p(n.minX, n.maxY), badge: p(n.minX - 21, n.maxY + 16))
        s.point(2, p(n.maxX, n.minY), badge: p(n.maxX + 21, n.minY - 14))
        s.badge(3, p(n.midX, n.midY))
    }

    private func reveal(_ s: HelpSketch, _ kind: WallOpeningRef.Kind) {
        // de face
        s.wallFace(CGRect(x: 0, y: 0, width: 320, height: 158))
        let outer = CGRect(x: 112, y: 22, width: 118, height: kind == .window ? 106 : 136)
        let frame = s.embrasure(outer, inset: 24, kind: kind)
        if kind == .window {
            let c = p(frame.midX + 18, frame.midY)
            s.line([p(c.x - 8, c.y - 8), p(c.x + 8, c.y + 8)], HelpSketch.red, 3.5)
            s.line([p(c.x - 8, c.y + 8), p(c.x + 8, c.y - 8)], HelpSketch.red, 3.5)
            s.line([p(c.x + 12, c.y), p(246, c.y)], HelpSketch.red, 1.5)
            s.text("Pas la vitre", p(250, c.y), 12, HelpSketch.red, anchor: .leading)
        }
        s.point(0, p(82, 84), badge: p(60, 68))
        s.point(1, p(frame.minX + 3, 84), badge: p(frame.minX - 48 + 26, 112))
        // de dessus
        s.text("Vu de dessus", p(10, 183), 12, anchor: .leading)
        s.text(kind == .window ? "Dehors" : "Autre côté", p(171, 183), 11, Theme.bark.opacity(0.65))
        let inner: CGFloat = 256, back: CGFloat = 192
        for r in [CGRect(x: 0, y: back, width: 112, height: inner - back), CGRect(x: 230, y: back, width: 90, height: inner - back)] {
            s.rect(r, fill: HelpSketch.stone, stroke: Theme.bark, width: 1.5)
        }
        let y: CGFloat = kind == .passage ? back : back + 12
        if kind != .passage {
            s.rect(CGRect(x: 112, y: y - 4, width: 118, height: 8), fill: kind == .window ? HelpSketch.glass : HelpSketch.wood)
        }
        for x in [CGFloat(112), 222] where kind != .passage { s.rect(CGRect(x: x, y: y - 6, width: 8, height: 12), fill: Theme.skyInk) }
        s.dimension(p(155, y + 8), p(155, inner), "Profondeur", labelAt: p(161, (y + inner) / 2 + 3), anchor: .leading)
        s.text("Vous êtes ici", p(171, 272), 11, Theme.bark.opacity(0.65))
        s.point(0, p(82, inner), badge: p(60, 269))
        s.point(1, p(116, y + 6), badge: p(137, y + 25))
    }

    private func recess(_ s: HelpSketch) {
        // plan, avec le mur choisi
        s.rect(CGRect(x: 14, y: 40, width: 78, height: 76), fill: Theme.sky.opacity(0.22), stroke: HelpSketch.wall, width: 5)
        s.line([p(14, 40), p(92, 40)], Theme.sun, 9)
        s.text("Le mur", p(53, 138), 12)
        for x in [CGFloat(112), 216] { s.rect(CGRect(x: x, y: 36, width: 94, height: 84), fill: HelpSketch.plaster, stroke: Theme.bark.opacity(0.5), width: 1.5) }
        s.nicheHole(CGRect(x: 132, y: 54, width: 54, height: 42), inset: 10)
        s.text("Niche", p(159, 138), 12)
        _ = s.embrasure(CGRect(x: 232, y: 46, width: 62, height: 60), inset: 12, kind: .window)
        s.text("Mur épais", p(263, 138), 12)
        s.line([p(159, 30), p(159, 18), p(263, 18), p(263, 30)], Theme.bark.opacity(0.5), 1.5)
        s.badge(0, p(53, 18)); s.badge(1, p(211, 18))
    }

    // MARK: Objets

    private func orbit(_ s: HelpSketch) {
        func ring(_ c: CGPoint, _ rx: CGFloat, _ ry: CGFloat, _ color: Color) {
            s.ctx.stroke(Path(ellipseIn: CGRect(x: c.x - rx, y: c.y - ry, width: 2 * rx, height: 2 * ry)), with: .color(color),
                         style: StrokeStyle(lineWidth: 2.5, dash: [6, 5]))
        }
        ring(p(160, 122), 128, 54, Theme.sunDeep)
        ring(p(160, 52), 92, 30, Theme.skyDeep.opacity(0.7))
        // boîte de cadrage, puis meuble
        s.box(CGRect(x: 116, y: 74, width: 70, height: 78), depth: p(26, -18), fill: Theme.sky.opacity(0.12), stroke: Theme.skyDeep, dash: [4, 4])
        s.box(CGRect(x: 124, y: 86, width: 54, height: 62), depth: p(20, -14), fill: Color(red: 0.83, green: 0.68, blue: 0.5), stroke: Theme.bark)
        s.line([p(124, 107), p(178, 107)], Theme.bark, 1); s.line([p(124, 128), p(178, 128)], Theme.bark, 1)
        s.phoneFront(at: p(42, 98)); s.phoneFront(at: p(80, 164)); s.phoneFront(at: p(278, 98))
        s.head(at: p(172, 176), angle: 0, Theme.sunDeep)
        s.head(at: p(160, 22), angle: .pi, Theme.skyDeep)
        s.badge(0, p(151, 118)); s.badge(1, p(212, 56)); s.badge(2, p(226, 168)); s.badge(3, p(76, 40))
    }

    private func turntable(_ s: HelpSketch) {
        s.rect(CGRect(x: 266, y: 34, width: 40, height: 128), fill: .white, stroke: Theme.bark.opacity(0.6), width: 2)
        s.line([p(8, 162), p(312, 162)], Theme.bark, 3)
        s.poly([p(48, 118), p(34, 160), p(62, 160)], fill: HelpSketch.stone, stroke: Theme.bark, width: 1.5)
        s.cone(from: p(54, 104), angle: 0, length: 118, spread: 0.3)
        s.rect(CGRect(x: 42, y: 86, width: 9, height: 36), fill: Theme.skyInk, stroke: .white, width: 1, radius: 3)
        s.ctx.fill(Path(ellipseIn: CGRect(x: 142, y: 146, width: 100, height: 18)), with: .color(HelpSketch.stone))
        s.ctx.stroke(Path(ellipseIn: CGRect(x: 142, y: 146, width: 100, height: 18)), with: .color(Theme.bark), lineWidth: 1.5)
        s.box(CGRect(x: 168, y: 92, width: 40, height: 60), depth: p(12, -9), fill: Color(red: 0.83, green: 0.68, blue: 0.5), stroke: Theme.bark)
        // sens de rotation
        var turn = Path()
        turn.move(to: p(150, 170)); turn.addQuadCurve(to: p(228, 171), control: p(190, 184))
        s.ctx.stroke(turn, with: .color(Theme.sunDeep), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
        s.head(at: p(232, 169), angle: -0.35, Theme.sunDeep)
        s.dimension(p(48, 60), p(188, 60), "50 cm à 1 m", labelAt: p(118, 48), anchor: .center)
        s.text("Fond uni", p(286, 22), 12)
        s.badge(0, p(22, 100)); s.badge(1, p(188, 122)); s.badge(2, p(286, 98)); s.badge(3, p(250, 178))
    }
}

private func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }

/// Petits éléments communs à tous les dessins.
struct HelpSketch {
    let ctx: GraphicsContext
    let current: Int?
    let pulse: Double

    static let wall = Color(red: 0.36, green: 0.23, blue: 0.1)
    static let stone = Color(red: 0.80, green: 0.76, blue: 0.69)
    static let plaster = Color(red: 1, green: 0.99, blue: 0.95)
    static let glass = Color(red: 0.66, green: 0.86, blue: 0.92)
    static let wood = Color(red: 0.65, green: 0.45, blue: 0.27)
    static let door = Color.orange
    static let red = Color(red: 0.88, green: 0.11, blue: 0.28)

    func path(_ pts: [CGPoint], closed: Bool = false) -> Path {
        var path = Path()
        path.addLines(pts)
        if closed { path.closeSubpath() }
        return path
    }

    func line(_ pts: [CGPoint], _ color: Color, _ width: CGFloat) {
        ctx.stroke(path(pts), with: .color(color), style: StrokeStyle(lineWidth: width, lineJoin: .round))
    }

    func poly(_ pts: [CGPoint], fill: Color, stroke: Color? = nil, width: CGFloat = 1) {
        ctx.fill(path(pts, closed: true), with: .color(fill))
        if let stroke { ctx.stroke(path(pts, closed: true), with: .color(stroke), style: StrokeStyle(lineWidth: width, lineJoin: .round)) }
    }

    func rect(_ r: CGRect, fill: Color, stroke: Color? = nil, width: CGFloat = 1, dash: [CGFloat] = [], radius: CGFloat = 0) {
        let path = Path(roundedRect: r, cornerRadius: radius)
        ctx.fill(path, with: .color(fill))
        if let stroke { ctx.stroke(path, with: .color(stroke), style: StrokeStyle(lineWidth: width, dash: dash)) }
    }

    func text(_ t: String, _ at: CGPoint, _ size: CGFloat, _ color: Color = Theme.bark, anchor: UnitPoint = .center) {
        ctx.draw(Text(t).font(.system(size: size, weight: .semibold, design: .rounded)).foregroundColor(color), at: at, anchor: anchor)
    }

    func pill(_ t: String, _ at: CGPoint) {
        let w = CGFloat(t.count) * 7 + 12
        rect(CGRect(x: at.x - w / 2, y: at.y - 10, width: w, height: 20), fill: .white, stroke: Theme.line, width: 1, radius: 10)
        text(t, at, 12, Theme.skyInk)
    }

    // MARK: Repères numérotés

    func badge(_ i: Int, _ at: CGPoint) {
        func circle(_ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: at.x - r, y: at.y - r, width: 2 * r, height: 2 * r)) }
        if i == current { ctx.fill(circle(15 + 6 * pulse), with: .color(Theme.sun.opacity(0.35))) }
        ctx.fill(circle(13), with: .color(.white))
        ctx.fill(circle(11), with: .color(HelpDrawing.color(i)))
        text("\(i + 1)", at, 13)
    }

    /// Point exact à viser, avec son numéro juste à côté pour ne pas le cacher.
    func point(_ i: Int, _ at: CGPoint, badge b: CGPoint) {
        line([at, b], Theme.bark, 1.5)
        ctx.fill(Path(ellipseIn: CGRect(x: at.x - 6, y: at.y - 6, width: 12, height: 12)), with: .color(Theme.bark))
        ctx.fill(Path(ellipseIn: CGRect(x: at.x - 4, y: at.y - 4, width: 8, height: 8)), with: .color(HelpDrawing.color(i)))
        badge(i, b)
    }

    func reticle(_ at: CGPoint) {
        let c = Path(ellipseIn: CGRect(x: at.x - 16, y: at.y - 16, width: 32, height: 32))
        ctx.stroke(c, with: .color(Theme.bark.opacity(0.45)), lineWidth: 5)
        ctx.stroke(c, with: .color(Theme.reticleAligned), lineWidth: 3)
    }

    // MARK: Flèches et cotes

    /// Pointe de flèche dirigée selon `angle` (0 vers la droite, sens des aiguilles d'une montre).
    func head(at tip: CGPoint, angle: CGFloat, _ color: Color, size: CGFloat = 9) {
        let a = p(tip.x + size * cos(angle), tip.y + size * sin(angle))
        let l = p(tip.x + size * 0.7 * cos(angle + 2.2), tip.y + size * 0.7 * sin(angle + 2.2))
        let r = p(tip.x + size * 0.7 * cos(angle - 2.2), tip.y + size * 0.7 * sin(angle - 2.2))
        ctx.fill(path([a, l, r], closed: true), with: .color(color))
    }

    func arrow(_ a: CGPoint, _ b: CGPoint, _ color: Color, _ width: CGFloat = 3) {
        line([a, b], color, width)
        head(at: b, angle: atan2(b.y - a.y, b.x - a.x), color, size: width * 2.8)
    }

    func dimension(_ a: CGPoint, _ b: CGPoint, _ label: String, labelAt: CGPoint, anchor: UnitPoint) {
        line([a, b], Self.red, 1.5)
        let flat = abs(a.y - b.y) < 0.5
        for e in [a, b] {
            line(flat ? [p(e.x, e.y - 5), p(e.x, e.y + 5)] : [p(e.x - 5, e.y), p(e.x + 5, e.y)], Self.red, 1.5)
        }
        text(label, labelAt, 12, Self.red, anchor: anchor)
    }

    // MARK: iPhone

    /// Champ vu par la caméra
    func cone(from o: CGPoint, angle: CGFloat, length: CGFloat, spread: CGFloat) {
        let l = length / cos(spread)
        let pts = [o, p(o.x + l * cos(angle - spread), o.y + l * sin(angle - spread)), p(o.x + l * cos(angle + spread), o.y + l * sin(angle + spread))]
        ctx.fill(path(pts, closed: true), with: .color(Theme.sky.opacity(0.28)))
    }

    /// iPhone tenu debout, vu de dessus, tourné vers `angle`
    func phoneTop(at c: CGPoint, angle: CGFloat) {
        var t = ctx
        t.translateBy(x: c.x, y: c.y)
        t.rotate(by: .radians(Double(angle)))
        let body = Path(roundedRect: CGRect(x: -4, y: -11, width: 8, height: 22), cornerRadius: 3)
        t.fill(body, with: .color(Theme.skyInk))
        t.stroke(body, with: .color(.white), lineWidth: 1)
    }

    /// iPhone vu de face
    func phoneFront(at c: CGPoint) {
        rect(CGRect(x: c.x - 9, y: c.y - 16, width: 18, height: 32), fill: Theme.skyInk, stroke: .white, width: 1.5, radius: 4)
        rect(CGRect(x: c.x - 6.5, y: c.y - 12, width: 13, height: 24), fill: Theme.sky, radius: 1.5)
    }

    // MARK: Murs et volumes

    /// Mur de face, avec le sol dessous
    func wallFace(_ r: CGRect) {
        ctx.fill(Path(r), with: .color(Self.plaster))
        ctx.fill(Path(CGRect(x: r.minX, y: r.maxY, width: r.width, height: 14)), with: .color(Self.stone.opacity(0.6)))
        line([p(r.minX, r.maxY), p(r.maxX, r.maxY)], Theme.bark, 2.5)
    }

    /// Pièce en perspective : mur du fond, côtés, sol et plafond
    func room(back b: CGRect) {
        let f = CGRect(x: 0, y: -8, width: 320, height: 208)
        poly([p(f.minX, f.maxY), p(b.minX, b.maxY), p(b.maxX, b.maxY), p(f.maxX, f.maxY)], fill: Self.stone.opacity(0.65))
        for (x, bx) in [(f.minX, b.minX), (f.maxX, b.maxX)] {
            poly([p(x, f.minY), p(bx, b.minY), p(bx, b.maxY), p(x, f.maxY)], fill: Color(red: 0.93, green: 0.92, blue: 0.87))
            line([p(x, f.minY), p(bx, b.minY)], Theme.bark.opacity(0.5), 1.5)
            line([p(x, f.maxY), p(bx, b.maxY)], Theme.bark, 2)
        }
        rect(b, fill: Self.plaster, stroke: Theme.bark, width: 2)
    }

    /// Creux vu de face : bord, puis fond en retrait. Renvoie le fond.
    @discardableResult
    private func hole(_ r: CGRect, back: CGRect) -> CGRect {
        ctx.fill(Path(r), with: .color(Color(red: 0.89, green: 0.86, blue: 0.80)))
        poly([p(r.minX, r.minY), p(r.maxX, r.minY), p(back.maxX, back.minY), p(back.minX, back.minY)], fill: Color(red: 0.78, green: 0.74, blue: 0.67))
        for (a, b) in [(p(r.minX, r.minY), p(back.minX, back.minY)), (p(r.maxX, r.minY), p(back.maxX, back.minY)),
                       (p(r.minX, r.maxY), p(back.minX, back.maxY)), (p(r.maxX, r.maxY), p(back.maxX, back.maxY))] {
            line([a, b], Theme.bark.opacity(0.5), 1)
        }
        return back
    }

    func nicheHole(_ r: CGRect, inset: CGFloat) {
        let back = hole(r, back: r.insetBy(dx: inset, dy: inset))
        rect(back, fill: Color(red: 0.84, green: 0.80, blue: 0.74), stroke: Theme.bark.opacity(0.5), width: 1)
        ctx.stroke(Path(r), with: .color(Theme.bark), lineWidth: 2)
    }

    /// Fenêtre, porte ou passage au fond d'un mur épais. Renvoie le cadre.
    func embrasure(_ r: CGRect, inset: CGFloat, kind: WallOpeningRef.Kind) -> CGRect {
        let back = kind == .window ? r.insetBy(dx: inset, dy: inset * 0.8)
            : CGRect(x: r.minX + inset, y: r.minY + inset * 0.7, width: r.width - 2 * inset, height: r.height - inset * 1.2)
        hole(r, back: back)
        switch kind {
        case .window: window(back)
        case .door:
            rect(back, fill: Self.wood.opacity(0.75), stroke: Theme.skyInk, width: 5)
            ctx.fill(Path(ellipseIn: CGRect(x: back.maxX - 14, y: back.midY, width: 6, height: 6)), with: .color(Theme.bark))
        case .passage: rect(back, fill: Theme.sky.opacity(0.3), stroke: Theme.bark.opacity(0.5), width: 1)
        }
        ctx.stroke(Path(r), with: .color(Theme.bark), lineWidth: 2)
        return back
    }

    func window(_ r: CGRect) {
        rect(r, fill: Self.glass.opacity(0.7), stroke: Theme.skyInk, width: 5)
        line([p(r.midX, r.minY), p(r.midX, r.maxY)], Theme.skyInk, 4)
    }

    func box(_ f: CGRect, depth d: CGPoint, fill: Color, stroke: Color, dash: [CGFloat] = []) {
        let style = StrokeStyle(lineWidth: 1.5, lineJoin: .round, dash: dash)
        let top = path([p(f.minX, f.minY), p(f.minX + d.x, f.minY + d.y), p(f.maxX + d.x, f.minY + d.y), p(f.maxX, f.minY)], closed: true)
        let side = path([p(f.maxX, f.minY), p(f.maxX + d.x, f.minY + d.y), p(f.maxX + d.x, f.maxY + d.y), p(f.maxX, f.maxY)], closed: true)
        for face in [top, side, Path(f)] {
            ctx.fill(face, with: .color(fill))
            ctx.stroke(face, with: .color(stroke), style: style)
        }
    }
}
