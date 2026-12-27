import Foundation

struct RuleCategory: Identifiable, Hashable {
    let id: String
    let name: String
    let symbol: String
    let colorHex: UInt
    let services: [RuleService]
}

struct RuleService: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let domains: [String]
    var strictOnly: Bool = false
}

// Rule data lives in RulePackData.generated.swift, emitted from
// src/data/ai-services.json by scripts/generate-blocklists.mjs.
enum RuleStore {
    static let version = RulePackData.version

    static let categories: [RuleCategory] = RulePackData.categories

    static func activeDomains(enabledCategories: Set<String>, strictMode: Bool) -> [String] {
        let domains = categories
            .filter { enabledCategories.contains($0.id) }
            .flatMap(\.services)
            .filter { strictMode || !$0.strictOnly }
            .flatMap(\.domains)

        return Array(Set(domains)).sorted()
    }

    static func activeServiceCount(enabledCategories: Set<String>, strictMode: Bool) -> Int {
        categories
            .filter { enabledCategories.contains($0.id) }
            .flatMap(\.services)
            .filter { strictMode || !$0.strictOnly }
            .count
    }

    static func adguardExport(domains: [String], allowed: [String] = [], disclaimer: String = "New AI services require rule updates.") -> String {
        let header = [
            "# Aegis AI Blocker - AdGuard/uBlock DNS filters",
            "# Rule pack: \(version)",
            "# Updated: \(RulePackData.updatedAt)",
            "# \(disclaimer)"
        ]
        let rules = domains.map { "||\($0)^" } + allowed.sorted().map { "@@||\($0)^" }
        return header.joined(separator: "\n") + "\n" + rules.joined(separator: "\n") + "\n"
    }

    // Only the ASCII hostname is saved. Never broaden www into a parent exception.
    static func normalizedDomain(_ value: String) -> String {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.utf16.count <= 2048,
              !text.contains("\\"), text.rangeOfCharacter(from: .controlCharacters) == nil else { return "" }
        let address = text.replacingOccurrences(of: #"^https?://"#, with: "", options: [.regularExpression, .caseInsensitive])
        let authority = address.prefix { !"/?#".contains($0) }
        guard !authority.isEmpty, !authority.hasSuffix(":"),
              !authority.contains(where: { $0.isWhitespace || "@%".contains($0) }),
              let url = URL(string: "https://" + authority), (url.port ?? 0) <= 65535,
              var host = url.host?.lowercased() else { return "" }
        if host.hasSuffix(".") { host.removeLast() }
        guard host.count <= 253, host.range(of: #"^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{0,58}[a-z0-9])$"#, options: .regularExpression) != nil else { return "" }
        return host
    }

    static func match(input: String, domains: [String]) -> String? {
        suffix(normalizedDomain(input), in: Set(domains))
    }

    // The most general rule wins. Compare whole labels, just as the web trie does.
    static func suffix(_ host: String, in domains: Set<String>) -> String? {
        guard !domains.isEmpty else { return nil }
        var suffix = ""
        for part in host.split(separator: ".").reversed() {
            suffix = suffix.isEmpty ? String(part) : part + "." + suffix
            if domains.contains(suffix) { return suffix }
        }
        return nil
    }
}

struct Catalog: Decodable, Sendable {
    struct Preset: Decodable, Identifiable, Sendable {
        let id: String
        let name: String
        let block: [String]
        let strict: Bool
    }

    let version: String
    let disclaimer: String
    let policies: [Preset]

    static func read(_ url: URL) throws -> Self {
        let catalog = try JSONDecoder().decode(Self.self, from: Data(contentsOf: url))
        guard catalog.version == RuleStore.version,
              catalog.policies.allSatisfy({ Set($0.block).isSubset(of: Policy.categoryIDs) })
        else { throw PolicyError.wrongPack }
        return catalog
    }

    func preset(_ id: String) -> Preset? { policies.first { $0.id == id } }
}

enum EntryKind: String, CaseIterable, Identifiable, Sendable {
    case mustWork = "Keep working"
    case mustBlock = "Keep blocked"
    case allow = "Allow"
    case block = "Block"
    var id: Self { self }
    var isCheck: Bool { self == .mustWork || self == .mustBlock }

    var key: WritableKeyPath<Policy, [String]> {
        switch self {
        case .mustWork: \.mustWork
        case .mustBlock: \.mustBlock
        case .allow: \.allowDomains
        case .block: \.blockDomains
        }
    }

    var opposite: EntryKind {
        switch self {
        case .mustWork: .mustBlock
        case .mustBlock: .mustWork
        case .allow: .block
        case .block: .allow
        }
    }
}

enum PolicyError: LocalizedError, Equatable {
    case tooLarge, invalid, wrongPack, invalidHost, alias, duplicate, opposing, tooMany

    var errorDescription: String? {
        switch self {
        case .tooLarge: "Choose a JSON policy up to 256 KB, or shorten the lists first."
        case .invalid: "Choose a valid Aegis v1 policy file with a matching preset and categories."
        case .wrongPack: "This policy uses a different catalog. Update the companion or review it in the dashboard first."
        case .invalidHost: "Use a valid hostname. Policy files must contain hostnames without paths or credentials."
        case .alias: "An exception for www also changes its parent. Enter the parent explicitly to approve that scope."
        case .duplicate: "This list already contains that site."
        case .opposing: "The same site has opposite entries. Remove the conflicting check or exception first."
        case .tooMany: "Use at most 2,000 names in each list."
        }
    }
}

struct Policy: Equatable, Codable, Sendable {
    static let categoryIDs = Set(RuleStore.categories.map(\.id))
    var enabledCategories = Dictionary(uniqueKeysWithValues: categoryIDs.map { ($0, true) })
    var activePolicyId = "custom"
    var exportFormat = "adguard"
    var strictMode = false
    var allowDomains: [String] = []
    var blockDomains: [String] = []
    var mustWork: [String] = []
    var mustBlock: [String] = []

    init() {}

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        enabledCategories = try values.decode([String: Bool].self, forKey: .enabledCategories)
        activePolicyId = try values.decode(String.self, forKey: .activePolicyId)
        exportFormat = try values.decode(String.self, forKey: .exportFormat)
        strictMode = try values.decode(Bool.self, forKey: .strictMode)
        allowDomains = try values.decode([String].self, forKey: .allowDomains)
        blockDomains = try values.decode([String].self, forKey: .blockDomains)
        // Older v1 documents predate the optional site checks.
        if values.contains(.mustWork) { mustWork = try values.decode([String].self, forKey: .mustWork) }
        if values.contains(.mustBlock) { mustBlock = try values.decode([String].self, forKey: .mustBlock) }
    }

    var enabled: Set<String> { Set(enabledCategories.filter(\.value).keys) }
    var largestList: Int { EntryKind.allCases.map { self[keyPath: $0.key].count }.max() ?? 0 }

    mutating func choose(_ preset: Catalog.Preset) {
        activePolicyId = preset.id
        strictMode = preset.strict
        enabledCategories = Dictionary(uniqueKeysWithValues: Self.categoryIDs.map { ($0, preset.block.contains($0)) })
    }

    mutating func add(_ kind: EntryKind, input: String) throws {
        let host = RuleStore.normalizedDomain(input)
        guard !host.isEmpty else { throw PolicyError.invalidHost }
        guard kind.isCheck || !host.hasPrefix("www.") else { throw PolicyError.alias }
        guard !self[keyPath: kind.key].contains(host) else { throw PolicyError.duplicate }
        guard !self[keyPath: kind.opposite.key].contains(host) else { throw PolicyError.opposing }
        guard self[keyPath: kind.key].count < 2000 else { throw PolicyError.tooMany }
        self[keyPath: kind.key].append(host)
    }

    func validate(catalog: Catalog) throws {
        guard Set(enabledCategories.keys) == Self.categoryIDs,
              ["adguard", "hosts", "dnsmasq", "plain", "safari"].contains(exportFormat)
        else { throw PolicyError.invalid }
        if activePolicyId != "custom" {
            guard let preset = catalog.preset(activePolicyId), preset.strict == strictMode,
                  Set(preset.block) == enabled else { throw PolicyError.invalid }
        }
        guard largestList <= 2000 else { throw PolicyError.tooMany }
        for kind in EntryKind.allCases {
            let names = self[keyPath: kind.key]
            guard names.count == Set(names).count else { throw PolicyError.duplicate }
            guard Set(names).isDisjoint(with: self[keyPath: kind.opposite.key]) else { throw PolicyError.opposing }
            for host in names {
                guard !host.isEmpty, RuleStore.normalizedDomain(host) == host else { throw PolicyError.invalidHost }
                guard kind.isCheck || !host.hasPrefix("www.") else { throw PolicyError.alias }
            }
        }
    }
}

struct PolicyFile: Codable, Sendable {
    static let maxBytes = 256 * 1024
    let kind: String
    let version: Int
    let createdAt: String
    let rulePackVersion: String
    let settings: Policy

    init(_ policy: Policy) {
        kind = "aegis-policy"
        version = 1
        createdAt = ISO8601DateFormatter().string(from: Date())
        rulePackVersion = RuleStore.version
        settings = policy
    }

    func encoded() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(self)
        guard data.count <= Self.maxBytes else { throw PolicyError.tooLarge }
        return data
    }

    // Older Foundation versions differ in how ISO8601FormatStyle parses
    // fractional seconds. Validate the optional fraction independently, then
    // round-trip the whole UTC seconds to reject normalized dates like Feb 30.
    private static func validTimestamp(_ text: String) -> Bool {
        guard text.range(of: #"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z\z"#,
                         options: .regularExpression) != nil else { return false }
        let seconds = text.prefix(19) + "Z"
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        guard let date = formatter.date(from: String(seconds)) else { return false }
        return formatter.string(from: date) == seconds
    }

    static func read(_ data: Data, catalog: Catalog) throws -> Policy {
        guard data.count <= maxBytes else { throw PolicyError.tooLarge }
        guard let file = try? JSONDecoder().decode(Self.self, from: data) else { throw PolicyError.invalid }
        return try file.validated(catalog: catalog)
    }

    func validated(catalog: Catalog) throws -> Policy {
        guard kind == "aegis-policy", version == 1, Self.validTimestamp(createdAt) else { throw PolicyError.invalid }
        guard rulePackVersion == catalog.version, catalog.version == RuleStore.version else { throw PolicyError.wrongPack }
        try settings.validate(catalog: catalog)
        return settings
    }

    static func readFile(at url: URL, catalog: Catalog) throws -> Policy {
        try read(readBytes(at: url), catalog: catalog)
    }

    static func readBytes(at url: URL) throws -> Data {
        // The same URL can outlive an atomic replacement of the draft.
        var url = url
        url.removeAllCachedResourceValues()
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true else { throw PolicyError.invalid }
        guard let size = values.fileSize, size <= maxBytes else { throw PolicyError.tooLarge }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        guard let data = try handle.read(upToCount: maxBytes + 1), data.count == size
        else { throw PolicyError.invalid }
        return data
    }
}

struct PolicyImpact {
    let blocked: Set<String>
    let allowed: Set<String>
    let desktop: Set<String>
    let checks: [Check]

    struct Verdict {
        let host: String
        let inherited: String?
        let exception: String?
        let desktopBlocked: Bool
        var browserBlocked: Bool { inherited != nil && exception == nil }
        var differs: Bool { desktopBlocked != browserBlocked }
    }

    struct Check: Identifiable {
        let kind: EntryKind
        let result: Verdict
        var id: String { result.host }
        var browserConflict: Bool { result.browserBlocked != (kind == .mustBlock) }
        var desktopConflict: Bool { result.desktopBlocked != (kind == .mustBlock) }
    }

    init(_ policy: Policy) {
        let base = RuleStore.activeDomains(enabledCategories: policy.enabled, strictMode: policy.strictMode)
        let allow = Set(policy.allowDomains)
        let deny = Set(base + policy.blockDomains).filter { RuleStore.suffix($0, in: allow) == nil }
        let aliases = deny.map { "www." + $0 }.filter {
            $0.count <= 253 && !$0.hasPrefix("www.www.") && RuleStore.suffix($0, in: allow) == nil
        }
        let exact = deny.union(aliases)
        blocked = deny
        allowed = allow
        desktop = exact
        checks = [EntryKind.mustWork, .mustBlock].flatMap { kind in
            policy[keyPath: kind.key].map { host in
                Check(kind: kind, result: Self.verdict(host, allow, deny, exact))
            }
        }
    }

    private static func verdict(_ host: String, _ allow: Set<String>, _ deny: Set<String>, _ exact: Set<String>) -> Verdict {
        Verdict(host: host, inherited: RuleStore.suffix(host, in: deny),
                exception: RuleStore.suffix(host, in: allow), desktopBlocked: exact.contains(host))
    }

    func preview(_ host: String) -> Verdict {
        Self.verdict(host, allowed, blocked, desktop)
    }

    var browserConflicts: Int { checks.filter(\.browserConflict).count }
    var desktopConflicts: Int { checks.filter(\.desktopConflict).count }
}

/// The same draft may yield different answers in Safari and a desktop hosts file.
struct SiteChange: Identifiable {
    enum Scope: String, CaseIterable, Identifiable {
        case all = "All changes", blocked = "New blocks", lifted = "Blocks lifted", different = "Apps differ"
        var id: Self { self }
    }

    let before: PolicyImpact.Verdict
    let after: PolicyImpact.Verdict
    let service: String?
    var id: String { after.host }
    var browserChanged: Bool { before.browserBlocked != after.browserBlocked }
    var desktopChanged: Bool { before.desktopBlocked != after.desktopBlocked }

    func matches(scope: Scope, query: String) -> Bool {
        guard query.isEmpty || id.localizedCaseInsensitiveContains(query)
                || service?.localizedCaseInsensitiveContains(query) == true else { return false }
        switch scope {
        case .all: return true
        case .blocked: return (browserChanged && after.browserBlocked) || (desktopChanged && after.desktopBlocked)
        case .lifted: return (browserChanged && !after.browserBlocked) || (desktopChanged && !after.desktopBlocked)
        case .different: return after.differs
        }
    }
}

struct ImportReview: Identifiable {
    let id = UUID()
    let original: Policy
    let source: Policy
    let proposed: Policy
    let impact: PolicyImpact
    let removed: [String]
    let added: [String]
    let desktopRemoved: [String]
    let desktopAdded: [String]
    let sites: [SiteChange]

    init(replacing current: Policy, with imported: Policy, observing extraHosts: [String] = []) throws {
        var proposed = imported
        // Preserve existing local checks. Do not drop an opposing goal silently.
        for kind in [EntryKind.mustWork, .mustBlock] {
            let names = Set(proposed[keyPath: kind.key])
            let previous = current[keyPath: kind.key]
            guard Set(previous).isDisjoint(with: proposed[keyPath: kind.opposite.key]) else { throw PolicyError.opposing }
            proposed[keyPath: kind.key].append(contentsOf: previous.filter { !names.contains($0) })
        }
        guard proposed.largestList <= 2000 else { throw PolicyError.tooMany }
        _ = try PolicyFile(proposed).encoded()
        let before = PolicyImpact(current)
        let after = PolicyImpact(proposed)
        // Include catalog names even if neither draft has a direct rule for them.
        // A parent policy can change the verdict on a known child or a desktop alias.
        var services: [String: String] = [:]
        for service in RuleStore.categories.flatMap(\.services) {
            for name in service.domains { services[name] = service.name }
        }
        let hosts = before.desktop.union(after.desktop).union(before.allowed).union(after.allowed)
            .union(services.keys).union(proposed.mustWork).union(proposed.mustBlock)
            .union(current.blockDomains).union(proposed.blockDomains).union(extraHosts)
        let changes = hosts.sorted().compactMap { host -> SiteChange? in
            let old = before.preview(host)
            let new = after.preview(host)
            guard old.browserBlocked != new.browserBlocked || old.desktopBlocked != new.desktopBlocked
            else { return nil }
            let parent = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
            return SiteChange(before: old, after: new, service: services[host] ?? services[parent])
        }
        original = current
        source = imported
        self.proposed = proposed
        impact = after
        sites = changes
        removed = changes.filter { $0.browserChanged && $0.before.browserBlocked }.map(\.id)
        added = changes.filter { $0.browserChanged && $0.after.browserBlocked }.map(\.id)
        desktopRemoved = before.desktop.subtracting(after.desktop).sorted()
        desktopAdded = after.desktop.subtracting(before.desktop).sorted()
    }
}
