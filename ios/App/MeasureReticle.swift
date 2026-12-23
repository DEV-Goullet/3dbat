import SwiftUI
import simd

// Réticule de visée : un cercle posé sur la surface visée, dessiné en perspective.
// Ce fichier ne dépend pas d'ARKit ; AimTracker.swift lui fournit l'orientation de la surface.

/// Ce que le réticule doit montrer à un instant donné. Les vecteurs sont dans le repère de l'écran :
/// x vers la droite, y vers le haut, z vers l'utilisateur.
struct ReticleState: Equatable {
    enum Phase { case searching, surface, aligned, grazing }

    var phase: Phase = .searching
    /// Normale de la surface visée, tournée vers l'utilisateur.
    var normal = SIMD3<Float>(0, 0, 1)
    /// Direction de référence dans la surface : le cercle reste « collé » quand l'iPhone tourne.
    var axis = SIMD3<Float>(1, 0, 0)
    /// 0 : cercle ouvert, 1 : cercle fermé (iPhone bien en face).
    var closure: Float = 0
    /// 0 : aucune surface, 1 : surface trouvée.
    var presence: Float = 0

    /// Angle entre l'axe de visée et la normale de la surface, en degrés.
    static func tilt(of normal: SIMD3<Float>) -> Float {
        acos(max(-1, min(1, normal.z))) * 180 / .pi
    }

    /// Phase selon l'inclinaison, avec une marge pour ne pas clignoter autour des seuils.
    static func phase(tilt: Float, previous: Phase) -> Phase {
        if tilt < (previous == .aligned ? 8 : 5) { return .aligned }
        if tilt > (previous == .grazing ? 66 : 70) { return .grazing }
        return .surface
    }
}

enum ReticleGeometry {
    /// Distance focale approchée de la caméra, en points d'écran.
    private static let focal: Float = 750
    private static let gapCenter: Float = 122 * .pi / 180
    private static let halfGap: Float = 19 * .pi / 180

    /// Point du cercle à l'angle donné, projeté à l'écran autour de `center`.
    static func point(_ angle: Float, state: ReticleState, radius: Float, center: CGPoint) -> CGPoint {
        let n = state.normal
        let u = state.axis
        let v = simd_cross(n, u)
        let p = (u * cos(angle) + v * sin(angle)) * radius
        let k = focal / (focal - p.z)
        return CGPoint(x: center.x + CGFloat(p.x * k), y: center.y - CGFloat(p.y * k))
    }

    /// Deux arcs opposés, qui se rejoignent quand `closure` vaut 1.
    static func ring(state: ReticleState, radius: Float, center: CGPoint, spin: Float = 0) -> Path {
        var path = Path()
        let gap = halfGap * (1 - state.closure)
        for k in 0..<2 {
            let start = gapCenter + spin + Float(k) * .pi + gap
            let sweep = Float.pi - 2 * gap
            let steps = 40
            for i in 0...steps {
                let pt = point(start + sweep * Float(i) / Float(steps), state: state, radius: radius, center: center)
                if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
            }
        }
        return path
    }
}

/// Dessin du réticule au centre de la vue.
struct ReticleView: View {
    let state: ReticleState
    /// Rotation du cercle pendant la recherche d'une surface, en radians.
    var spin: Float = 0

    private var color: Color {
        switch state.phase {
        case .aligned: return Theme.reticleAligned
        case .grazing: return Theme.reticleWarning
        default: return .white
        }
    }

    var body: some View {
        Canvas { ctx, size in
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            let ring = ReticleGeometry.ring(state: state, radius: 50 + 6 * (1 - state.presence), center: c, spin: spin)
            let dot = Path(ellipseIn: CGRect(x: c.x - 4, y: c.y - 4, width: 8, height: 8))
            ctx.opacity = Double(0.6 + 0.4 * state.presence)
            // Liseré sombre : le cercle reste lisible sur un mur blanc.
            ctx.stroke(ring, with: .color(.black.opacity(0.35)), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
            ctx.fill(dot.strokedPath(StrokeStyle(lineWidth: 3)), with: .color(.black.opacity(0.35)))
            ctx.stroke(ring, with: .color(color), style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
            ctx.fill(dot, with: .color(color))
        }
        .frame(width: 140, height: 140)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Réticule et textes d'aide placés autour, sans jamais couvrir le point visé.
struct ReticleHUD: View {
    let state: ReticleState
    var spin: Float = 0
    /// Distance en direct depuis le dernier point posé.
    var liveDistance: Float?

    private var hint: String? {
        switch state.phase {
        case .searching: return "Bougez doucement l'appareil"
        case .grazing: return "Placez-vous plus en face"
        case .aligned: return "Bien en face"
        case .surface: return nil
        }
    }

    var body: some View {
        // Le cercle suit la surface filmée ; seuls les textes se retournent avec l'appareil.
        ReticleView(state: state, spin: spin)
            .overlay { labels.upright() }
            .allowsHitTesting(false)
    }

    private var labels: some View {
        Color.clear
            .overlay(alignment: .top) {
                if let d = liveDistance, state.phase != .searching {
                    Text(d < 1 ? fmt(d * 100, "cm", digits: 1) : fmt(d, "m"))
                        .font(.title3.bold().monospacedDigit())
                        .foregroundStyle(Theme.skyInk)
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .background(.white, in: Capsule())
                        .fixedSize()
                        .offset(y: -34)
                }
            }
            .overlay(alignment: .bottom) {
                if let hint {
                    Text(hint)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .background(.black.opacity(0.55), in: Capsule())
                        .fixedSize()
                        .offset(y: 30)
                }
            }
    }
}
