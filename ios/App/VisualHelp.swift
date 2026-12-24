import SwiftUI

// Aide visuelle : un bouton « Aide » sur chaque écran qui demande un geste précis, et une infographie numérotée.
// Les dessins sont dans HelpDrawings.swift. Pour une nouvelle fonction : ajouter un cas à HelpTopic, son dessin,
// puis `HelpButton` et `.visualHelp(...)` sur l'écran. Ce fichier ne dépend pas d'ARKit.

struct HelpStep {
    let title: String
    let text: String
}

/// Fonction expliquée. Les numéros des étapes sont ceux du dessin.
enum HelpTopic {
    case room, locate, details, measure, recess, niche, reveal(WallOpeningRef.Kind), orbit, turntable, placement

    var title: String {
        switch self {
        case .room: return "Scanner une pièce"
        case .locate: return "Reprendre un scan"
        case .details: return "Relever les niches"
        case .measure: return "Mesurer entre deux points"
        case .recess: return "Niche ou mur épais ?"
        case .niche: return "Mesurer une niche"
        case .reveal(let kind): return kind == .window ? "Fenêtre dans un mur épais" : kind == .door ? "Porte dans un mur épais" : "Passage dans un mur épais"
        case .orbit: return "Tourner autour de l'objet"
        case .turntable: return "Faire tourner l'objet"
        case .placement: return "Placer les pièces"
        }
    }

    var steps: [HelpStep] {
        switch self {
        case .room: return [
            HelpStep(title: "Faites lentement le tour", text: "L'iPhone à hauteur de poitrine, tourné vers les murs."),
            HelpStep(title: "Montrez tout", text: "Du sol au plafond. Approchez-vous une seconde des portes et des fenêtres."),
            HelpStep(title: "Touchez « Pièce terminée »", text: "Vérifiez, puis validez. S'il manque un mur, continuez le scan."),
            HelpStep(title: "Passez dans la pièce voisine", text: "Touchez « Pièce suivante » sans fermer l'écran : les pièces s'assemblent toutes seules."),
        ]
        case .locate: return [
            HelpStep(title: "Retournez dans une pièce déjà scannée", text: "Celle de la photo, si elle s'affiche."),
            HelpStep(title: "Filmez-la lentement", text: "Visez les murs et les meubles. L'iPhone reconnaît l'endroit et le scan reprend tout seul."),
            HelpStep(title: "Continuez vers les nouvelles pièces", text: "Sans fermer l'écran."),
        ]
        case .details: return [
            HelpStep(title: "Placez-vous à 1 m", text: "Bien en face de la niche, ou de la fenêtre ou porte en retrait."),
            HelpStep(title: "Balayez lentement", text: "De gauche à droite, puis de haut en bas, pour voir aussi l'intérieur et les côtés."),
            HelpStep(title: "Attendez le contour blanc", text: "Il doit entourer tout le creux. Touchez ensuite « Détails terminés »."),
        ]
        case .measure: return [
            HelpStep(title: "Visez le point de départ", text: "Le petit point au centre du cercle doit être dessus. Touchez « Ajouter un point »."),
            HelpStep(title: "Visez le point d'arrivée", text: "La distance s'affiche en direct. Touchez à nouveau « Ajouter un point »."),
            HelpStep(title: "Continuez si besoin", text: "Chaque nouveau point ajoute un segment, et le total s'affiche. « Effacer » recommence."),
        ]
        case .recess: return [
            HelpStep(title: "Touchez le mur sur le plan", text: "Il devient orange."),
            HelpStep(title: "Choisissez le type de creux", text: "Niche : un creux sans porte ni fenêtre. Mur épais : une porte ou une fenêtre est au fond du creux."),
        ]
        case .niche: return [
            HelpStep(title: "Le coin gauche du mur, au sol", text: "Face au mur, là où il touche le sol et le mur de gauche."),
            HelpStep(title: "En bas à gauche de la niche", text: "L'angle du bord, pas le fond."),
            HelpStep(title: "En haut à droite de la niche", text: "Le contour blanc doit suivre le bord."),
            HelpStep(title: "La profondeur", text: "L'iPhone la cherche seul. Touchez « Garder » si elle est juste, sinon « Viser le fond »."),
        ]
        case .reveal(let kind): return [
            HelpStep(title: "Le mur, à côté", text: "Côté pièce, bien à plat, à une main du bord."),
            kind == .window
                ? HelpStep(title: "Le cadre de la fenêtre", text: "Le bois ou le PVC, au fond. Jamais la vitre : le LiDAR passe au travers.")
                : kind == .door
                ? HelpStep(title: "Le cadre de la porte", text: "Au fond du creux, sur le côté.")
                : HelpStep(title: "Le fond du passage", text: "Le bord le plus éloigné de vous, sur le côté."),
        ]
        case .orbit: return [
            HelpStep(title: "Visez l'objet", text: "Posé au sol, bien éclairé. Touchez « Cadrer l'objet »."),
            HelpStep(title: "Ajustez la boîte", text: "Elle doit contenir tout l'objet. Touchez « Commencer »."),
            HelpStep(title: "Faites un tour complet", text: "Lentement, à hauteur constante. Les photos se prennent toutes seules."),
            HelpStep(title: "Un autre tour, plus haut", text: "Conseillé pour voir le dessus. Touchez ensuite « Terminer »."),
        ]
        case .turntable: return [
            HelpStep(title: "Posez l'iPhone", text: "Sur un support stable, à hauteur de l'objet, à une distance de 50 cm à 1 m."),
            HelpStep(title: "Posez l'objet au centre du plateau", text: "Un plateau de service rotatif suffit."),
            HelpStep(title: "Mettez un fond uni derrière", text: "Sans motif, bien éclairé, sans contre-jour."),
            HelpStep(title: "Tournez le plateau lentement", text: "Un tour en une minute environ, sans toucher l'iPhone."),
        ]
        case .placement: return [
            HelpStep(title: "Glissez la pièce bleue", text: "Avec un doigt, jusqu'à sa place contre le plan."),
            HelpStep(title: "Rapprochez les deux portes", text: "Une porte commune s'accroche toute seule."),
            HelpStep(title: "Tournez si besoin", text: "Par quart de tour, ou degré par degré avec − et +."),
        ]
        }
    }

    var tip: String? {
        switch self {
        case .room: return "« Terminer » enregistre le projet. Vous pourrez y ajouter des pièces un autre jour."
        case .locate: return "L'endroit n'est pas reconnu ? « Continuer sans repère » : vous placerez les pièces sur le plan à la fin."
        case .measure: return "Cercle vert : vous êtes bien en face. Cercle orange : vous visez trop de biais."
        case .niche, .reveal: return "Un point mal placé ? « Refaire » retire le dernier."
        case .turntable: return "Pour le dessous, touchez « Tour 2 » et couchez l'objet sur le côté."
        case .placement: return "Pièce à l'étage ? Choisissez « Au\u{2011}dessus » ou « En dessous », puis validez la position."
        case .details, .recess, .orbit: return nil
        }
    }
}

/// Bouton « Aide », le même sur tous les écrans.
struct HelpButton: View {
    @Binding var isPresented: Bool

    var body: some View {
        Button { isPresented = true } label: {
            Label("Aide", systemImage: "questionmark.circle.fill")
                .font(.subheadline.bold())
                .padding(.horizontal, 13).frame(height: 44)
                .background(.white, in: Capsule())
                .overlay(Capsule().stroke(Theme.line, lineWidth: 1))
                .foregroundStyle(Theme.skyInk)
        }
        .buttonStyle(.plain)
        .fixedSize()
        .accessibilityHint("Montre un dessin de la marche à suivre")
    }
}

extension View {
    /// À poser avant `tracksDeviceFlip()`, pour que l'aide suive aussi l'appareil tenu tête en bas.
    /// `current` : étape en cours, à partir de 0.
    func visualHelp(_ topic: HelpTopic, current: Int? = nil, isPresented: Binding<Bool>) -> some View {
        overlay {
            if isPresented.wrappedValue {
                VisualHelpPanel(topic: topic, current: current) { isPresented.wrappedValue = false }
                    .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: isPresented.wrappedValue)
    }
}

/// Panneau d'aide : le dessin, puis les étapes avec les mêmes numéros. La fonction en cours reste ouverte dessous.
struct VisualHelpPanel: View {
    let topic: HelpTopic
    var current: Int?
    let onClose: () -> Void

    var body: some View {
        ZStack {
            Color.black.opacity(0.5).ignoresSafeArea().onTapGesture(perform: onClose)
                .accessibilityHidden(true)
            VStack(spacing: 14) {
                HStack(spacing: 10) {
                    Text(topic.title).font(.title3.bold()).foregroundStyle(Theme.skyInk)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                    Button(action: onClose) {
                        Image(systemName: "xmark").font(.headline).foregroundStyle(Theme.skyInk)
                            .frame(width: 44, height: 44).background(Theme.sand2, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Fermer l'aide")
                }
                ViewThatFits(in: .vertical) {
                    content
                    ScrollView { content }
                }
                Button(action: onClose) { Text("J'ai compris").frame(maxWidth: .infinity) }
                    .buttonStyle(.candyLeaf)
            }
            .padding(18)
            .frame(maxWidth: 480)
            .background(.white, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            .padding(14)
            .upright()
        }
        .accessibilityAddTraits(.isModal)
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 12) {
            HelpDrawing(topic: topic, current: current)
                .background(Theme.sand, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                ForEach(topic.steps.indices, id: \.self) { row($0) }
            }
            if let tip = topic.tip {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lightbulb.fill").foregroundStyle(Theme.sunDeep).frame(width: 26)
                    Text(tip).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.8))
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 8)
            }
        }
    }

    private func row(_ i: Int) -> some View {
        let step = topic.steps[i]
        return HStack(alignment: .top, spacing: 10) {
            Text("\(i + 1)").font(.subheadline.bold()).foregroundStyle(Theme.bark)
                .frame(width: 26, height: 26).background(HelpDrawing.color(i), in: Circle())
            VStack(alignment: .leading, spacing: 1) {
                if i == current {
                    Text("Vous en êtes ici").font(.caption.bold()).foregroundStyle(Theme.sunDeep)
                }
                Text(step.title).font(.subheadline.bold()).foregroundStyle(Theme.bark)
                Text(step.text).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.75))
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(8)
        .background(i == current ? Theme.sun.opacity(0.12) : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}
