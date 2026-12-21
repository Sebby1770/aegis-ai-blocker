import SwiftUI

@main
struct AegisAIBlockerApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var safari = SafariController()
    @State private var library = PolicyLibrary()
    @State private var workspace: PolicyWorkspace? = {
        guard let url = Bundle.main.url(forResource: "ai-services", withExtension: "json"),
              let catalog = try? Catalog.read(url) else { return nil }
        return PolicyWorkspace(catalog: catalog)
    }()

    var body: some Scene {
        WindowGroup {
            Group {
                if let workspace {
                    ContentView(workspace: workspace, safari: safari, library: library)
                } else {
                    NavigationStack {
                        Text("The catalog is unavailable. Update Aegis before editing your policy.")
                            .padding()
                        SafariView(controller: safari, workspace: nil)
                            .navigationTitle("Safari")
                    }
                    .tint(.aegis)
                }
            }
            .task(id: scenePhase) {
                if scenePhase == .active { await safari.refresh() }
            }
        }
    }
}
