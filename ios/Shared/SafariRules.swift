import Foundation

// Both processes use this representation. The extension receives only effective
// hostnames. It never decodes an imported policy or runs a user-provided regex.
struct SafariRules: Codable, Equatable, Sendable {
    let blocks: [String]
    let allows: [String]

    static let off = SafariRules(blocks: [], allows: [])

    struct Rule: Codable, Equatable {
        struct Trigger: Codable, Equatable {
            let filter: String
            enum CodingKeys: String, CodingKey { case filter = "url-filter" }
        }
        struct Action: Codable, Equatable {
            let type: String
        }

        let trigger: Trigger
        let action: Action

        init(_ filter: String, action: String) {
            trigger = Trigger(filter: filter)
            self.action = Action(type: action)
        }
    }

    func validate() throws {
        let names = blocks + allows
        guard names.count <= 5000, Set(names).count == names.count,
              !blocks.isEmpty || allows.isEmpty,
              names.allSatisfy(Self.validHost)
        else { throw SafariFailure.storage }
    }

    private static func validHost(_ host: String) -> Bool {
        guard host.utf8.count <= 253 else { return false }
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        return labels.count > 1 && labels.allSatisfy { label in
            (1...63).contains(label.utf8.count) && !label.hasPrefix("-") && !label.hasSuffix("-") &&
            label.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }
        }
    }

    // WebKit uses canonical URLs (including the slash after the authority).
    // Alternation and an end anchor inside a group aren't valid URL filters.
    // Keep credentials, other hosts, paths and query strings out of the match.
    private static func filter(_ host: String) -> String {
        #"^https?://([^/?#@]*@)?([^/:@?#]+\.)?"# +
        host.replacingOccurrences(of: ".", with: #"\."#) + #"\.?(:[0-9]+)?/"#
    }

    func encoded() throws -> Data {
        try validate()
        // WebKit requires a non-empty list. This passive rule only affects our list.
        if blocks.isEmpty {
            return try JSONEncoder().encode([Rule(".*", action: "ignore-previous-rules")])
        }
        let blockRules = blocks.map { Rule(Self.filter($0), action: "block") }
        let exceptions = allows.map { Rule(Self.filter($0), action: "ignore-previous-rules") }
        return try JSONEncoder().encode(blockRules + exceptions)
    }
}

enum SafariFailure: LocalizedError {
    case noGroup, storage, disabled, unknown, stale, conflict, empty, reload

    var errorDescription: String? {
        switch self {
        case .noGroup:
            "This build can’t share rules with Safari. Use a build provisioned for the Aegis App Group."
        case .storage:
            "Couldn’t read or save the shared rules. Unlock this device and retry. To stop blocking, disable Aegis in Safari settings."
        case .disabled:
            "Enable Aegis in Safari settings, then return here and refresh."
        case .unknown:
            "Safari didn’t report the extension status. Check Safari settings and refresh."
        case .stale:
            "The draft or shared rules changed. Review the latest settings first."
        case .conflict:
            "Resolve browser conflicts in Checks before applying to Safari."
        case .empty:
            "Choose sites to block or clear the Safari rules."
        case .reload:
            "Safari didn’t confirm the reload. Previous rules may still be active. Retry or disable Aegis in Safari settings."
        }
    }
}

struct SafariSnapshot: Codable, Equatable, Sendable {
    let rules: SafariRules
    let confirmedAt: Date?
    var pending: Bool { confirmedAt == nil }
}

struct SafariStore: Sendable {
    let directory: URL?
    private static let maxBytes = 512 * 1024
    private var url: URL? { directory?.appending(path: "safari-v1.json") }

    static func shared() -> Self {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "AegisAppGroup") as? String,
              group.hasPrefix("group."),
              let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return SafariStore(directory: nil) }
        return SafariStore(directory: root.appending(path: "Library/Application Support/Aegis"))
    }

    func read() throws -> SafariSnapshot? {
        guard let url else { throw SafariFailure.noGroup }
        do {
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            guard let data = try handle.read(upToCount: Self.maxBytes + 1), data.count <= Self.maxBytes
            else { throw SafariFailure.storage }
            let snapshot = try JSONDecoder().decode(SafariSnapshot.self, from: data)
            try snapshot.rules.validate()
            return snapshot
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return nil
        } catch { throw SafariFailure.storage }
    }

    func save(_ snapshot: SafariSnapshot) throws {
        guard var directory, let url else { throw SafariFailure.noGroup }
        do {
            try snapshot.rules.validate()
            let data = try JSONEncoder().encode(snapshot)
            guard data.count <= Self.maxBytes else { throw SafariFailure.storage }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try directory.setResourceValues(values)
            try data.write(to: url, options: [.atomic, .completeFileProtection])
        } catch { throw SafariFailure.storage }
    }
}
