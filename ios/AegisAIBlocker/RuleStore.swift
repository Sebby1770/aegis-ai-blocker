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

    static func adguardExport(domains: [String]) -> String {
        let header = """
        # Aegis AI Blocker - AdGuard/uBlock DNS filters
        # Rule pack: \(version)
        # New AI services require rule updates.

        """

        return header + domains.map { "||\($0)^" }.joined(separator: "\n")
    }

    static func normalizedDomain(_ value: String) -> String {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty, trimmed.utf8.count <= 2048,
              !trimmed.contains("\\"),
              let url = URL(string: trimmed.contains("://") ? trimmed : "https://\(trimmed)"),
              url.scheme == "https" || url.scheme == "http", url.user == nil, url.password == nil,
              var host = url.host?.lowercased() else { return "" }
        if host.hasSuffix(".") { host.removeLast() }
        guard host.count <= 253, host.range(of: #"^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{0,58}[a-z0-9])$"#, options: .regularExpression) != nil else { return "" }
        return host
    }

    static func match(input: String, domains: [String]) -> String? {
        let domain = normalizedDomain(input)
        return domains.filter { domain == $0 || domain.hasSuffix(".\($0)") }
            .min { $0.count < $1.count }
    }
}
