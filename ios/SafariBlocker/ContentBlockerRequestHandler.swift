import Foundation
import UniformTypeIdentifiers

final class ContentBlockerRequestHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        do {
            // Before the first explicit approval, deliver a passive list.
            // An inaccessible or damaged file is an error, never a silent reset.
            let snapshot = try SafariStore.shared().read()
            let rules = try (snapshot?.rules ?? .off).encoded()
            let provider = NSItemProvider(item: rules as NSData, typeIdentifier: UTType.json.identifier)
            let item = NSExtensionItem()
            item.attachments = [provider]
            context.completeRequest(returningItems: [item])
        } catch {
            context.cancelRequest(withError: error)
        }
    }
}
