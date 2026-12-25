import Foundation

@main
struct SiteListChecks {
    static func reject<T>(_ operation: () throws -> T) {
        do {
            _ = try operation()
            preconditionFailure("Expected invalid input to fail")
        } catch { }
    }

    @MainActor static func main() throws {
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        var current = Policy()
        current.choose(catalog.preset("focus")!)

        let fixture = "\u{FEFF}site,goal\r\n\"https://API.OpenAI.COM/private,query\",Allow\r\napi.openai.com,check\r\nchatgpt.com,block\r\ndocs.openai.com,check\r\n"
        let sites = try SiteList(fixture)
        precondition(sites.rows.count == 3 && sites.duplicates == 1 && sites.goals == 2)
        precondition(sites.csv == "site,goal\r\napi.openai.com,allow\r\nchatgpt.com,block\r\ndocs.openai.com,check\r\n")
        let csvAgain = try SiteList(sites.csv)
        precondition(csvAgain.csv == sites.csv)
        let plain = try SiteList("host\tgoal\nwww.example.org\tcheck\n\nwww.example.org\tblock\nother.example")
        precondition(plain.rows.map(\.goal) == [.block, .check] && plain.duplicates == 1)
        let large = try SiteList((0..<500).map { "test\($0).example" }.joined(separator: "\n"))
        precondition(large.rows.count == 500)
        reject { try SiteList(large.csv + "more.example") }
        for bad in ["", "   \n\n", "site,goal", "wrong", "https://user:secret@example.org",
                    "ftp://example.org", "example.org,maybe", "example.org,allow,", "\tbad.example,allow",
                    "a.example,block\nA.example,allow", "example.org,,", "example.org,check,more",
                    "\"example.org", "\"site.example\"x,block", "example.org,block\tallow",
                    "=SUM(x).example,allow", "example.org/path" + String(repeating: "x", count: 2070),
                    String(repeating: " ", count: PolicyFile.maxBytes + 1)] {
            reject { try SiteList(bad) }
        }

        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appending(path: "sites.csv")
        try Data(fixture.utf8).write(to: file)
        let loaded = try SiteList.selected(file)
        precondition(loaded.csv == sites.csv)
        try Data([0xff]).write(to: file)
        reject { try SiteList.selected(file) }
        try Data(repeating: 0x41, count: PolicyFile.maxBytes + 1).write(to: file)
        reject { try SiteList.selected(file) }
        reject { try SiteList.selected(folder) }

        let observations = sites.analyze(current, impact: PolicyImpact(current))
        precondition(observations.map(\.conflict) == [true, false, false])
        precondition(observations[0].verdict.differs && observations[0].verdict.inherited == "openai.com")
        let choice = try SiteListReview(policy: current, sites: sites)
        precondition(choice.newChecks.count == 2 && choice.newAllows == ["api.openai.com"])
        precondition(choice.checks.proposed.allowDomains.isEmpty && choice.checks.impact.browserConflicts == 1)
        let fixed = choice.withFixes!
        precondition(fixed.proposed.mustWork == ["api.openai.com"] && fixed.proposed.mustBlock == ["chatgpt.com"])
        precondition(fixed.impact.browserConflicts + fixed.impact.desktopConflicts == 0)
        precondition(fixed.proposed.activePolicyId == "focus")
        let repeated = try SiteListReview(policy: fixed.proposed, sites: sites)
        precondition(repeated.newChecks.isEmpty && repeated.withFixes == nil)
        let demo = try SiteListReview(policy: Policy(), sites: SiteList(SiteList.example))
        precondition(demo.newChecks.count == 5 && demo.withFixes != nil)

        let sample = try SiteList(SiteList.example)
        let options = SiteListComparison.options(policy: Policy(), catalog: catalog, sites: sample)
        precondition(options.count == 1 + catalog.policies.count && options[0].preset == nil)
        precondition(options[0].achieved == 3 && options[0].differences == 1)
        let scoredFocus = options.first { $0.id == "focus" }!
        let inFocus = try SiteListReview(policy: Policy(), sites: sample, preset: scoredFocus.preset)
        precondition(inFocus.checks.proposed.activePolicyId == "focus")
        precondition(inFocus.withFixes?.proposed.activePolicyId == "focus")
        precondition(inFocus.withFixes?.proposed.mustWork == ["api.openai.com", "cursor.com", "developer.mozilla.org"])
        let distinct = SiteListComparison.options(policy: current, catalog: catalog, sites: sample)
        precondition(distinct.count == catalog.policies.count && !distinct.contains { $0.id == "focus" })
        let changedReview = try SiteListReview(policy: current,
            sites: SiteList("api.openai.com,check"), preset: catalog.policies.first { $0.id == "strict-no-ai" })
        if let strict = catalog.preset("strict-no-ai") {
            precondition(changedReview.checks.proposed.activePolicyId == strict.id)
            precondition(changedReview.checks.sites.contains { $0.id == "api.openai.com" })
            precondition(changedReview.checks.proposed.mustWork.isEmpty)
        }

        let parent = try SiteListReview(policy: current,
            sites: SiteList("openai.com,allow\napi.openai.com,allow\ndocs.openai.com,check"))
        precondition(parent.newAllows == ["openai.com"])
        precondition(parent.withFixes!.sites.contains { $0.id == "docs.openai.com" && $0.browserChanged })
        precondition(!parent.withFixes!.proposed.mustWork.contains("docs.openai.com"))
        let block = try SiteListReview(policy: current, sites: SiteList("private.example,block\nnews.private.example,block"))
        precondition(block.newBlocks == ["news.private.example", "private.example"])
        precondition(block.withFixes!.impact.preview("www.private.example").desktopBlocked)
        for conflicting in ["www.openai.com,allow", "www.test.example,block",
                            "openai.com,allow\napi.openai.com,block"] {
            let review = try SiteListReview(policy: current, sites: SiteList(conflicting))
            precondition(review.withFixes == nil && review.reason != nil)
        }
        var saved = current
        saved.mustBlock = ["chatgpt.com", "child.openai.com"]
        let opposite = try SiteList("chatgpt.com,allow")
        precondition(opposite.analyze(saved, impact: PolicyImpact(saved)).first?.opposing == true)
        reject { try SiteListReview(policy: saved, sites: opposite) }
        let conflict = try SiteListReview(policy: saved, sites: SiteList("openai.com,allow"))
        precondition(conflict.withFixes == nil && conflict.reason != nil)
        saved.mustBlock = ["chatgpt.com"]
        saved.blockDomains = ["child.openai.com"]
        let hidden = try SiteListReview(policy: saved, sites: SiteList("openai.com,allow"))
        precondition(hidden.withFixes == nil)
        saved.allowDomains = ["private.example"]
        let allowWins = try SiteListReview(policy: saved, sites: SiteList("child.private.example,block"))
        precondition(allowWins.withFixes == nil)
        saved.mustWork = (0..<2000).map { "host\($0).example" }
        reject { try SiteListReview(policy: saved, sites: sites) }

        let draftURL = folder.appending(path: "draft.json")
        let workspace = PolicyWorkspace(catalog: catalog, file: draftURL)
        workspace.edit { $0 = current }
        let history = workspace.undoStack.count
        precondition(workspace.replace(fixed) && workspace.undoStack.count == history + 1)
        let bytes = try Data(contentsOf: draftURL)
        let draftText = String(decoding: bytes, as: UTF8.self)
        for hidden in ["private", "query", "docs.openai.com"] { precondition(!draftText.contains(hidden)) }
        workspace.undo()
        precondition(workspace.policy == current)
        workspace.redo()
        precondition(workspace.policy == fixed.proposed)
        precondition(!workspace.replace(choice.checks) && workspace.policy == fixed.proposed)
        workspace.undo()
        precondition(workspace.replace(choice.checks) && workspace.policy.allowDomains.isEmpty)
        print("Policy Lab CSV, file privacy, checks, scope, stale review, persistence and undo passed.")
    }
}
