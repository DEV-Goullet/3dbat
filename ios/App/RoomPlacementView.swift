import SwiftUI
import simd

/// Pièces à placer sur le plan.
struct PlacementTask: Identifiable {
    let id = UUID()
    let rooms: Set<UUID>
}

/// Placement à la main de pièces scannées sans repère commun : on les fait glisser contre le plan existant.
struct RoomPlacementView: View {
    let onSave: (Placement) -> Void
    @Environment(\.dismiss) private var dismiss

    private let fixed: [RoomData]
    private let moving: [RoomData]
    private let center: SIMD3<Float>
    private let storey: Float
    @State private var angle: Float = 0
    @State private var shift = SIMD3<Float>.zero
    @State private var drag = SIMD3<Float>.zero
    @State private var level = 0
    @State private var showHelp = false

    init(rooms: [RoomData], moving ids: Set<UUID>, onSave: @escaping (Placement) -> Void) {
        fixed = rooms.filter { !ids.contains($0.id) }
        moving = rooms.filter { ids.contains($0.id) }
        center = RoomAlignment.center(rooms.filter { ids.contains($0.id) })
        // Hauteur d'un étage : la plus grande hauteur sous plafond, plus l'épaisseur du plancher
        storey = (rooms.flatMap(\.walls).map(\.height).max() ?? 2.5) + 0.25
        self.onSave = onSave
    }

    private var step: Placement {
        Placement(turning: angle, around: center, then: shift + drag + SIMD3(0, Float(level) * storey, 0))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Placer les pièces").font(.title.bold()).foregroundStyle(Theme.skyInk)
                    Text("Faites glisser les pièces bleues à leur place. Une porte commune s'accroche toute seule.")
                        .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                HelpButton(isPresented: $showHelp)
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.headline).frame(width: 44, height: 44).background(.white, in: Circle())
                }
                .accessibilityLabel("Fermer")
            }
            GeometryReader { geo in
                let frame = PlanFrame(rooms: fixed, moving: moving, size: geo.size)
                Canvas { ctx, _ in
                    draw(fixed, in: ctx, frame, fill: Theme.sand2, wall: Theme.bark.opacity(0.7))
                    draw(moving.map { $0.placed(step) }, in: ctx, frame, fill: Theme.sky.opacity(0.35), wall: Theme.skyDeep)
                }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture()
                        .onChanged { g in drag = SIMD3(Float(g.translation.width / frame.scale), 0, Float(g.translation.height / frame.scale)) }
                        .onEnded { _ in
                            shift += drag
                            drag = .zero
                            snap()
                        }
                )
                .accessibilityLabel("Plan : pièces à placer")
            }
            .background(.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.line, lineWidth: 1))

            HStack(spacing: 8) {
                turn(-90, "rotate.left"); turn(-1, "minus"); turn(1, "plus"); turn(90, "rotate.right")
            }
            Picker("Niveau", selection: $level) {
                Text("En dessous").tag(-1)
                Text("Même niveau").tag(0)
                Text("Au-dessus").tag(1)
            }
            .pickerStyle(.segmented)
            Button {
                onSave(step)
                dismiss()
            } label: {
                Label("Valider la position", systemImage: "checkmark").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candyLeaf)
        }
        .padding(20)
        .background(Theme.background.ignoresSafeArea())
        .visualHelp(.placement, isPresented: $showHelp)
    }

    /// Degrés dans le sens des aiguilles d'une montre, comme on le voit sur le plan.
    private func turn(_ degrees: Float, _ symbol: String) -> some View {
        Button {
            angle -= degrees * .pi / 180
            if abs(degrees) == 90 { snap() }
        } label: {
            VStack(spacing: 2) {
                Image(systemName: symbol).font(.headline).frame(height: 20)
                Text("\(Int(abs(degrees)))°").font(.caption.bold())
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.line, lineWidth: 1))
            .foregroundStyle(Theme.skyInk)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Tourner de \(Int(abs(degrees))) degré\(abs(degrees) > 1 ? "s" : "") vers la \(degrees < 0 ? "gauche" : "droite")")
    }

    private func snap() {
        guard level == 0 else { return }
        let pull = RoomAlignment.snap(moving.map { $0.placed(step) }, to: fixed)
        guard simd_length(pull) > 0.001 else { return }
        withAnimation(.easeOut(duration: 0.15)) { shift += pull }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }

    private func draw(_ rooms: [RoomData], in ctx: GraphicsContext, _ f: PlanFrame, fill: Color, wall: Color) {
        for room in rooms {
            for poly in room.floors.compactMap(\.polygon) where poly.count >= 3 {
                var path = Path()
                path.addLines(poly.map { f.point(x: $0[0], z: $0[2]) })
                path.closeSubpath()
                ctx.fill(path, with: .color(fill))
            }
        }
        for room in rooms {
            for (list, color, width) in [(room.walls, wall, CGFloat(4)), (room.windows, Color.cyan, 5), (room.doors + room.openings, Color.orange, 6)] {
                for s in list {
                    let (a, b) = s.endpoints2D
                    var path = Path()
                    path.move(to: f.point(x: Float(a.x), z: Float(a.y)))
                    path.addLine(to: f.point(x: Float(b.x), z: Float(b.y)))
                    ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: list.first?.category == "wall" ? .round : .butt))
                }
            }
            let c = room.middle
            RoomNameLabel(room.name, at: f.point(x: c.x, z: c.z), walls: room.walls.map {
                let (a, b) = $0.endpoints2D
                return (f.point(x: Float(a.x), z: Float(a.y)), f.point(x: Float(b.x), z: Float(b.y)))
            }).draw(in: ctx)
        }
    }
}

/// Échelle fixe pendant le placement : le plan existant au centre, avec la place de poser les pièces tout autour.
private struct PlanFrame {
    let scale: CGFloat
    private let origin: CGPoint
    private let mid: SIMD2<Float>

    init(rooms: [RoomData], moving: [RoomData], size: CGSize) {
        let all = RoomAlignment.bounds(rooms + moving) ?? (SIMD2(-1, -1), SIMD2(1, 1))
        let own = RoomAlignment.bounds(moving) ?? all
        // Une pièce tournée peut dépasser : marge de la moitié du groupe déplacé
        let margin = max(own.hi.x - own.lo.x, own.hi.y - own.lo.y) / 2
        let span = all.hi - all.lo + SIMD2(repeating: margin)
        mid = (all.lo + all.hi) / 2
        scale = min(size.width / CGFloat(max(span.x, 1)), size.height / CGFloat(max(span.y, 1)))
        origin = CGPoint(x: size.width / 2, y: size.height / 2)
    }

    func point(x: Float, z: Float) -> CGPoint {
        CGPoint(x: origin.x + CGFloat(x - mid.x) * scale, y: origin.y + CGFloat(z - mid.y) * scale)
    }
}
