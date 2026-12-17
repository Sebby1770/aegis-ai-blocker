import Foundation
import WebKit

@main
struct SafariChecks {
    private struct Baseline: Decodable {
        struct Verdict: Decodable { let browser: [String?] }
        let hosts: [String]
        let presets: [String: Verdict]
    }

    // Test the actual serialized triggers against canonical URLs. WebKit's
    // compiler separately validates its restricted regular expression syntax.
    private struct Matcher {
        let filters: [(NSRegularExpression, Bool)]
        init(_ data: Data) throws {
            let rules = try JSONDecoder().decode([SafariRules.Rule].self, from: data)
            filters = try rules.map { rule in
                precondition(["block", "ignore-previous-rules"].contains(rule.action.type))
                return (try NSRegularExpression(pattern: rule.trigger.filter, options: .caseInsensitive),
                        rule.action.type == "block")
            }
        }

        func blocks(_ url: String) -> Bool {
            let range = NSRange(url.startIndex..., in: url)
            return filters.last { $0.0.firstMatch(in: url, range: range) != nil }?.1 == true
        }
    }

    @MainActor static func main() async throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        let baseline = try JSONDecoder().decode(Baseline.self, from: Data(contentsOf: URL(fileURLWithPath: "rules/baseline-2026-06-11.json")))
        let compiler = WKContentRuleListStore(url: folder)!
        let website = try Data(contentsOf: URL(fileURLWithPath: "rules/generated/safari.json"))
        let native = try SafariRules(impact: PolicyImpact(Policy())).encoded()
        let webRules = try JSONDecoder().decode([SafariRules.Rule].self, from: website)
        let appRules = try JSONDecoder().decode([SafariRules.Rule].self, from: native)
        precondition(webRules == appRules)
        var items = ["dashboard": website, "native": native, "off": try SafariRules.off.encoded()]
        var checked = 0
        for preset in catalog.policies {
            var draft = Policy()
            draft.choose(preset)
            let list = try SafariRules(impact: PolicyImpact(draft)).encoded()
            items[preset.id] = list
            let matcher = try Matcher(list)
            for (index, host) in baseline.hosts.enumerated() {
                let expected = baseline.presets[preset.id]!.browser[index] != nil
                precondition(matcher.blocks("https://" + host + "/") == expected, preset.id + " " + host)
                checked += 1
            }
        }
        precondition(checked == 882)
        let store = SafariStore(directory: folder.appending(path: "Group"))
        let workspace = PolicyWorkspace(catalog: catalog, file: folder.appending(path: "Draft/policy.json"))
        workspace.edit {
            $0.choose(catalog.preset("focus")!)
            try $0.add(.mustWork, input: "api.openai.com")
            try $0.add(.mustWork, input: "private.example")
        }
        do {
            _ = try SafariReview(workspaceDraft: workspace.policy, baseline: nil)
            fatalError("Conflicting browser checks must prevent application")
        } catch SafariFailure.conflict {}
        workspace.edit {
            try $0.add(.allow, input: "api.openai.com")
            try $0.add(.allow, input: "unnecessary.example")
            try $0.add(.block, input: "bücher.example")
            try $0.add(.block, input: "news.example")
            try $0.add(.mustBlock, input: "chatgpt.com")
        }
        let review = try SafariReview(workspaceDraft: workspace.policy, baseline: nil)
        precondition(review.addedExceptions == ["api.openai.com"])
        let content = try review.proposed.encoded()
        items["exceptions"] = content
        let matcher = try Matcher(content)
        for url in ["https://openai.com/", "http://OpenAI.com:8080/about", "https://nested.sub.openai.com./",
                    "https://alice:secret@openai.com/", "https://api.openai.com@openai.com/",
                    "https://xn--bcher-kva.example/", "https://news.example/?q=1"] {
            precondition(matcher.blocks(url), url)
        }
        for url in ["https://api.openai.com/", "https://nested.api.openai.com:8443/", "https://openai.com.foo.test/",
                    "https://notopenai.com/", "https://openaiXcom/", "https://openai.com@unrelated.example/",
                    "https://unrelated.example/#x.openai.com/", "https://example.com/?site=api.openai.com/",
                    "https://example.com/openai.com/", "ftp://openai.com/"] {
            precondition(!matcher.blocks(url), url)
        }
        let passive = try Matcher(items["off"]!)
        precondition(!passive.blocks("https://openai.com/"))
        for host in ["example.com/.*", "foo|bar.com", "a..test", ".test", "https://example.com"] {
            do {
                _ = try SafariRules(blocks: [host], allows: []).encoded()
                fatalError("Unexpected filter accepted")
            } catch SafariFailure.storage {}
        }
        for (name, bytes) in items {
            let parsed = try await compiler.compileContentRuleList(forIdentifier: name,
                encodedContentRuleList: String(decoding: bytes, as: UTF8.self))
            precondition(parsed?.identifier == name)
        }
        print("WebKit compiled \(items.count) lists, including the dashboard export. \(checked) Safari preset outcomes passed.")

        var enabled = false
        var reloads = 0
        var interrupt = false
        var unknown = false
        let unavailable = SafariController(store: SafariStore(directory: nil), isEnabled: { true }, reload: {
            fatalError("Reload without shared storage")
        })
        await unavailable.apply(review, to: workspace)
        precondition(unavailable.failure == .noGroup)
        let controller = SafariController(store: store, isEnabled: {
            if unknown { throw SafariFailure.unknown }
            return enabled
        }, reload: {
            let staged = try store.read()
            precondition(staged?.pending == true)
            reloads += 1
            if interrupt { throw SafariFailure.reload }
        })
        await controller.apply(review, to: workspace)
        precondition(controller.failure == .disabled && reloads == 0)
        let initial = try store.read()
        precondition(initial == nil)
        enabled = true
        workspace.edit { try $0.add(.block, input: "additional.example") }
        await controller.apply(review, to: workspace)
        precondition(controller.failure == .stale && reloads == 0)
        workspace.undo()
        await controller.apply(review, to: workspace)
        let confirmed = try store.read()
        precondition(confirmed?.confirmedAt != nil && confirmed?.rules == review.proposed)
        precondition(controller.failure == nil && reloads == 1)
        let raw = try String(contentsOf: store.directory!.appending(path: "safari-v1.json"), encoding: .utf8)
        for privateValue in ["mustWork", "mustBlock", "private.example", "unnecessary.example", "activePolicyId"] {
            precondition(!raw.contains(privateValue), "Private draft information in the App Group")
        }
        await controller.apply(review, to: workspace)
        precondition(controller.failure == .stale && reloads == 1)
        unknown = true
        await controller.refresh()
        precondition(controller.enabled == nil && controller.failure == .unknown)
        unknown = false
        interrupt = true
        workspace.edit { try $0.add(.allow, input: "second.openai.com") }
        let edit = try SafariReview(workspaceDraft: workspace.policy, baseline: confirmed)
        precondition(edit.addedExceptions == ["second.openai.com"])
        await controller.apply(edit, to: workspace)
        precondition(controller.failure == .reload && controller.snapshot?.pending == true)
        await controller.refresh()
        precondition(controller.snapshot?.pending == true)
        enabled = false
        await controller.clear()
        let cleared = try store.read()
        precondition(cleared?.rules == .off && cleared?.pending == true)
        precondition(controller.failure == .reload)
        let savedDraft = workspace.policy
        enabled = true
        interrupt = false
        try Data("broken".utf8).write(to: store.directory!.appending(path: "safari-v1.json"))
        await controller.refresh()
        precondition(controller.failure == .storage)
        await controller.clear()
        precondition(controller.snapshot?.rules == .off && controller.snapshot?.confirmedAt != nil)
        precondition(controller.failure == nil && workspace.policy == savedDraft)
        print("Safari permission, stale review, reload failure, data minimization and recovery checks passed.")
    }
}
