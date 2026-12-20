import SwiftUI

@main
struct Bat3DApp: App {
    @StateObject private var store = ProjectStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
                .tint(Theme.leaf)
                .fontDesign(.rounded)
                .preferredColorScheme(.light)
                .environment(\.locale, Locale(identifier: "fr_FR"))
        }
    }
}
