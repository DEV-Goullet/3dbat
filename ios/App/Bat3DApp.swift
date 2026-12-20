import SwiftUI

@main
struct Bat3DApp: App {
    @StateObject private var store = ProjectStore()
    @StateObject private var link = CloudLink.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
                .tint(Theme.leaf)
                .fontDesign(.rounded)
                .preferredColorScheme(.light)
                .environment(\.locale, Locale(identifier: "fr_FR"))
                .onOpenURL { link.handle(url: $0) }
                .sheet(isPresented: Binding(get: { link.pendingToken != nil }, set: { if !$0 { link.pendingToken = nil } })) {
                    LinkConfirmSheet().environmentObject(store)
                }
                .onChange(of: phase) { _, p in if p == .active { link.retryFailed() } }
        }
    }
}
