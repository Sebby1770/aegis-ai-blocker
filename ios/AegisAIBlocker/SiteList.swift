import Foundation

/// A transfer list is ephemeral. Only selected, canonical checks are eligible for a draft.
struct SiteList: Sendable {
    enum Goal: String, CaseIterable, Sendable {
        case allow, block, check

        var title: String {
            switch self {
            case .allow: "Keep working"
            case .block: "Keep blocked"
            case .check: "Check only"
            }
        }

        var kind: EntryKind? {
            switch self {
            case .allow: .mustWork
            case .block: .mustBlock
            case .check: nil
            }
        }
    }

    struct Row: Identifiable, Sendable {
        let host: String
        var goal: Goal
        var id: String { host }
    }

    struct Problem: LocalizedError, Equatable {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
        static let bytes = Problem("Choose a list up to 256 KB.")
        static let invalid = Problem("Choose a readable UTF-8 text, CSV or TSV file.")
        static let empty = Problem("Add at least one site or try the example.")
    }

    static let maxSites = 500
    static let example = """
    site,goal
    api.openai.com,allow
    chatgpt.com,block
    docs.openai.com,check
    cursor.com,allow
    claude.ai,block
    developer.mozilla.org,allow
    """

    var rows: [Row]
    let duplicates: Int

    init(_ raw: String) throws {
        guard raw.utf8.count <= PolicyFile.maxBytes else { throw Problem.bytes }
        var sites = [Row]()
        var index = [String: Int]()
        var duplicates = 0
        var headerAllowed = true
        let text = raw.hasPrefix("\u{feff}") ? raw.dropFirst() : raw[...]
        // Swift treats CRLF as a single character. Preserve blank lines in error numbering.
        let lines = text.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" || $0 == "\r" }
        for (lineIndex, line) in lines.enumerated() {
            if line.allSatisfy({ $0 == " " || $0 == "\t" }) { continue }
            let number = lineIndex + 1
            guard line.utf16.count <= 2070 else { throw Problem("Line \(number) is too long.") }
            guard let parts = Self.fields(line) else {
                throw Problem("Line \(number) needs one site and an optional goal. Quote URLs containing commas.")
            }
            let name = parts[0]
            let rawGoal = parts.count == 2 ? parts[1].lowercased() : ""
            let isHeader = headerAllowed && ["site", "domain", "host", "hostname", "url"].contains(name.lowercased()) &&
                (rawGoal.isEmpty || rawGoal == "goal")
            headerAllowed = false
            if isHeader { continue }
            let host = RuleStore.normalizedDomain(name)
            guard !host.isEmpty else { throw Problem("Line \(number) needs a site or HTTP(S) address without credentials.") }
            guard let goal = Goal(rawValue: rawGoal.isEmpty ? "check" : rawGoal) else {
                throw Problem("Line \(number) needs allow, block or check in the goal column.")
            }
            if let i = index[host] {
                let old = sites[i].goal
                guard old == .check || goal == .check || old == goal else {
                    throw Problem("Line \(number) conflicts with a previous goal for this site.")
                }
                duplicates += 1
                if goal != .check { sites[i].goal = goal }
            } else {
                guard sites.count < Self.maxSites else { throw Problem("Review up to 500 distinct sites at once.") }
                index[host] = sites.count
                sites.append(Row(host: host, goal: goal))
            }
        }
        guard !sites.isEmpty else { throw Problem.empty }
        self.rows = sites
        self.duplicates = duplicates
    }

    /// The same two-column dialect as the web lab. Reject extra columns and multiline cells.
    private static func fields(_ line: Substring) -> [String]? {
        var parts: [String] = []
        var value = ""
        var quoted = false
        var ended = false
        for char in line {
            if quoted {
                if char == "\"" { quoted = false; ended = true }
                else if char == "\t" { return nil }
                else { value.append(char) }
            } else if char == "," || char == "\t" {
                guard parts.isEmpty else { return nil }
                parts.append(value.trimmingCharacters(in: .whitespaces))
                value = ""
                ended = false
            } else if ended {
                guard char == " " else { return nil }
            } else if char == "\"" {
                guard value.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
                value = ""
                quoted = true
            } else { value.append(char) }
        }
        guard !quoted else { return nil }
        parts.append(value.trimmingCharacters(in: .whitespaces))
        return parts
    }

    static func selected(_ url: URL) throws -> SiteList {
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        var url = url
        url.removeAllCachedResourceValues()
        let metadata = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard metadata.isRegularFile == true, let size = metadata.fileSize else { throw Problem.invalid }
        guard size <= PolicyFile.maxBytes else { throw Problem.bytes }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        guard let data = try handle.read(upToCount: PolicyFile.maxBytes + 1), data.count == size,
              let text = String(data: data, encoding: .utf8) else { throw Problem.invalid }
        return try SiteList(text)
    }

    var csv: String {
        "site,goal\r\n" + rows.map { "\($0.host),\($0.goal.rawValue)\r\n" }.joined()
    }

    var goals: Int { rows.filter { $0.goal != .check }.count }

    struct Result: Identifiable {
        let row: Row
        let verdict: PolicyImpact.Verdict
        let opposing: Bool
        let saved: Bool
        var id: String { row.id }
        var conflict: Bool {
            guard let kind = row.goal.kind else { return false }
            let check = PolicyImpact.Check(kind: kind, result: verdict)
            return check.browserConflict || check.desktopConflict
        }
    }

    func analyze(_ policy: Policy, impact: PolicyImpact) -> [Result] {
        let allow = Set(policy.mustWork), block = Set(policy.mustBlock)
        return rows.map { row in
            let wantsAllow = row.goal == .allow
            let checked = row.goal != .check
            return Result(row: row, verdict: impact.preview(row.host),
                          opposing: checked && (wantsAllow ? block : allow).contains(row.host),
                          saved: checked && (wantsAllow ? allow : block).contains(row.host))
        }
    }
}

/// Compare the same requests under every preset without silently changing the draft.
struct SiteListComparison: Identifiable, Sendable {
    let preset: Catalog.Preset?
    let achieved: Int
    let differences: Int
    let browserBlocks: Int
    let desktopBlocks: Int
    let savedConflicts: Int
    var id: String { preset?.id ?? "draft" }

    static func options(policy: Policy, catalog: Catalog, sites: SiteList) -> [Self] {
        let draft = score(policy: policy, sites: sites, preset: nil)
        let alternatives = catalog.policies.filter { $0.id != policy.activePolicyId }
            .map { score(policy: policy, sites: sites, preset: $0) }
            .sorted {
                if $0.achieved != $1.achieved { return $0.achieved > $1.achieved }
                if $0.savedConflicts != $1.savedConflicts { return $0.savedConflicts < $1.savedConflicts }
                return $0.id < $1.id
            }
        return [draft] + alternatives
    }

    private static func score(policy: Policy, sites: SiteList, preset: Catalog.Preset?) -> Self {
        var proposed = policy
        if let preset { proposed.choose(preset) }
        let impact = PolicyImpact(proposed)
        let results = sites.analyze(proposed, impact: impact)
        return Self(preset: preset,
                    achieved: sites.goals - results.filter(\.conflict).count,
                    differences: results.filter(\.verdict.differs).count,
                    browserBlocks: results.filter(\.verdict.browserBlocked).count,
                    desktopBlocks: results.filter(\.verdict.desktopBlocked).count,
                    savedConflicts: impact.checks.filter { $0.browserConflict || $0.desktopConflict }.count)
    }
}

/// Two independent choices. Checks can stand alone even when there is no safe joint fix.
/// An exception preview is offered only if all old and new checks pass in both apps.
struct SiteListReview: Identifiable {
    let id = UUID()
    let checks: ImportReview
    let withFixes: ImportReview?
    let newChecks: [PolicyImpact.Check]
    let newAllows: [String]
    let newBlocks: [String]
    let reason: String?

    init(policy: Policy, sites: SiteList, preset: Catalog.Preset? = nil) throws {
        var proposed = policy
        if let preset { proposed.choose(preset) }
        let rows = sites.analyze(policy, impact: PolicyImpact(policy))
        var selected = Set<String>()
        for row in rows {
            guard let kind = row.row.goal.kind else { continue }
            if row.opposing { throw Problem("An existing check has the opposite goal. Mark the imported site as Check only or change the saved check first.") }
            if row.saved { continue }
            try proposed.add(kind, input: row.id)
            selected.insert(row.id)
        }
        let names = sites.rows.map(\.host)
        let reviewed = try ImportReview(replacing: policy, with: proposed, observing: names)
        checks = reviewed
        newChecks = reviewed.impact.checks.filter { selected.contains($0.id) }
        let conflicts = reviewed.impact.checks.filter { $0.browserConflict || $0.desktopConflict }
        var allowed = Set<String>(), blocked = Set<String>()
        let requested = Set(sites.rows.filter { $0.goal != .check }.map(\.host))
        for check in conflicts where requested.contains(check.id) {
            let host = check.id
            // Never widen a www check, replace a saved exception or override an explicit block.
            guard !host.hasPrefix("www."), check.result.exception == nil else { continue }
            if check.kind == .mustWork {
                if !policy.blockDomains.contains(where: { $0 == host || $0.hasSuffix("." + host) }) {
                    allowed.insert(host)
                }
            } else {
                blocked.insert(host)
            }
        }
        let allows = allowed.filter { RuleStore.suffix($0, in: allowed) == $0 }.sorted()
        let blocks = blocked.sorted()
        let candidate: ImportReview? = {
            guard !allows.isEmpty || !blocks.isEmpty else { return nil }
            do {
                for host in allows { try proposed.add(.allow, input: host) }
                for host in blocks { try proposed.add(.block, input: host) }
                let updated = try ImportReview(replacing: policy, with: proposed, observing: names)
                guard updated.impact.browserConflicts == 0 && updated.impact.desktopConflicts == 0 else { return nil }
                return updated
            } catch { return nil }
        }()
        withFixes = candidate
        newAllows = candidate == nil ? [] : allows
        newBlocks = candidate == nil ? [] : blocks
        if conflicts.isEmpty || candidate != nil {
            reason = nil
        } else if let previous = conflicts.first(where: { !requested.contains($0.id) }) {
            reason = "A saved check outside this list needs attention. Review \(previous.id) in Checks before trying automatic fixes."
        } else if conflicts.contains(where: { $0.id.hasPrefix("www.") }) {
            reason = "An exception for a www name would also affect its parent. Review the parent in Checks."
        } else {
            reason = "There is no combined fix that fits this draft and preserves existing checks and exceptions. Review the sites individually."
        }
    }

    private typealias Problem = SiteList.Problem
}
