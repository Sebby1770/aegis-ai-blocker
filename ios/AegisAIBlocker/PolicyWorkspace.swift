import Foundation
import Observation

/// Library snapshots are independent of the draft. Earlier edits and the site tester stay in memory.
@MainActor @Observable
final class PolicyWorkspace {
    let catalog: Catalog
    private let file: URL
    private(set) var policy: Policy
    private(set) var impact: PolicyImpact
    private(set) var undoStack = [Policy]()
    private(set) var redoStack = [Policy]()
    private(set) var needsReset = false
    var message: String?
    var query = "api.openai.com"

    init(catalog: Catalog, file: URL = URL.applicationSupportDirectory.appending(path: "Aegis/policy-v1.json")) {
        self.catalog = catalog
        self.file = file
        var draft = Policy()
        var unreadable = false
        if FileManager.default.fileExists(atPath: file.path) {
            do { draft = try PolicyFile.readFile(at: file, catalog: catalog) }
            catch { unreadable = true }
        }
        policy = draft
        impact = PolicyImpact(draft)
        needsReset = unreadable
    }

    func edit(_ change: (inout Policy) throws -> Void) {
        var next = policy
        do { try change(&next) }
        catch { message = error.localizedDescription; return }
        guard next != policy else { return }
        let previous = policy
        guard save(next) else { return }
        undoStack = Array((undoStack + [previous]).suffix(10))
        redoStack.removeAll()
    }

    @discardableResult
    func replace(_ review: ImportReview) -> Bool {
        guard !needsReset, review.original == policy else {
            message = "The draft changed. Compare again to review the latest differences."
            return false
        }
        guard review.proposed != policy else { return false }
        edit { $0 = review.proposed }
        return policy == review.proposed
    }

    func undo() {
        let previous = policy
        guard let next = undoStack.last, save(next) else { return }
        undoStack.removeLast()
        redoStack.append(previous)
    }

    func redo() {
        let previous = policy
        guard let next = redoStack.last, save(next) else { return }
        redoStack.removeLast()
        undoStack.append(previous)
    }

    func clear() {
        do {
            if FileManager.default.fileExists(atPath: file.path) {
                try FileManager.default.removeItem(at: file)
            }
            policy = Policy()
            impact = PolicyImpact(policy)
            query = ""
            undoStack.removeAll()
            redoStack.removeAll()
            needsReset = false
        } catch {
            message = "Could not clear the local draft. Unlock this device and try again."
        }
    }

    static func writePrivate(_ data: Data, to file: URL) throws {
        var parent = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try parent.setResourceValues(values)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
    }

    private func save(_ next: Policy) -> Bool {
        guard !needsReset else { return false }
        do {
            let data = try PolicyFile(next).encoded()
            try Self.writePrivate(data, to: file)
            policy = next
            impact = PolicyImpact(next)
            return true
        } catch let error as PolicyError {
            message = error.localizedDescription
        } catch {
            message = "The change could not be saved. Check available storage and unlock this device."
        }
        return false
    }
}
