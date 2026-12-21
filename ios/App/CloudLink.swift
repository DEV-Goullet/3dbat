import Foundation
import CryptoKit
import SwiftUI

/// Envoi automatique des projets vers la WebApp.
/// La WebApp (connectée au compte Google) affiche un QR code « bat3d://link?t=… ».
/// L'iPhone garde ce jeton et dépose chaque projet dans Firestore :
/// links/{jeton}/scans/{envoi}/parts/{n} (JSON découpé en morceaux base64), puis la fiche de l'envoi.
/// La WebApp écoute ces envois, crée le projet et les efface.
@MainActor
final class CloudLink: ObservableObject {
    static let shared = CloudLink()

    enum SendState: Equatable {
        case sending(Double)
        case sent(Date)
        case failed(String)
    }

    @Published private(set) var token: String?
    @Published private(set) var states: [UUID: SendState] = [:]
    /// Jeton reçu par le QR code, en attente de confirmation
    @Published var pendingToken: String?

    private let apiKey = "AIzaSyBMfxbTEqz3ydYGA2reX-Iw1O1T4HUB-2k"
    private let base = "https://firestore.googleapis.com/v1/projects/dbat-d2b5d/databases/(default)/documents"
    private let chunk = 700_000
    private let defaults = UserDefaults.standard
    private var tasks: [UUID: Task<Void, Never>] = [:]
    private var sentHashes: [String: String]
    private var waiting: [String: Data] = [:]
    private var inflight: [UUID: String] = [:]

    var linked: Bool { token != nil }

    private init() {
        token = defaults.string(forKey: "bat3d.link.token")
        sentHashes = (defaults.dictionary(forKey: "bat3d.link.sent") as? [String: String]) ?? [:]
    }

    // MARK: Liaison

    func handle(url: URL) {
        guard url.scheme == "bat3d", url.host == "link",
              let t = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "t" })?.value,
              t.count >= 24 else { return }
        pendingToken = t
    }

    func confirmLink(sendAll projects: [Bat3DProject], encode: (Bat3DProject) -> Data?) {
        guard let t = pendingToken else { return }
        token = t
        defaults.set(t, forKey: "bat3d.link.token")
        pendingToken = nil
        sentHashes = [:]
        defaults.set(sentHashes, forKey: "bat3d.link.sent")
        for p in projects { if let d = encode(p) { schedule(p.id, data: d, delay: 0) } }
    }

    func unlink() {
        token = nil
        defaults.removeObject(forKey: "bat3d.link.token")
        tasks.values.forEach { $0.cancel() }
        tasks = [:]
        states = [:]
    }

    // MARK: Envoi

    /// Appelé à chaque enregistrement : n'envoie que si le projet a changé depuis le dernier envoi.
    func schedule(_ id: UUID, data: Data, delay: Double = 1.5, force: Bool = false) {
        guard linked else { return }
        let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        if !force, sentHashes[id.uuidString] == hash { return }
        if inflight[id] == hash { return }
        waiting[id.uuidString] = data
        tasks[id]?.cancel()
        tasks[id] = Task { [weak self] in
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            guard !Task.isCancelled else { return }
            await self?.send(id, data: data, hash: hash)
        }
    }

    /// Renvoie les projets dont le dernier envoi a échoué (retour au premier plan).
    func retryFailed() {
        for (key, data) in waiting {
            guard let id = UUID(uuidString: key), case .failed = states[id] else { continue }
            schedule(id, data: data, delay: 0, force: true)
        }
    }

    private func send(_ id: UUID, data: Data, hash: String) async {
        guard let token else { return }
        inflight[id] = hash
        defer { inflight[id] = nil }
        states[id] = .sending(0)
        let scanId = UUID().uuidString
        let scanPath = "\(base)/links/\(token)/scans/\(scanId)"
        let count = max(1, Int((Double(data.count) / Double(chunk)).rounded(.up)))
        do {
            for i in 0..<count {
                let part = data.subdata(in: (i * chunk)..<min(data.count, (i + 1) * chunk))
                try await post("\(scanPath)/parts", docId: "\(i)", fields: ["d": ["stringValue": part.base64EncodedString()]])
                states[id] = .sending(Double(i + 1) / Double(count + 1))
            }
            let name = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["name"] as? String ?? "Scan"
            try await post("\(base)/links/\(token)/scans", docId: scanId, fields: [
                "parts": ["integerValue": "\(count)"],
                "name": ["stringValue": name],
                "projectId": ["stringValue": id.uuidString],
                "size": ["integerValue": "\(data.count)"],
                "sentAt": ["timestampValue": ISO8601DateFormatter().string(from: Date())],
            ])
            sentHashes[id.uuidString] = hash
            defaults.set(sentHashes, forKey: "bat3d.link.sent")
            waiting[id.uuidString] = nil
            states[id] = .sent(Date())
        } catch is CancellationError {
            states[id] = nil
        } catch {
            states[id] = .failed(error.localizedDescription)
        }
    }

    private struct SendError: LocalizedError {
        let errorDescription: String?
    }

    private func post(_ collection: String, docId: String, fields: [String: Any]) async throws {
        guard var comps = URLComponents(string: collection) else { throw SendError(errorDescription: "Adresse invalide") }
        comps.queryItems = [URLQueryItem(name: "documentId", value: docId), URLQueryItem(name: "key", value: apiKey)]
        guard let url = comps.url else { throw SendError(errorDescription: "Adresse invalide") }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("https://dbat-d2b5d.web.app/", forHTTPHeaderField: "Referer")
        req.setValue(Bundle.main.bundleIdentifier, forHTTPHeaderField: "X-Ios-Bundle-Identifier")
        req.timeoutInterval = 60
        req.httpBody = try JSONSerialization.data(withJSONObject: ["fields": fields])
        let (body, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if code == 200 { return }
        if code == 409 { return } // morceau déjà envoyé
        if code == 403 { throw SendError(errorDescription: "Liaison refusée. Reconnectez l'iPhone depuis la WebApp (bouton iPhone).") }
        let msg = ((try? JSONSerialization.jsonObject(with: body)) as? [String: Any]).flatMap { ($0["error"] as? [String: Any])?["message"] as? String }
        throw SendError(errorDescription: msg ?? "Erreur réseau (\(code))")
    }
}

// MARK: - Interface

/// Écran de confirmation après avoir visé le QR code de la WebApp.
struct LinkConfirmSheet: View {
    @EnvironmentObject private var store: ProjectStore
    @ObservedObject var link = CloudLink.shared
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 18) {
            Image("Logo").resizable().scaledToFit().frame(width: 64, height: 64)
                .padding(16).background(Theme.skyDeep, in: RoundedRectangle(cornerRadius: 20))
                .foregroundStyle(.white)
            Text("Connecter cet iPhone à la WebApp ?")
                .font(.title2.bold()).multilineTextAlignment(.center).foregroundStyle(Theme.skyInk)
            Text("Chaque scan apparaîtra tout seul dans la WebApp, sur votre compte. Plus de fichier à envoyer.")
                .multilineTextAlignment(.center).foregroundStyle(Theme.bark.opacity(0.75))
            Button {
                link.confirmLink(sendAll: store.projects, encode: store.uploadData)
                dismiss()
            } label: {
                Label(store.projects.isEmpty ? "Connecter" : "Connecter et envoyer mes \(store.projects.count) projet\(store.projects.count > 1 ? "s" : "")",
                      systemImage: "link").frame(maxWidth: .infinity)
            }
            .buttonStyle(.candyLeaf)
            Button("Annuler") { link.pendingToken = nil; dismiss() }
                .font(.headline).foregroundStyle(Theme.skyInk.opacity(0.7))
        }
        .padding(24)
        .presentationDetents([.medium])
    }
}

/// Bandeau d'état de la liaison, sur l'accueil.
struct LinkStatusCard: View {
    @ObservedObject var link = CloudLink.shared
    @State private var help = false
    @State private var confirmUnlink = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        Card {
            HStack(spacing: 12) {
                Image(systemName: link.linked ? "checkmark.icloud.fill" : "icloud.slash")
                    .font(.title2)
                    .foregroundStyle(link.linked ? Theme.leaf : Theme.sun)
                    .frame(width: 44, height: 44)
                    .background((link.linked ? Theme.sky : Theme.sun).opacity(0.18), in: RoundedRectangle(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 2) {
                    Text(link.linked ? "WebApp connectée" : "WebApp non connectée").font(.headline).foregroundStyle(Theme.bark)
                    Text(link.linked ? "Les scans y arrivent tout seuls." : "Connectez-la pour recevoir les scans sans fichier.")
                        .font(.caption).foregroundStyle(Theme.bark.opacity(0.7))
                }
                Spacer()
                if link.linked {
                    Menu {
                        Button("Déconnecter", systemImage: "link", role: .destructive) { confirmUnlink = true }
                    } label: { Image(systemName: "ellipsis.circle").font(.title3).foregroundStyle(Theme.skyInk.opacity(0.6)) }
                } else {
                    Button("Comment ?") { help = true }.font(.subheadline.bold()).foregroundStyle(Theme.skyDeep)
                }
            }
        }
        .alert("Connecter la WebApp", isPresented: $help) {
            Button("Ouvrir la WebApp") { openURL(URL(string: "https://x3dbat.web.app/")!) }
            Button("OK", role: .cancel) {}
        } message: {
            Text("Sur l'ordinateur ou l'iPad, ouvrez la WebApp, connectez-vous (Google ou e-mail), touchez « iPhone » en haut, puis visez le QR code avec l'appareil photo de cet iPhone.")
        }
        .confirmationDialog("Les scans ne seront plus envoyés automatiquement.", isPresented: $confirmUnlink, titleVisibility: .visible) {
            Button("Déconnecter", role: .destructive) { link.unlink() }
        }
    }
}

/// État d'envoi d'un projet, sur sa fiche.
struct ProjectSendStatus: View {
    @EnvironmentObject private var store: ProjectStore
    @ObservedObject var link = CloudLink.shared
    let project: Bat3DProject

    var body: some View {
        if link.linked {
            HStack(spacing: 10) {
                switch link.states[project.id] {
                case .sending(let f):
                    ProgressView(value: f).tint(Theme.skyDeep).frame(maxWidth: 120)
                    Text("Envoi vers la WebApp…").font(.subheadline.bold()).foregroundStyle(Theme.skyDeep)
                case .failed(let msg):
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.coral)
                    Text(msg).font(.caption).foregroundStyle(Theme.coral).lineLimit(3)
                case .sent(let d):
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.leaf)
                    Text("Dans la WebApp depuis \(d.formatted(date: .omitted, time: .shortened))").font(.subheadline.bold()).foregroundStyle(Theme.leafDeep)
                case nil:
                    Image(systemName: "checkmark.icloud").foregroundStyle(Theme.leaf)
                    Text("Envoi automatique activé").font(.subheadline.bold()).foregroundStyle(Theme.leafDeep)
                }
                Spacer()
                Button {
                    if let d = store.uploadData(project) { link.schedule(project.id, data: d, delay: 0, force: true) }
                } label: { Image(systemName: "arrow.clockwise").font(.headline) }
                .accessibilityLabel("Renvoyer")
                .foregroundStyle(Theme.skyDeep)
            }
            .padding(12)
            .background(Theme.sky.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
        }
    }
}
