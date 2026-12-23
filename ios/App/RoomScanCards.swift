import SwiftUI

// Cartes de l'écran de scan : se repérer à la reprise, vérifier la pièce avant de la valider.
// Ce fichier ne dépend pas de RoomPlan.

/// Ce que RoomPlan a déjà reconnu dans la pièce en cours.
struct RoomProgress: Equatable {
    var walls = 0
    var doors = 0
    var windows = 0
    var furniture = 0

    var isEmpty: Bool { walls == 0 }

    var text: String {
        func count(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n > 1 ? many : one)" }
        return [count(walls, "mur", "murs"), count(doors, "porte", "portes"), count(windows, "fenêtre", "fenêtres"), count(furniture, "meuble", "meubles")]
            .joined(separator: " · ")
    }
}

/// Fin du tour : continuer, recommencer ou valider. Le scan reste ouvert tant que la pièce n'est pas validée.
struct RoomCheckCard: View {
    let progress: RoomProgress
    let onContinue: () -> Void
    let onRestart: () -> Void
    let onValidate: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text("La pièce est-elle complète ?").font(.headline)
                Text(progress.isEmpty ? "Aucun mur reconnu pour l'instant : continuez le scan." : progress.text)
                    .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.bark.opacity(0.7))
            }
            Button(action: onValidate) {
                Label("Valider la pièce", systemImage: "checkmark").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candyLeaf)
            .disabled(progress.isEmpty)
            .opacity(progress.isEmpty ? 0.45 : 1)
            Button(action: onContinue) {
                Label("Continuer le scan", systemImage: "camera.viewfinder").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySun)
            Button(action: onRestart) {
                Label("Recommencer la pièce", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySky)
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 26))
        .foregroundStyle(Theme.bark)
    }
}

/// Reprise d'un projet : l'iPhone cherche à reconnaître l'endroit du dernier scan.
struct LocateCard: View {
    let snapshot: UIImage?
    let onSkip: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 14) {
                if let snapshot {
                    Image(uiImage: snapshot).resizable().scaledToFill()
                        .frame(width: 96, height: 128)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .accessibilityLabel("Dernier endroit scanné")
                }
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Je me repère…").font(.headline)
                    }
                    Text(snapshot == nil
                         ? "Retournez dans une pièce déjà scannée et filmez-la lentement."
                         : "Retournez à cet endroit et filmez-le lentement. Le scan reprendra tout seul.")
                        .font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Button(action: onSkip) {
                Text("Continuer sans repère").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candySky)
            Text("Sans repère, vous placerez les nouvelles pièces sur le plan à la fin.")
                .font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 26))
        .foregroundStyle(Theme.bark)
    }
}
