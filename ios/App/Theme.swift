import SwiftUI

/// Identité 3DBat : bleu pétrole, neutres minéraux, accent cuivre (même palette que la WebApp).
enum Theme {
    static let sky = Color(red: 0.31, green: 0.655, blue: 0.706)        // pétrole 400
    static let skyDeep = Color(red: 0.094, green: 0.416, blue: 0.467)   // pétrole 600
    static let skyInk = Color(red: 0.043, green: 0.18, blue: 0.208)     // pétrole 900
    static let sand = Color(red: 0.953, green: 0.957, blue: 0.949)      // fond
    static let sand2 = Color(red: 0.925, green: 0.937, blue: 0.929)     // surface secondaire
    static let sun = Color(red: 0.824, green: 0.471, blue: 0.224)       // cuivre
    static let sunDeep = Color(red: 0.722, green: 0.38, blue: 0.173)
    static let bark = Color(red: 0.075, green: 0.125, blue: 0.118)      // encre
    static let leaf = Color(red: 0.094, green: 0.416, blue: 0.467)
    static let leafDeep = Color(red: 0.059, green: 0.247, blue: 0.282)
    static let coral = Color(red: 0.725, green: 0.227, blue: 0.196)
    static let line = Color(red: 0.89, green: 0.902, blue: 0.89)

    // Réticule de visée : teintes claires, lisibles sur l'image de la caméra
    static let reticleAligned = Color(red: 0.36, green: 0.89, blue: 0.62)
    static let reticleWarning = Color(red: 1, green: 0.72, blue: 0.3)

    static let background = LinearGradient(colors: [Color(red: 0.886, green: 0.941, blue: 0.949), sand, sand], startPoint: .top, endPoint: .bottom)
}

/// Bouton principal : rectangle arrondi, aplat légèrement dégradé.
struct CandyButtonStyle: ButtonStyle {
    var color: Color
    var shadow: Color
    var foreground: Color = .white
    var bordered = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline.weight(.semibold))
            .padding(.vertical, 13)
            .padding(.horizontal, 20)
            .foregroundStyle(foreground)
            .background(LinearGradient(colors: [color, bordered ? color : shadow], startPoint: .top, endPoint: .bottom), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(bordered ? Theme.line : .clear, lineWidth: 1))
            .shadow(color: Theme.skyInk.opacity(0.08), radius: 3, y: 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == CandyButtonStyle {
    static var candySun: CandyButtonStyle { CandyButtonStyle(color: Theme.sun, shadow: Theme.sunDeep) }
    static var candyLeaf: CandyButtonStyle { CandyButtonStyle(color: Theme.skyDeep, shadow: Theme.leafDeep) }
    static var candySky: CandyButtonStyle { CandyButtonStyle(color: .white, shadow: .white, foreground: Theme.skyInk, bordered: true) }
}

/// Grande tuile d'action de l'accueil.
struct BigTile: View {
    let title: String
    let subtitle: String
    let symbol: String
    let color: Color
    let shadow: Color
    var foreground: Color = .white

    var body: some View {
        HStack(spacing: 16) {
            Image(systemName: symbol)
                .font(.system(size: 28, weight: .semibold))
                .frame(width: 64, height: 64)
                .background(.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.title3.bold())
                Text(subtitle).font(.subheadline).opacity(0.85)
            }
            Spacer()
            Image(systemName: "chevron.right.circle.fill").font(.title2)
        }
        .foregroundStyle(foreground)
        .padding(18)
        .background(LinearGradient(colors: [color, shadow], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .shadow(color: Theme.skyInk.opacity(0.12), radius: 10, y: 4)
    }
}

/// Carte blanche arrondie.
struct Card<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.line, lineWidth: 1))
            .shadow(color: Theme.skyInk.opacity(0.05), radius: 6, y: 2)
    }
}

/// Petite pastille d'information.
struct Pill: View {
    let text: String
    var color: Color = Theme.sand2
    var body: some View {
        Text(text)
            .font(.caption.bold())
            .padding(.horizontal, 9).padding(.vertical, 4)
            .background(color, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .foregroundStyle(Theme.bark.opacity(0.85))
    }
}

/// Tuile de chiffre clé.
struct StatTile: View {
    let value: String
    let label: String
    var color: Color = Theme.sand2
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title3.weight(.bold).monospacedDigit()).foregroundStyle(Theme.bark).minimumScaleFactor(0.6).lineLimit(1)
            Text(label).font(.caption.bold()).foregroundStyle(Theme.bark.opacity(0.65))
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
