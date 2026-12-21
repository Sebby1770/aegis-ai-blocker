import Foundation
import Observation

struct SavedPolicy: Codable, Identifiable, Equatable, Sendable {
    let id: UUID
    var name: String
    let date: Date
    let policy: Policy

    func compare(with draft: Policy) throws -> ImportReview {
        try ImportReview(replacing: draft, with: policy)
    }
}

enum LibraryError: LocalizedError, Equatable {
    case unavailable, invalidName, duplicate, full, stale, writeFailed
    var errorDescription: String? {
        switch self {
        case .unavailable: "Unlock this device and try again. The saved library was left untouched."
        case .invalidName: "Choose a name with 1–40 characters on one line."
        case .duplicate: "There’s already a copy with that name. Choose another."
        case .full: "This device holds ten copies. Remove one before saving another."
        case .stale: "The saved copy changed. Open it again to review the latest version."
        case .writeFailed: "Couldn’t update the library. Unlock this device and check available space."
        }
    }
}

/// The archive never enters the App Group. Each entry is a self-contained local
/// copy. Updating a draft cannot change copies even if they share a preset.
@MainActor @Observable
final class PolicyLibrary {
    enum Phase { case initial, loading, ready, unavailable }
    private struct Archive: Codable {
        let version: Int
        let rulePack: String
        let entries: [SavedPolicy]
    }

    nonisolated static let capacity = 10
    private nonisolated static let maxBytes = capacity * (PolicyFile.maxBytes + 1024)
    private let file: URL
    private(set) var entries: [SavedPolicy] = []
    private(set) var phase: Phase = .initial
    private(set) var generation = UUID()

    init(file: URL = URL.applicationSupportDirectory.appending(path: "Aegis/library-v1.json")) {
        self.file = file
    }

    private nonisolated static func clean(_ value: String) throws -> String {
        let name = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (1...40).contains(name.count), name.utf8.count <= 200,
              name.rangeOfCharacter(from: .controlCharacters.union(.newlines)) == nil
        else { throw LibraryError.invalidName }
        return name
    }

    private nonisolated static func read(_ file: URL, catalog: Catalog) throws -> [SavedPolicy] {
        let handle: FileHandle
        do {
            handle = try FileHandle(forReadingFrom: file)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return []
        }
        defer { try? handle.close() }
        let size = try handle.seekToEnd()
        guard size <= UInt64(maxBytes) else { throw LibraryError.unavailable }
        try handle.seek(toOffset: 0)
        guard let data = try handle.read(upToCount: maxBytes + 1), data.count == Int(size)
        else { throw LibraryError.unavailable }
        let archive = try JSONDecoder().decode(Archive.self, from: data)
        guard archive.version == 1, archive.rulePack == catalog.version, archive.entries.count <= capacity
        else { throw LibraryError.unavailable }
        var ids = Set<UUID>()
        var names = Set<String>()
        for item in archive.entries {
            guard ids.insert(item.id).inserted, try clean(item.name) == item.name,
                  names.insert(item.name.lowercased()).inserted
            else { throw LibraryError.unavailable }
            try item.policy.validate(catalog: catalog)
            _ = try PolicyFile(item.policy).encoded()
        }
        return archive.entries
    }

    func load(catalog: Catalog) async {
        guard phase == .initial || phase == .unavailable else { return }
        phase = .loading
        do {
            let saved = try await Task.detached(priority: .userInitiated) { [file] in
                try Self.read(file, catalog: catalog)
            }.value
            entries = saved
            generation = UUID()
            phase = .ready
        } catch {
            phase = .unavailable
        }
    }

    func save(_ policy: Policy, named name: String, catalog: Catalog) throws {
        guard phase == .ready else { throw LibraryError.unavailable }
        guard entries.count < Self.capacity else { throw LibraryError.full }
        let title = try checkedName(name)
        try policy.validate(catalog: catalog)
        _ = try PolicyFile(policy).encoded()
        let item = SavedPolicy(id: UUID(), name: title, date: Date(), policy: policy)
        try commit([item] + entries)
    }

    func rename(_ item: SavedPolicy, to name: String) throws {
        var updated = entries
        let index = try index(of: item)
        updated[index].name = try checkedName(name, except: item.id)
        try commit(updated)
    }

    func remove(_ item: SavedPolicy) throws {
        var updated = entries
        updated.remove(at: try index(of: item))
        try commit(updated)
    }

    func erase(expected: UUID) throws {
        guard generation == expected, phase == .ready || phase == .unavailable else { throw LibraryError.stale }
        try commit([])
    }

    func restore(_ item: SavedPolicy, review: ImportReview, into workspace: PolicyWorkspace) throws -> Bool {
        _ = try index(of: item)
        // Do not substitute a different policy for the one the user approved.
        guard item.policy == review.source else { throw LibraryError.stale }
        return workspace.replace(review)
    }

    private func index(of item: SavedPolicy) throws -> Int {
        guard phase == .ready, let index = entries.firstIndex(of: item) else { throw LibraryError.stale }
        return index
    }

    private func checkedName(_ value: String, except id: UUID? = nil) throws -> String {
        let name = try Self.clean(value)
        guard !entries.contains(where: { $0.id != id && $0.name.lowercased() == name.lowercased() })
        else { throw LibraryError.duplicate }
        return name
    }

    private func commit(_ next: [SavedPolicy]) throws {
        do {
            if next.isEmpty {
                let values = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
                guard values.isRegularFile == true, values.isSymbolicLink != true else { throw LibraryError.writeFailed }
                try FileManager.default.removeItem(at: file)
            } else {
                let data = try JSONEncoder().encode(Archive(version: 1, rulePack: RuleStore.version, entries: next))
                guard data.count <= Self.maxBytes else { throw LibraryError.writeFailed }
                try PolicyWorkspace.writePrivate(data, to: file)
            }
        } catch {
            throw LibraryError.writeFailed
        }
        entries = next
        generation = UUID()
        phase = .ready
    }
}
