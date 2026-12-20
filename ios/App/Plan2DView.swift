import SwiftUI

/// Plan vu de dessus, coté, dessiné à partir des murs et ouvertures.
struct Plan2DView: View {
    let rooms: [RoomData]
    var showDimensions = true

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
            let scale = min((size.width - 2 * margin) / max(maxX - minX, 0.1),
                            (size.height - 2 * margin) / max(maxY - minY, 0.1))
            let offX = (size.width - (maxX - minX) * scale) / 2
            let offY = (size.height - (maxY - minY) * scale) / 2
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

            // Murs
            for w in walls {
                let (a, b) = w.endpoints2D
                var path = Path()
                path.move(to: tr(a)); path.addLine(to: tr(b))
                ctx.stroke(path, with: .color(Color(red: 0.36, green: 0.23, blue: 0.1)), style: StrokeStyle(lineWidth: 5, lineCap: .round))
            }

            // Ouvertures
            for room in rooms {
                for (list, color) in [(room.doors, Color.orange), (room.windows, Color.cyan), (room.openings, Color.green)] {
                    for s in list {
                        let (a, b) = s.endpoints2D
                        var path = Path()
                        path.move(to: tr(a)); path.addLine(to: tr(b))
                        ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 6, lineCap: .butt))
                    }
                }
            }

            // Cotes
            if showDimensions {
                for w in walls {
                    let (a, b) = w.endpoints2D
                    let pa = tr(a), pb = tr(b)
                    let mid = CGPoint(x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2)
                    let dx = pb.x - pa.x, dy = pb.y - pa.y
                    let len = max(sqrt(dx * dx + dy * dy), 0.001)
                    let normal = CGPoint(x: -dy / len * 14, y: dx / len * 14)
                    let label = Text(fmt(w.width, "m")).font(.system(size: 10, weight: .medium)).foregroundColor(Color(red: 0.88, green: 0.11, blue: 0.28))
                    ctx.draw(label, at: CGPoint(x: mid.x + normal.x, y: mid.y + normal.y))
                }
            }

            // Noms des pièces
            for room in rooms where !room.walls.isEmpty {
                let pts = room.walls.map { tr(CGPoint(x: CGFloat($0.center.x), y: CGFloat($0.center.z))) }
                let c = CGPoint(x: pts.map(\.x).reduce(0, +) / CGFloat(pts.count),
                                y: pts.map(\.y).reduce(0, +) / CGFloat(pts.count))
                ctx.draw(Text(room.name).font(.caption.bold()).foregroundColor(.secondary), at: c)
            }
        }
    }
}
