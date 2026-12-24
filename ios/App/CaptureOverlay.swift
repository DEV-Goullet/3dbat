import SwiftUI

/// Commandes posées sur la vue de capture guidée d'Apple.
/// Apple dessine le cercle de progression en bas de l'écran physique (de 74 à 90 % de la hauteur sur iPhone) et il
/// ne se retourne pas avec l'appareil : le message reste toujours du côté opposé, et rien ne couvre le cercle pendant le tour.
struct CaptureOverlay<Actions: View>: View {
    let hint: String
    /// Nombre de photos, pendant la prise de vue seulement.
    var photos: Int?
    /// Fin anticipée, proposée pendant le tour.
    var onFinishEarly: (() -> Void)?
    let onCancel: () -> Void
    @Binding var showHelp: Bool
    @ViewBuilder let actions: Actions
    @Environment(\.uprightAngle) private var angle

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Button(action: onCancel) {
                    Image(systemName: "xmark").font(.headline).frame(width: 44, height: 44).background(.ultraThinMaterial, in: Circle())
                }
                .accessibilityLabel("Fermer")
                HelpButton(isPresented: $showHelp)
                Spacer()
                if let photos {
                    Text("\(photos) photos").font(.footnote.bold()).padding(.horizontal, 10).frame(height: 36).background(.ultraThinMaterial, in: Capsule())
                }
                if let onFinishEarly {
                    Button(action: onFinishEarly) {
                        Text("Terminer").font(.footnote.bold()).foregroundStyle(.white).padding(.horizontal, 12).frame(height: 36).background(Theme.skyDeep, in: Capsule())
                    }
                }
            }
            if angle == 0 { message }
            Spacer()
            if angle != 0 { message }
            actions
        }
        .padding(.horizontal)
        .upright()
    }

    @ViewBuilder private var message: some View {
        if !hint.isEmpty {
            Text(hint).font(.subheadline.bold()).foregroundStyle(.white).multilineTextAlignment(.center)
                .padding(12).background(.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 14))
        }
    }
}
