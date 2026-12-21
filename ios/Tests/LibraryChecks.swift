import Foundation

@main
struct LibraryChecks {
    @MainActor
    static func main() async throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appending(path: "library.json")
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        let workspace = PolicyWorkspace(catalog: catalog, file: folder.appending(path: "draft.json"))
        let library = PolicyLibrary(file: file)
        try rejects(LibraryError.unavailable) { try library.save(Policy(), named: "Before loading", catalog: catalog) }
        await library.load(catalog: catalog)
        precondition(library.phase == .ready && library.entries.isEmpty)

        var focus = Policy()
        focus.choose(catalog.preset("focus")!)
        try focus.add(.allow, input: "https://api.openai.com/private?key=secret")
        try focus.add(.block, input: "distraction.example")
        try focus.add(.mustBlock, input: "chatgpt.com")
        try library.save(focus, named: "  Study hours  ", catalog: catalog)
        let study = library.entries[0]
        precondition(study.name == "Study hours" && study.policy == focus)
        let saved = try Data(contentsOf: file)
        precondition(!String(decoding: saved, as: UTF8.self).contains("key=secret"))
        let reopened = PolicyLibrary(file: file)
        await reopened.load(catalog: catalog)
        precondition(reopened.entries == library.entries)
        for invalid in ["    ", "one\ntwo", "bad\u{202E}title", String(repeating: "x", count: 41)] {
            try rejects(LibraryError.invalidName) { try library.rename(study, to: invalid) }
        }
        try rejects(LibraryError.duplicate) { try library.save(focus, named: "STUDY HOURS", catalog: catalog) }
        var invalid = focus
        invalid.blockDomains = ["http://example.com/private"]
        try rejects(PolicyError.invalidHost) { try library.save(invalid, named: "Wrong", catalog: catalog) }
        let intact = try Data(contentsOf: file)
        precondition(intact == saved)

        workspace.edit { try $0.add(.mustWork, input: "api.openai.com") }
        workspace.edit { try $0.add(.mustWork, input: "mine.example") }
        let original = workspace.policy
        let review = try study.compare(with: original)
        precondition(review.proposed.mustWork == original.mustWork && review.proposed.mustBlock == focus.mustBlock)
        precondition(review.impact.browserConflicts == 0 && review.impact.desktopConflicts == 0)
        let alias = review.sites.first { $0.id == "www.distraction.example" }!
        precondition(alias.browserChanged && alias.desktopChanged)
        precondition(alias.matches(scope: .blocked, query: "DISTRACTION"))
        precondition(!alias.matches(scope: .lifted, query: ""))
        precondition(!alias.matches(scope: .different, query: ""))
        precondition(review.sites.contains { $0.id == "api.openai.com" && $0.matches(scope: .lifted, query: "OpenAI") })
        precondition(review.sites.map(\.id) == review.sites.map(\.id).sorted())
        precondition(review.sites.filter(\.desktopChanged).count == review.desktopAdded.count + review.desktopRemoved.count)
        precondition(workspace.policy == original && study.policy.mustWork.isEmpty)

        let restored = try library.restore(study, review: review, into: workspace)
        precondition(restored && workspace.policy == review.proposed)
        workspace.undo()
        precondition(workspace.policy == original)
        workspace.redo()
        precondition(workspace.policy == review.proposed)
        let stale = try library.restore(study, review: review, into: workspace)
        precondition(!stale && workspace.message != nil)
        workspace.undo()
        var other = original
        try other.add(.mustWork, input: "chatgpt.com")
        try rejects(PolicyError.opposing) { _ = try study.compare(with: other) }
        let unrelated = try ImportReview(replacing: original, with: Policy())
        try rejects(LibraryError.stale) { _ = try library.restore(study, review: unrelated, into: workspace) }
        precondition(workspace.policy == original)
        let export = try PolicyFile(study.policy).encoded()
        let imported = try PolicyFile.read(export, catalog: catalog)
        precondition(imported == focus && imported.mustWork.isEmpty)

        // Browser and desktop outcomes may change independently.
        var additive = focus
        try additive.add(.block, input: "child.distraction.example")
        let inherited = try ImportReview(replacing: focus, with: additive)
        let child = inherited.sites.first { $0.id == "child.distraction.example" }!
        precondition(!child.browserChanged && child.desktopChanged)
        let reverse = try ImportReview(replacing: additive, with: focus)
        precondition(reverse.sites.contains { $0.id == child.id && $0.matches(scope: .different, query: "child") })
        precondition(reverse.sites.allSatisfy { !$0.matches(scope: .all, query: "missing") })
        let conflicts = try ImportReview(replacing: original, with: Policy())
        precondition(conflicts.impact.browserConflicts > 0)

        let staleGeneration = library.generation
        try library.rename(study, to: "Focus")
        precondition(library.entries[0].id == study.id)
        try rejects(LibraryError.stale) { try library.remove(study) }
        try rejects(LibraryError.stale) { _ = try library.restore(study, review: review, into: workspace) }
        try rejects(LibraryError.stale) { try library.erase(expected: staleGeneration) }
        for index in 2...PolicyLibrary.capacity {
            try library.save(Policy(), named: "Copy \(index)", catalog: catalog)
        }
        try rejects(LibraryError.full) { try library.save(Policy(), named: "Overflow", catalog: catalog) }
        precondition(library.entries.count == 10 && library.entries.last?.name == "Focus")
        try rejects(LibraryError.duplicate) { try library.rename(library.entries[0], to: "focus") }
        try library.remove(library.entries[0])
        precondition(library.entries.count == 9)
        workspace.clear()
        precondition(library.entries.count == 9 && FileManager.default.fileExists(atPath: file.path))
        workspace.edit { try $0.add(.mustBlock, input: "separate.example") }
        try library.erase(expected: library.generation)
        precondition(library.entries.isEmpty && !FileManager.default.fileExists(atPath: file.path))
        precondition(workspace.policy.mustBlock == ["separate.example"])

        try Data("damaged".utf8).write(to: file)
        let damaged = PolicyLibrary(file: file)
        await damaged.load(catalog: catalog)
        precondition(damaged.phase == .unavailable)
        try rejects(LibraryError.unavailable) { try damaged.save(focus, named: "Attempt", catalog: catalog) }
        let untouched = try Data(contentsOf: file)
        precondition(untouched == Data("damaged".utf8))
        let beforeRetry = damaged.generation
        try saved.write(to: file)
        await damaged.load(catalog: catalog)
        precondition(damaged.phase == .ready && damaged.entries == [study])
        try rejects(LibraryError.stale) { try damaged.erase(expected: beforeRetry) }

        // A failed save must not change the in-memory list or delete a directory.
        try FileManager.default.removeItem(at: file)
        try FileManager.default.createDirectory(at: file, withIntermediateDirectories: false)
        try rejects(LibraryError.writeFailed) { try damaged.save(Policy(), named: "New", catalog: catalog) }
        try rejects(LibraryError.writeFailed) { try damaged.remove(study) }
        precondition(damaged.entries == [study] && FileManager.default.fileExists(atPath: file.path))
        try FileManager.default.removeItem(at: file)

        let oversized = Data(count: 3 * 1024 * 1024)
        try oversized.write(to: file)
        let big = PolicyLibrary(file: file)
        await big.load(catalog: catalog)
        precondition(big.phase == .unavailable)
        try big.erase(expected: big.generation)
        precondition(big.phase == .ready && big.entries.isEmpty)
        print("Library persistence, privacy, search, app differences, restore, undo, stale review, deletion and recovery passed.")
    }

    @MainActor
    static func rejects<E: Error & Equatable>(_ expected: E, action: () throws -> Void) throws {
        do {
            try action()
            preconditionFailure("Expected \(expected)")
        } catch let error as E { precondition(error == expected) }
    }
}
