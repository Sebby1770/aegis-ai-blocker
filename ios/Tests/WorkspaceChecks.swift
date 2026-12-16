import Foundation

@main
struct WorkspaceChecks {
    @MainActor static func main() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let file = folder.appending(path: "policy.json")
        defer { try? FileManager.default.removeItem(at: folder) }
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        let workspace = PolicyWorkspace(catalog: catalog, file: file)
        precondition(!workspace.needsReset && workspace.undoStack.isEmpty)
        workspace.edit { $0.choose(catalog.preset("focus")!) }
        workspace.edit { try $0.add(.mustWork, input: "https://api.openai.com/secret") }
        precondition(workspace.impact.browserConflicts == 1)
        workspace.edit { try $0.add(.allow, input: "api.openai.com") }
        precondition(workspace.impact.browserConflicts == 0)
        let saved = try PolicyFile.readFile(at: file, catalog: catalog)
        precondition(saved == workspace.policy && saved.mustWork == ["api.openai.com"])
        workspace.undo()
        precondition(workspace.impact.browserConflicts == 1 && workspace.redoStack.count == 1)
        workspace.redo()
        precondition(workspace.policy == saved)
        workspace.undo()
        workspace.edit { try $0.add(.mustBlock, input: "chatgpt.com") }
        precondition(workspace.redoStack.isEmpty)
        for number in 1...15 {
            workspace.edit { try $0.add(.block, input: "private\(number).example") }
        }
        precondition(workspace.undoStack.count == 10)
        let restored = PolicyWorkspace(catalog: catalog, file: file)
        precondition(restored.policy == workspace.policy && restored.undoStack.isEmpty)
        restored.edit { try $0.add(.mustBlock, input: "api.openai.com") }
        precondition(restored.message != nil && restored.policy == workspace.policy)
        try Data("damaged".utf8).write(to: file)
        let damaged = PolicyWorkspace(catalog: catalog, file: file)
        precondition(damaged.needsReset)
        damaged.edit { try $0.add(.block, input: "test.example") }
        let untouched = try Data(contentsOf: file)
        precondition(untouched == Data("damaged".utf8))
        damaged.clear()
        precondition(!damaged.needsReset && !FileManager.default.fileExists(atPath: file.path))
        workspace.clear()
        precondition(workspace.undoStack.isEmpty && workspace.redoStack.isEmpty && workspace.query.isEmpty)
        print("Companion local persistence, undo, redo, corruption handling and reset passed")
    }
}
