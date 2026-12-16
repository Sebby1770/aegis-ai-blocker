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
    struct Verdicts: Decodable { let browser: [String?]; let desktop: String }
    let hosts: [String]
    let presets: [String: Verdicts]
}
func load<T: Decodable>(_ type: T.Type, _ file: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(contentsOf: URL(fileURLWithPath: file)))
}
func expectPolicy(_ name: String, _ operation: () throws -> Policy, line: UInt = #line) -> Policy {
    do { return try operation() }
    catch { fatalError("Policy case '\(name)' failed on line \(line): \(error)") }
}

let baseline = try load(Baseline.self, "rules/baseline-2026-06-11.json")
let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
var count = 0
for policy in catalog.policies {
    let active = RuleStore.activeDomains(enabledCategories: Set(policy.block), strictMode: policy.strict)
    guard let expected = baseline.presets[policy.id]?.browser, expected.count == baseline.hosts.count else {
        fatalError("Missing expected outcomes for " + policy.id)
    }
    var draft = Policy()
    draft.choose(policy)
    let saved = try PolicyFile(draft).encoded()
    let restored = expectPolicy("native round trip " + policy.id, { try PolicyFile.read(saved, catalog: catalog) })
    precondition(restored == draft)
    let impact = PolicyImpact(restored)
    let exact = Array(baseline.presets[policy.id]!.desktop)
    for (index, host) in baseline.hosts.enumerated() {
        precondition(RuleStore.match(input: host, domains: active) == expected[index], policy.id + " " + host)
        precondition(impact.preview(host).browserBlocked == (expected[index] != nil))
        precondition(impact.preview(host).desktopBlocked == (exact[index] == "1"))
        count += 1
    }
}
precondition(count == 882)
print("All 882 companion rule comparisons passed")

func rejects(_ expected: PolicyError, _ run: () throws -> Void) {
    do {
        try run()
        fatalError("Expected rejection \(expected)")
    } catch {
        precondition(error as? PolicyError == expected, "Unexpected error \(error)")
    }
}

for bad in ["ftp://example.com", "user@example.com", "https://a%2eb.example", "example.com:",
            "example.com:65536", "example.com\nprivate", "a\\b.example", "*.example", "127.0.0.1"] {
    precondition(RuleStore.normalizedDomain(bad).isEmpty, bad)
}
precondition(RuleStore.normalizedDomain("https://bücher.example/x") == "xn--bcher-kva.example")
let standard = PolicyImpact(Policy())
let export = RuleStore.adguardExport(domains: standard.blocked.sorted(), disclaimer: catalog.disclaimer)
let fixture = try String(contentsOfFile: "rules/generated/adguard.txt", encoding: .utf8)
precondition(export == fixture)

var focus = Policy()
focus.choose(catalog.preset("focus")!)
try focus.add(.mustWork, input: "https://API.Openai.com:443/private?secret=1")
try focus.add(.mustBlock, input: "chatgpt.com")
let before = PolicyImpact(focus)
precondition(before.browserConflicts == 1 && before.desktopConflicts == 0)
precondition(before.preview("api.openai.com").inherited == "openai.com")
precondition(before.preview("api.openai.com").differs)
precondition(before.preview("www.openai.com").desktopBlocked)
precondition(!before.preview("www.www.openai.com").desktopBlocked)
precondition(!before.preview("unrelatedopenai.com").browserBlocked)
rejects(.alias) { try focus.add(.allow, input: "www.openai.com") }
rejects(.duplicate) { try focus.add(.mustWork, input: "api.openai.com") }
rejects(.opposing) { try focus.add(.mustBlock, input: "api.openai.com") }
try focus.add(.allow, input: "api.openai.com")
try focus.add(.block, input: "work.example")
try focus.add(.block, input: "docs.api.openai.com")
try focus.add(.mustWork, input: "www.needed.example")
let after = PolicyImpact(focus)
precondition(after.browserConflicts == 0 && after.desktopConflicts == 0)
precondition(after.preview("www.work.example").desktopBlocked)
precondition(!after.preview("files.work.example").desktopBlocked)
precondition(after.preview("files.work.example").browserBlocked)
precondition(!after.preview("docs.api.openai.com").browserBlocked)
precondition(!after.desktop.contains("docs.api.openai.com"))
precondition(RuleStore.adguardExport(domains: after.blocked.sorted(), allowed: focus.allowDomains).hasSuffix("@@||api.openai.com^\n"))
let encoded = try PolicyFile(focus).encoded()
precondition(!String(decoding: encoded, as: UTF8.self).contains("private"))
let json = try JSONSerialization.jsonObject(with: encoded) as! [String: Any]
func decode(replacing patch: [String: Any]) throws -> Policy {
    let json = try JSONSerialization.jsonObject(with: encoded) as! [String: Any]
    let updated = json.merging(patch, uniquingKeysWith: { _, new in new })
    return try PolicyFile.read(JSONSerialization.data(withJSONObject: updated), catalog: catalog)
}
let incoming = expectPolicy("dashboard milliseconds", {
    try decode(replacing: ["createdAt": "2026-12-16T01:59:02.352Z", "privateUnknownField": "redacted"])
})
for timestamp in ["2026-12-16T01:59:02Z", "2024-02-29T23:59:59.123456Z", "2026-01-01T00:00:00.0Z"] {
    let parsed = expectPolicy(timestamp, { try decode(replacing: ["createdAt": timestamp]) })
    precondition(parsed == focus)
}
for badTime in ["2026-12-16T01:59:02.Z", "2026-12-16T01:59:02.352", "2026-12-16T01:59:02.352Z\n",
                "2026-02-29T01:59:02Z", "2026-12-16T01:59:02+00:00", "01:59:02.352Z"] {
    rejects(.invalid) { _ = try decode(replacing: ["createdAt": badTime]) }
}
precondition(incoming == focus)
let reexported = try PolicyFile(incoming).encoded()
precondition(!String(decoding: reexported, as: UTF8.self).contains("redacted"))
var legacy = json["settings"] as! [String: Any]
legacy.removeValue(forKey: "mustWork")
legacy.removeValue(forKey: "mustBlock")
let old = expectPolicy("legacy settings", { try decode(replacing: ["settings": legacy]) })
precondition(old.mustWork.isEmpty && old.mustBlock.isEmpty)
rejects(.invalid) { _ = try decode(replacing: ["createdAt": "invalid"]) }
rejects(.wrongPack) { _ = try decode(replacing: ["rulePackVersion": "2000.01.01"]) }
rejects(.invalid) { _ = try decode(replacing: ["version": 2]) }
rejects(.invalid) { _ = try decode(replacing: ["kind": "readback"]) }
rejects(.tooLarge) { _ = try PolicyFile.read(Data(repeating: 0, count: PolicyFile.maxBytes + 1), catalog: catalog) }
legacy["allowDomains"] = ["https://secret.example/"]
rejects(.invalidHost) { _ = try decode(replacing: ["settings": legacy]) }
legacy["allowDomains"] = ["www.example.com"]
rejects(.alias) { _ = try decode(replacing: ["settings": legacy]) }
legacy["allowDomains"] = ["work.example"]
rejects(.opposing) { _ = try decode(replacing: ["settings": legacy]) }
legacy["allowDomains"] = ["one.example", "one.example"]
rejects(.duplicate) { _ = try decode(replacing: ["settings": legacy]) }
legacy["allowDomains"] = (1...2001).map { "item\($0).example" }
rejects(.tooMany) { _ = try decode(replacing: ["settings": legacy]) }
legacy["allowDomains"] = []
legacy["activePolicyId"] = "school-exam"
rejects(.invalid) { _ = try decode(replacing: ["settings": legacy]) }
legacy["activePolicyId"] = "custom"
legacy["enabledCategories"] = ["unknown": true]
rejects(.invalid) { _ = try decode(replacing: ["settings": legacy]) }
var mine = Policy()
try mine.add(.mustWork, input: "local.example")
try mine.add(.mustWork, input: "api.openai.com")
try mine.add(.block, input: "before.example")
let review = try ImportReview(replacing: mine, with: incoming)
precondition(review.proposed.mustWork == ["api.openai.com", "www.needed.example", "local.example"])
precondition(review.original == mine && mine.blockDomains == ["before.example"])
precondition(review.removed.contains("before.example") && review.added.contains("work.example"))
precondition(review.desktopAdded.contains("www.work.example"))
try mine.add(.mustWork, input: "chatgpt.com")
rejects(.opposing) { _ = try ImportReview(replacing: mine, with: incoming) }
print("All 882 desktop comparisons plus policy transfer, import review, safety and exception tests passed")
