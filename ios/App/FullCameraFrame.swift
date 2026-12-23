import SwiftUI

/// Montre l'image de la caméra en entier. En plein écran, l'iPhone (écran très allongé) agrandit
/// l'image 4:3 pour remplir la hauteur et en coupe près de 40 % sur les côtés. Ici la vue prend
/// toute la largeur et la hauteur qui correspond à l'image : rien n'est coupé.
struct FullCameraFrame<Content: View>: View {
    /// Largeur / hauteur de l'image, téléphone tenu en portrait.
    var aspect: CGFloat = 3 / 4
    /// Place gardée en haut, sous la zone sûre, pour les boutons.
    var header: CGFloat = 56
    @ViewBuilder let content: Content
    /// Appareil tenu tête en bas : les commandes sont retournées, la place gardée change donc de côté.
    @Environment(\.uprightAngle) private var angle

    var body: some View {
        GeometryReader { geo in
            let inset = geo.safeAreaInsets
            let screen = CGSize(width: geo.size.width, height: geo.size.height + inset.top + inset.bottom)
            let r = Self.rect(in: screen, aspect: aspect, top: (angle == 0 ? inset.top : inset.bottom) + header)
            let midY = angle == 0 ? r.midY : screen.height - r.midY
            content
                .frame(width: r.width, height: r.height)
                .position(x: r.midX, y: midY - inset.top)
        }
        .background(Theme.bark.ignoresSafeArea())
    }

    /// Sur un écran moins allongé (iPad), la vue remonte jusqu'à tenir, au besoin en plein écran.
    static func rect(in screen: CGSize, aspect: CGFloat, top: CGFloat) -> CGRect {
        let height = min(screen.height, screen.width / aspect)
        return CGRect(x: 0, y: max(0, min(top, screen.height - height)), width: screen.width, height: height)
    }
}
