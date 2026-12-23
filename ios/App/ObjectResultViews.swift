import SwiftUI
import QuickLook

struct ScannedObjectResult {
    let name: String
    let usdz: URL
    let glb: Data
    let size: SIMD3<Float>
}

private func sizeText(w: Float, d: Float, h: Float) -> String {
    String(format: "%.0f × %.0f × %.0f cm", w * 100, d * 100, h * 100)
}

/// Question posée dans l'écran lui-même : contrairement aux alertes d'iOS, elle suit la rotation de l'appareil.
private struct ConfirmPanel: View {
    let title: String
    let message: String
    let confirm: String
    let cancel: String
    let onConfirm: () -> Void
    let onCancel: () -> Void

    var body: some View {
        ZStack {
            Color.black.opacity(0.45).ignoresSafeArea()
            VStack(spacing: 14) {
                Text(title).font(.title3.bold()).foregroundStyle(Theme.skyInk)
                Text(message).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.8)).multilineTextAlignment(.center)
                Button(action: onCancel) { Text(cancel).frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
                Button(action: onConfirm) { Text(confirm).foregroundStyle(Theme.coral).frame(maxWidth: .infinity) }.buttonStyle(.candySky)
            }
            .padding(20)
            .frame(maxWidth: 360)
            .background(.white, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .padding(24)
            .upright()
        }
        .accessibilityAddTraits(.isModal)
    }
}

/// Fin de scan, commune aux deux modes : calcul, puis modèle 3D à vérifier, ou échec. Toujours avec « Recommencer ».
struct ObjectOutcomeView: View {
    enum Stage {
        case processing(Double)
        case failed(String, canRetry: Bool)
        case done(ScannedObjectResult)
    }

    let stage: Stage
    @Binding var name: String
    var note: String?
    let onKeep: (ScannedObjectResult) -> Void
    let onRetry: () -> Void
    let onClose: () -> Void

    private enum Question { case retry, close }
    @State private var question: Question?
    @FocusState private var typing: Bool

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea().onTapGesture { typing = false }
            Group {
                switch stage {
                case .processing(let progress): processing(progress)
                case .failed(let message, let canRetry): failure(message, canRetry: canRetry)
                case .done(let result): review(result)
                }
            }
            .padding(20)
            .frame(maxWidth: 640, maxHeight: .infinity)
            .upright()
            if let question { panel(question) }
        }
        .tracksDeviceFlip(paused: typing)
    }

    private func processing(_ progress: Double) -> some View {
        VStack(spacing: 18) {
            Spacer()
            Image(systemName: "cube.transparent").font(.system(size: 64)).foregroundStyle(Theme.skyDeep)
            Text("Calcul du modèle 3D…").font(.title2.bold()).foregroundStyle(Theme.skyInk)
            ProgressView(value: progress).tint(Theme.skyDeep).frame(maxWidth: 260)
            Text("Gardez l'app ouverte, cela prend une à quelques minutes. Le modèle s'affichera ici pour vérification.")
                .font(.footnote).foregroundStyle(Theme.bark.opacity(0.7)).multilineTextAlignment(.center)
            Spacer()
            Button("Abandonner") { question = .close }.font(.headline).foregroundStyle(Theme.bark.opacity(0.7)).padding(.bottom, 12)
        }
    }

    private func failure(_ message: String, canRetry: Bool) -> some View {
        VStack(spacing: 18) {
            Spacer()
            Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 56)).foregroundStyle(Theme.sun)
            Text("Le scan n'a pas abouti").font(.title2.bold()).foregroundStyle(Theme.skyInk)
            Text(message).foregroundStyle(Theme.bark.opacity(0.8)).multilineTextAlignment(.center)
            Spacer()
            if canRetry {
                Button(action: onRetry) { Label("Recommencer le scan", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity) }
                    .buttonStyle(.candyLeaf)
            }
            Button(action: onClose) { Text("Fermer").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
        }
    }

    private func review(_ r: ScannedObjectResult) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Vérifiez le modèle").font(.title2.bold()).foregroundStyle(Theme.skyInk)
                Spacer()
                CloseButton { question = .close }
            }
            ObjectModelView(url: r.usdz)
            HStack(alignment: .firstTextBaseline) {
                Text(sizeText(w: r.size.x, d: r.size.z, h: r.size.y)).font(.headline.monospacedDigit()).foregroundStyle(Theme.bark)
                Text("L × P × H").font(.caption).foregroundStyle(Theme.bark.opacity(0.6))
            }
            if let note { Text(note).font(.footnote).foregroundStyle(Theme.bark.opacity(0.7)) }
            TextField("Nom de l'objet", text: $name)
                .focused($typing).submitLabel(.done)
                .foregroundStyle(Theme.bark)
                .padding(12).background(.white, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1))
            HStack(spacing: 10) {
                Button { typing = false; question = .retry } label: { Text("Recommencer").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                Button {
                    let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
                    onKeep(ScannedObjectResult(name: clean.isEmpty ? "Objet" : clean, usdz: r.usdz, glb: r.glb, size: r.size))
                } label: { Text("Garder").frame(maxWidth: .infinity) }.buttonStyle(.candyLeaf)
            }
            .lineLimit(1).minimumScaleFactor(0.8)
        }
    }

    private func panel(_ q: Question) -> some View {
        ConfirmPanel(title: q == .retry ? "Recommencer le scan ?" : "Abandonner ce scan ?",
                     message: "Ce modèle ne sera pas gardé.",
                     confirm: q == .retry ? "Recommencer" : "Abandonner",
                     cancel: "Continuer avec celui-ci",
                     onConfirm: { question = nil; q == .retry ? onRetry() : onClose() },
                     onCancel: { question = nil })
    }
}

struct CloseButton: View {
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: "xmark").font(.headline).foregroundStyle(Theme.skyInk).frame(width: 44, height: 44).background(.white, in: Circle())
        }
        .accessibilityLabel("Fermer")
    }
}

/// Fiche d'un objet déjà scanné : modèle 3D, réalité augmentée, partage, nouveau scan, suppression.
struct ObjectViewerView: View {
    @State var object: ScannedObject
    let projectName: String
    let usdz: (UUID) -> URL
    /// Identifiant de l'objet affiché, puis nouveau scan.
    let onReplace: (UUID, ScannedObjectResult) -> ScannedObject
    let onDelete: (UUID) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var arURL: URL?
    @State private var rescanning = false
    @State private var confirmDelete = false

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(object.name).font(.title2.bold()).foregroundStyle(Theme.skyInk).lineLimit(2)
                        Text(projectName).font(.subheadline).foregroundStyle(Theme.bark.opacity(0.65)).lineLimit(1)
                    }
                    Spacer()
                    CloseButton { dismiss() }
                }
                ObjectModelView(url: usdz(object.id))
                HStack(alignment: .firstTextBaseline) {
                    Text(sizeText(w: object.w, d: object.d, h: object.h)).font(.headline.monospacedDigit()).foregroundStyle(Theme.bark)
                    Text("L × P × H").font(.caption).foregroundStyle(Theme.bark.opacity(0.6))
                    Spacer()
                    Button { confirmDelete = true } label: { Image(systemName: "trash").foregroundStyle(Theme.coral).frame(width: 44, height: 44) }
                        .accessibilityLabel("Supprimer")
                }
                HStack(spacing: 10) {
                    Button { arURL = usdz(object.id) } label: { Label("Voir en AR", systemImage: "arkit").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                    ShareLink(item: usdz(object.id)) { Label("Partager", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity) }.buttonStyle(.candySky)
                }
                .lineLimit(1).minimumScaleFactor(0.8)
                Button { rescanning = true } label: { Label("Refaire le scan", systemImage: "arrow.counterclockwise").frame(maxWidth: .infinity) }
                    .buttonStyle(.candyLeaf)
            }
            .padding(20)
            .frame(maxWidth: 640)
            .upright()
            if confirmDelete {
                ConfirmPanel(title: "Supprimer cet objet ?", message: "Son modèle 3D sera effacé de cet appareil.",
                             confirm: "Supprimer", cancel: "Garder",
                             onConfirm: { onDelete(object.id); dismiss() }, onCancel: { confirmDelete = false })
            }
        }
        .tracksDeviceFlip()
        .quickLookPreview($arURL)
        .fullScreenCover(isPresented: $rescanning) {
            // L'ancien modèle n'est remplacé que si le nouveau est gardé.
            ObjectScanFlow(initialName: object.name) { object = onReplace(object.id, $0) }
        }
    }
}

/// Vignette d'un objet scanné sur l'accueil.
struct ObjectCard: View {
    let object: ScannedObject
    let usdz: URL

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ObjectThumbnail(usdz: usdz).frame(width: 140, height: 120).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            Text(object.name).font(.subheadline.bold()).foregroundStyle(Theme.bark).lineLimit(1)
            Text(sizeText(w: object.w, d: object.d, h: object.h)).font(.caption).foregroundStyle(Theme.bark.opacity(0.65)).lineLimit(1)
            Label("Voir en 3D", systemImage: "rotate.3d").font(.caption.bold()).foregroundStyle(Theme.skyDeep)
        }
        .frame(width: 140, alignment: .leading)
        .padding(10)
        .background(.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.line, lineWidth: 1))
    }
}

/// Ligne d'un objet scanné dans la fiche du projet.
struct ObjectRow: View {
    let object: ScannedObject
    let usdz: URL

    var body: some View {
        HStack(spacing: 12) {
            ObjectThumbnail(usdz: usdz).frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                Text(object.name).font(.subheadline.bold()).foregroundStyle(Theme.bark).lineLimit(1)
                Text(sizeText(w: object.w, d: object.d, h: object.h)).font(.caption).foregroundStyle(Theme.bark.opacity(0.65))
                Label("Voir en 3D", systemImage: "rotate.3d").font(.caption.bold()).foregroundStyle(Theme.skyDeep)
            }
            Spacer()
            Image(systemName: "chevron.right").foregroundStyle(Theme.bark.opacity(0.4))
        }
        .padding(10)
        .background(Theme.sand, in: RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
    }
}
