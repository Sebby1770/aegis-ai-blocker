import Foundation

let domains = ["api.example.com", "example.com"]
precondition(RuleStore.match(input: "https://API.EXAMPLE.com.:443/health", domains: domains) == "example.com")
precondition(RuleStore.match(input: "api.www.example.com", domains: ["api.example.com"]) == nil)
precondition(RuleStore.match(input: "notexample.com", domains: domains) == nil)
precondition(RuleStore.normalizedDomain("https://user:pass@example.com") == "")
precondition(RuleStore.normalizedDomain("file:///etc/hosts") == "")
precondition(RuleStore.normalizedDomain("127.0.0.1") == "")
precondition(RuleStore.adguardExport(domains: domains).contains("||api.example.com^"))
print("Companion rule checks passed")

// Reuse the pinned expectations across Chromium, Swift and the native helper.
// The companion previews browser suffix rules and never installs them.
struct Baseline: Decodable {
    struct Verdicts: Decodable { let browser: [String?] }
    let hosts: [String]
    let presets: [String: Verdicts]
}
struct Catalog: Decodable {
    struct Policy: Decodable {
        let id: String
        let strict: Bool
        let block: [String]
    }
    let policies: [Policy]
}
func load<T: Decodable>(_ type: T.Type, _ file: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(contentsOf: URL(fileURLWithPath: file)))
}
let baseline = try load(Baseline.self, "rules/baseline-2026-06-11.json")
let catalog = try load(Catalog.self, "src/data/ai-services.json")
var count = 0
for policy in catalog.policies {
    let active = RuleStore.activeDomains(enabledCategories: Set(policy.block), strictMode: policy.strict)
    guard let expected = baseline.presets[policy.id]?.browser, expected.count == baseline.hosts.count else {
        fatalError("Missing expected outcomes for " + policy.id)
    }
    for (index, host) in baseline.hosts.enumerated() {
        precondition(RuleStore.match(input: host, domains: active) == expected[index], policy.id + " " + host)
        count += 1
    }
}
precondition(count == 882)
print("All 882 companion rule comparisons passed")
