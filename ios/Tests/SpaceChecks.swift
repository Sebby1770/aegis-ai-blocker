import Foundation

@main
struct SpaceChecks {
    typealias Object = [String: Any]

    @MainActor
    static func main() throws {
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        let normal = Policy()
        let file = try JSONSerialization.jsonObject(with: PolicyFile(normal).encoded()) as! Object
        let example = try Space.sample(catalog: catalog)
        precondition(example.scheduledMinutes == 127 * 60)
        precondition(example.periods.count == 5)
        // A freshly exported Studio file can also be passed for an end-to-end parity check.
        if let path = CommandLine.arguments.dropFirst().first {
            let exported = try Space.readFile(at: URL(fileURLWithPath: path), catalog: catalog)
            precondition(exported.name == example.name && exported.bands == example.bands)
            precondition(exported.periods.map(\.policy) == example.periods.map(\.policy))
            print("Dashboard Studio matched all policies, times and windows on the companion.")
        }
        precondition(!example.at(.init(day: 1, minute: 600)).impact.preview("cursor.com").browserBlocked)
        precondition(example.at(.init(day: 6, minute: 600)).impact.preview("cursor.com").browserBlocked)
        let monday = Space.Moment(day: 1, minute: 600)
        let cursor = example.access("cursor.com", after: monday, blocked: \.browserBlocked)
        precondition(cursor.minutes == 76 * 60)
        precondition(cursor.nextChange == .init(day: 1, minute: 20 * 60))
        let fromSaturday = example.access("cursor.com", after: .init(day: 6, minute: 600), blocked: \.browserBlocked)
        precondition(fromSaturday.nextChange == .init(day: 6, minute: 13 * 60))
        let chat = example.access("chatgpt.com", after: monday, blocked: \.browserBlocked)
        precondition(chat.minutes == 0 && chat.nextChange == nil)
        let api = example.access("unlisted.openai.com", after: monday, blocked: \.desktopBlocked)
        precondition(api.minutes == 10080 && api.nextChange == nil)
        let data = try JSONEncoder().encode(example.periods.compactMap(\.window))
        let windows = try JSONSerialization.jsonObject(with: data) as! [Object]

        func week(_ list: [Object]) -> Object {
            ["kind": "aegis-week", "version": 1, "rulePackVersion": catalog.version, "windows": list]
        }
        func document(_ changes: Object = [:]) throws -> Data {
            let base: Object = ["kind": "aegis-space", "version": 1, "name": "Work week", "policy": file, "week": week(windows)]
            return try JSONSerialization.data(withJSONObject: base.merging(changes) { _, v in v })
        }
        func open(_ changes: Object = [:]) throws -> Space {
            try Space.read(document(changes), catalog: catalog)
        }
        func reject(_ changes: Object, line: UInt = #line) {
            do {
                _ = try open(changes)
                fatalError("Accepted invalid space at line \(line)")
            } catch {
                precondition(error is PolicyError || error is SpaceError, "Unexpected error \(error) on line \(line)")
            }
        }

        let empty = try open(["week": NSNull()])
        let start = Space.Moment(day: 1, minute: 600)
        precondition(empty.periods.count == 1 && empty.at(start).id == 0)
        precondition(empty.next(after: start) == nil)
        let loaded = try open()
        precondition(loaded.bands == example.bands)
        let friday = Space.Moment(day: 5, minute: 21 * 60)
        precondition(loaded.next(after: friday) == .init(day: 6, minute: 8 * 60))
        precondition(loaded.next(after: .init(day: 0, minute: 13 * 60)) == .init(day: 0, minute: 20 * 60))

        let overnight: Object = ["policyId": "focus", "days": [6], "start": "23:59", "end": "02:00"]
        let adjacent: Object = ["policyId": "creative-allowed", "days": [0], "start": "02:00", "end": "02:01"]
        let wrapped = try open(["week": week([overnight, adjacent])])
        precondition(wrapped.scheduledMinutes == 122)
        precondition(wrapped.at(.init(day: 6, minute: 1438)).id == 0)
        precondition(wrapped.at(.init(day: 6, minute: 1439)).id == 1)
        precondition(wrapped.at(.init(day: 0, minute: 119)).id == 1)
        precondition(wrapped.at(.init(day: 0, minute: 120)).id == 2)
        precondition(wrapped.at(.init(day: 0, minute: 121)).id == 0)
        precondition(wrapped.next(after: .init(day: 6, minute: 1439)) == .init(day: 0, minute: 120))
        precondition(wrapped.next(after: .init(day: 0, minute: 121)) == .init(day: 6, minute: 1439))
        var overnightToMidnight = overnight
        overnightToMidnight["end"] = "00:00"
        let hourZero = try open(["week": week([overnightToMidnight])])
        precondition(hourZero.scheduledMinutes == 1 && hourZero.bands[0].isEmpty)
        precondition(hourZero.next(after: .init(day: 6, minute: 1439)) == .init(day: 0, minute: 0))

        // Compare every minute of a full week to the first succeeding period change.
        for plan in [wrapped, loaded, hourZero] {
            let slice = (0..<10080).map { Space.Moment(day: $0 / 1440, minute: $0 % 1440) }
            let periods = slice.map { plan.at($0).id }
            var next = -1
            for i in (0..<20160).reversed() {
                if periods[i % 10080] != periods[(i + 1) % 10080] { next = (i + 1) % 10080 }
                if i < 10080 {
                    precondition(next >= 0 && plan.next(after: slice[i]) == slice[next])
                }
            }
        }

        for name in ["", " Trim", "Trim ", "a\nb", "a\u{202e}b", "\u{feff}space",
                     String(repeating: "ü", count: 49), String(repeating: "🙂", count: 25)] {
            reject(["name": name])
        }
        let validName = String(repeating: "🙂", count: 24)
        let named = try open(["name": validName])
        precondition(named.name == validName)
        reject(["kind": "aegis-policy"])
        reject(["version": true])
        reject(["version": 2])
        reject(["other": "not saved"])
        reject(["week": week([])])
        reject(["week": week(Array(repeating: overnight, count: 9))])
        reject(["week": week(windows).merging(["rulePackVersion": "old"]) { _, value in value }])
        reject(["week": week(windows).merging(["sites": ["private.example"]]) { _, value in value }])
        reject(["policy": file.merging(["token": "ignored"]) { _, value in value }])
        reject(["policy": file.merging(["createdAt": "2026-02-30T00:00:00Z"]) { _, value in value }])
        reject(["policy": file.merging(["createdAt": "2026-02-13T00:00:00.02Z"]) { _, value in value }])
        for bad in [["policyId": "unknown"], ["days": []], ["days": [1, 1]], ["days": [7]], ["days": [-1]],
                    ["start": "23:60"], ["start": "1:00"], ["start": "24:00"], ["start": "02:00"],
                    ["start": "00:00\n"], ["sites": ["private.example"]]] as [Object] {
            reject(["week": week([overnight.merging(bad) { _, v in v }])])
        }
        reject(["week": week([overnight, adjacent.merging(["start": "01:59"]) { _, value in value }])])
        let settings = file["settings"] as! Object
        for bad in [["hidden": true], ["mustWork": ["https://private.example/test"]],
                    ["allowDomains": ["www.example.com"]], ["mustBlock": (0...500).map { "site\($0).example" }]] as [Object] {
            var changed = file
            changed["settings"] = settings.merging(bad) { _, value in value }
            reject(["policy": changed])
        }
        var old = file
        var fields = settings
        fields["mustWork"] = nil
        fields["mustBlock"] = nil
        old["settings"] = fields
        old["createdAt"] = "2026-12-25T00:00:00.991Z"
        let legacy = try open(["policy": old])
        precondition(legacy.normal.policy == normal)
        let temp = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: temp) }
        let url = temp.appendingPathComponent("space.json")
        let valid = try document()
        var missing = try JSONSerialization.jsonObject(with: valid) as! Object
        missing["week"] = nil
        let noWeek = try JSONSerialization.data(withJSONObject: missing)
        for bad in [Data([0xff]), noWeek, Data(repeating: 0x20, count: PolicyFile.maxBytes + 1)] {
            try bad.write(to: url, options: .atomic)
            do {
                _ = try Space.readFile(at: url, catalog: catalog)
                fatalError("Unexpectedly read invalid space")
            } catch {}
        }

        var withChecks = normal
        try withChecks.add(.allow, input: "api.openai.com")
        try withChecks.add(.mustWork, input: "api.openai.com")
        let incoming = try JSONSerialization.jsonObject(with: PolicyFile(withChecks).encoded())
        try document(["policy": incoming]).write(to: url, options: .atomic)
        let imported = try Space.readFile(at: url, catalog: catalog)
        for period in imported.periods {
            precondition(period.policy.mustWork == ["api.openai.com"])
            precondition(!period.impact.preview("api.openai.com").browserBlocked)
        }
        let workspace = PolicyWorkspace(catalog: catalog, file: temp.appendingPathComponent("draft.json"))
        workspace.edit { try $0.add(.mustBlock, input: "chatgpt.com") }
        let original = workspace.policy
        let proposal = try ImportReview(replacing: original, with: imported.at(start).policy)
        precondition(original == workspace.policy && workspace.replace(proposal))
        precondition(workspace.policy.activePolicyId == "focus" && workspace.policy.mustBlock == original.mustBlock)
        precondition(workspace.policy.mustWork == withChecks.mustWork)
        precondition(!workspace.replace(proposal))
        workspace.undo()
        precondition(workspace.policy == original)
        var opposite = original
        try opposite.add(.mustBlock, input: "api.openai.com")
        do {
            _ = try ImportReview(replacing: opposite, with: imported.normal.policy)
            fatalError("Conflicting requirements should fail")
        } catch PolicyError.opposing {}
        print("Spaces passed validation, 30,240 time transitions, file checks, policy transfer and undo.")
    }
}
