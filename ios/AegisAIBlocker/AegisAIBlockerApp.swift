import SwiftUI

@main
struct AegisAIBlockerApp: App {
    @State private var workspace: PolicyWorkspace? = {
        guard let url = Bundle.main.url(forResource: "ai-services", withExtension: "json"),
              let catalog = try? Catalog.read(url) else { return nil }
        return PolicyWorkspace(catalog: catalog)
    }()

    var body: some Scene {
        WindowGroup {
            if let workspace {
                ContentView(workspace: workspace)
            } else {
                ContentUnavailableView(
                    "Catalog unavailable", systemImage: "exclamationmark.triangle",
                    description: Text("The bundled rules could not be verified. Update the companion and try again.")
                )
            }
        }
    }
}
