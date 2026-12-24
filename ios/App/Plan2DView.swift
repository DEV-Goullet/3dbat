import SwiftUI

/// Plan vu de dessus, coté, dessiné à partir des murs et ouvertures.
struct Plan2DView: View {
    let rooms: [RoomData]
    var showDimensions = true
    /// Grossissement et décalage à l'écran du plan ajusté au cadre (voir PlanZoom).
    var zoom: CGFloat = 1
    var offset: CGPoint = .zero

    var body: some View {
        Canvas { ctx, size in
            let walls = rooms.flatMap { $0.walls }
            guard !walls.isEmpty else {
                ctx.draw(Text("Aucun mur").foregroundColor(.secondary), at: CGPoint(x: size.width / 2, y: size.height / 2))
                return
            }
            var minX = CGFloat.greatestFiniteMagnitude, minY = CGFloat.greatestFiniteMagnitude
            var maxX = -CGFloat.greatestFiniteMagnitude, maxY = -CGFloat.greatestFiniteMagnitude
            for w in walls {
                let (a, b) = w.endpoints2D
                for p in [a, b] {
                    minX = min(minX, p.x); maxX = max(maxX, p.x)
                    minY = min(minY, p.y); maxY = max(maxY, p.y)
                }
            }
            let margin: CGFloat = 36
            let fitted = min((size.width - 2 * margin) / max(maxX - minX, 0.1),
                             (size.height - 2 * margin) / max(maxY - minY, 0.1))
            let scale = fitted * zoom
            let offX = (size.width - (maxX - minX) * fitted) / 2 * zoom + offset.x
            let offY = (size.height - (maxY - minY) * fitted) / 2 * zoom + offset.y
            // Les traits et les cotes grossissent moins vite que le plan : de près, ils laissent voir les détails.
            let stroke = min(max(zoom, 1).squareRoot(), 2.4)
            let textScale = min(1 + max(zoom - 1, 0) * 0.1, 1.4)
            func tr(_ p: CGPoint) -> CGPoint {
                CGPoint(x: offX + (p.x - minX) * scale, y: offY + (p.y - minY) * scale)
            }

            // Sols
            for room in rooms {
                for f in room.floors {
                    guard let poly = f.polygon, poly.count >= 3 else { continue }
                    var path = Path()
                    path.move(to: tr(CGPoint(x: CGFloat(poly[0][0]), y: CGFloat(poly[0][2]))))
                    for c in poly.dropFirst() { path.addLine(to: tr(CGPoint(x: CGFloat(c[0]), y: CGFloat(c[2])))) }
                    path.closeSubpath()
                    ctx.fill(path, with: .color(Theme.sky.opacity(0.25)))
                }
            }

            // Mobilier repéré par le scan : contour en pointillé, à part du bâti
            for room in rooms {
                for o in room.objects {
                    guard let path = objectOutline(o, tr) else { continue }
                    ctx.fill(path, with: .color(Theme.sun.opacity(0.12)))
                    ctx.stroke(path, with: .color(Theme.sun.opacity(0.8)), style: StrokeStyle(lineWidth: 1.2, dash: [4, 3]))
                }
            }

            // Murs
            for w in walls {
                let (a, b) = w.endpoints2D
                var path = Path()
                path.move(to: tr(a)); path.addLine(to: tr(b))
                ctx.stroke(path, with: .color(Color(red: 0.36, green: 0.23, blue: 0.1)), style: StrokeStyle(lineWidth: 5 * stroke, lineCap: .round))
            }

            // Ouvertures
            for room in rooms {
                for (list, color) in [(room.doors, Color.orange), (room.windows, Color.cyan), (room.openings, Color.green)] {
                    for s in list {
                        let (a, b) = s.endpoints2D
                        var path = Path()
                        path.move(to: tr(a)); path.addLine(to: tr(b))
                        ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 6 * stroke, lineCap: .butt))
                    }
                }
            }

            // Noms des pièces (prioritaires), puis cotes sans chevauchement
            var placed: [CGRect] = []
            func fits(_ r: CGRect) -> Bool {
                // Plan grossi : les textes hors du cadre gardent leur place, pour que rien ne change en le déplaçant.
                guard zoom > 1 || CGRect(origin: .zero, size: size).contains(r) else { return false }
                if placed.contains(where: { $0.insetBy(dx: -2, dy: -2).intersects(r) }) { return false }
                placed.append(r)
                return true
            }
            for room in rooms where !room.walls.isEmpty {
                var c: CGPoint
                if let poly = room.floors.compactMap({ $0.polygon }).first(where: { $0.count >= 3 }) {
                    let pts = poly.map { tr(CGPoint(x: CGFloat($0[0]), y: CGFloat($0[2]))) }
                    c = CGPoint(x: pts.map(\.x).reduce(0, +) / CGFloat(pts.count), y: pts.map(\.y).reduce(0, +) / CGFloat(pts.count))
                } else {
                    let pts = room.walls.map { tr(CGPoint(x: CGFloat($0.center.x), y: CGFloat($0.center.z))) }
                    c = CGPoint(x: pts.map(\.x).reduce(0, +) / CGFloat(pts.count), y: pts.map(\.y).reduce(0, +) / CGFloat(pts.count))
                }
                let name = RoomNameLabel(room.name, at: c, walls: room.walls.map { (tr($0.endpoints2D.0), tr($0.endpoints2D.1)) })
                if fits(name.frame) { name.draw(in: ctx) }
            }
            if showDimensions {
                for w in walls.sorted(by: { $0.width > $1.width }) where w.width >= 0.4 {
                    let (a, b) = w.endpoints2D
                    let pa = tr(a), pb = tr(b)
                    let mid = CGPoint(x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2)
                    let dx = pb.x - pa.x, dy = pb.y - pa.y
                    let len = max(sqrt(dx * dx + dy * dy), 0.001)
                    if len < 34 { continue }
                    let text = fmt(w.width, "m")
                    let tw = (CGFloat(text.count) * 5.6 + 6) * textScale, th = 14 * textScale
                    // Écart au mur selon son inclinaison : le texte ne mord jamais sur le trait.
                    let gap = 2.5 * stroke + 1.5 + (abs(dy) * tw + abs(dx) * th) / len / 2
                    var done = false
                    for side in [CGFloat(1), -1] where !done {
                        let p = CGPoint(x: mid.x - dy / len * gap * side, y: mid.y + dx / len * gap * side)
                        if fits(CGRect(x: p.x - tw / 2, y: p.y - th / 2, width: tw, height: th)) {
                            ctx.draw(Text(text).font(.system(size: 10 * textScale, weight: .bold)).foregroundColor(Color(red: 0.88, green: 0.11, blue: 0.28)), at: p)
                            done = true
                        }
                    }
                }
            }
        }
    }
}

/// Contour d'un meuble vu de dessus.
private func objectOutline(_ o: ObjectData, _ tr: (CGPoint) -> CGPoint) -> Path? {
    let t = o.transform
    guard t.count == 16 else { return nil }
    let rx = CGFloat(t[0]), rz = CGFloat(t[2])
    let l: CGFloat = max(hypot(rx, rz), 0.0001)
    let ux: CGFloat = rx / l, uz: CGFloat = rz / l
    let cx = CGFloat(t[12]), cz = CGFloat(t[14])
    let hw = CGFloat(o.width) / 2, hd = CGFloat(o.depth) / 2
    let offsets: [(CGFloat, CGFloat)] = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
    var pts: [CGPoint] = []
    for (a, b) in offsets {
        let x: CGFloat = cx + ux * a - uz * b
        let y: CGFloat = cz + uz * a + ux * b
        pts.append(tr(CGPoint(x: x, y: y)))
    }
    var path = Path()
    path.addLines(pts)
    path.closeSubpath()
    return path
}

/// Nom d'une pièce sur un plan, sur deux lignes quand la pièce est trop étroite pour le tenir sur une seule.
struct RoomNameLabel {
    private let lines: [String]
    private let center: CGPoint

    init(_ name: String, at center: CGPoint, walls: [(CGPoint, CGPoint)]) {
        self.center = center
        var left = -CGFloat.infinity, right = CGFloat.infinity
        for (a, b) in walls where (a.y - center.y) * (b.y - center.y) < 0 {
            let x = a.x + (b.x - a.x) * (center.y - a.y) / (b.y - a.y) - center.x
            if x < 0 { left = max(left, x) } else { right = min(right, x) }
        }
        let words = name.split(separator: " ").map(String.init)
        guard Self.width(name) > 2 * min(-left, right), words.count > 1 else { lines = [name]; return }
        let cuts = (1..<words.count).map { [words[..<$0].joined(separator: " "), words[$0...].joined(separator: " ")] }
        lines = cuts.min { max($0[0].count, $0[1].count) < max($1[0].count, $1[1].count) } ?? [name]
    }

    private static func width(_ text: String) -> CGFloat { CGFloat(text.count) * 7 + 16 }

    var frame: CGRect {
        let w = lines.map(Self.width).max() ?? 0, h = CGFloat(lines.count) * 14 + 6
        return CGRect(x: center.x - w / 2, y: center.y - h / 2, width: w, height: h)
    }

    func draw(in ctx: GraphicsContext) {
        for (i, line) in lines.enumerated() {
            let y = center.y + (CGFloat(i) - CGFloat(lines.count - 1) / 2) * 14
            ctx.draw(Text(line).font(.caption.bold()).foregroundColor(Theme.skyInk), at: CGPoint(x: center.x, y: y))
        }
    }
}
