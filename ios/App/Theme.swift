import SwiftUI

/// Palette inspirée de l'Île de Lumi : ciel, sable, soleil, feuillage.
enum Theme {
    static let sky = Color(red: 0.49, green: 0.83, blue: 0.99)
    static let skyDeep = Color(red: 0.22, green: 0.74, blue: 0.97)
    static let skyInk = Color(red: 0.05, green: 0.29, blue: 0.43)
    static let sand = Color(red: 1.0, green: 0.98, blue: 0.92)
    static let sand2 = Color(red: 1.0, green: 0.95, blue: 0.78)
    static let sun = Color(red: 0.98, green: 0.75, blue: 0.14)
    static let sunDeep = Color(red: 0.96, green: 0.62, blue: 0.04)
    static let bark = Color(red: 0.47, green: 0.21, blue: 0.06)
    static let leaf = Color(red: 0.06, green: 0.73, blue: 0.51)
    static let leafDeep = Color(red: 0.02, green: 0.37, blue: 0.27)
    static let coral = Color(red: 0.98, green: 0.44, blue: 0.52)

    static let background = LinearGradient(colors: [sky.opacity(0.55), sand, sand], startPoint: .top, endPoint: .bottom)
}

/// Bouton "bonbon" : gros, arrondi, avec une ombre pleine dessous.
struct CandyButtonStyle: ButtonStyle {
    var color: Color
    var shadow: Color
    var foreground: Color = .white

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .padding(.vertical, 14)
            .padding(.horizontal, 22)
            .foregroundStyle(foreground)
            .background(color, in: Capsule())
            .background(shadow, in: Capsule().offset(y: configuration.isPressed ? 0 : 4))
            .offset(y: configuration.isPressed ? 4 : 0)
            .animation(.spring(duration: 0.15), value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == CandyButtonStyle {
    static var candySun: CandyButtonStyle { CandyButtonStyle(color: Theme.sun, shadow: Theme.sunDeep, foreground: Theme.bark) }
    static var candyLeaf: CandyButtonStyle { CandyButtonStyle(color: Theme.leaf, shadow: Theme.leafDeep) }
    static var candySky: CandyButtonStyle { CandyButtonStyle(color: .white, shadow: Theme.sky, foreground: Theme.skyInk) }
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
                .font(.system(size: 34, weight: .bold))
                .frame(width: 64, height: 64)
                .background(.white.opacity(0.3), in: RoundedRectangle(cornerRadius: 20))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.title3.bold())
                Text(subtitle).font(.subheadline).opacity(0.85)
            }
            Spacer()
            Image(systemName: "chevron.right.circle.fill").font(.title2)
        }
        .foregroundStyle(foreground)
        .padding(18)
        .background(color, in: RoundedRectangle(cornerRadius: 28))
        .background(shadow, in: RoundedRectangle(cornerRadius: 28).offset(y: 5))
    }
}

/// Carte blanche arrondie.
struct Card<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 24))
            .shadow(color: Theme.bark.opacity(0.08), radius: 10, y: 6)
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
            .background(color, in: Capsule())
            .foregroundStyle(Theme.bark)
    }
}

/// Tuile de chiffre clé.
struct StatTile: View {
    let value: String
    let label: String
    var color: Color = Theme.sand2
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title3.weight(.heavy)).foregroundStyle(Theme.bark).minimumScaleFactor(0.6).lineLimit(1)
            Text(label).font(.caption.bold()).foregroundStyle(Theme.bark.opacity(0.65))
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color, in: RoundedRectangle(cornerRadius: 18))
    }
}
