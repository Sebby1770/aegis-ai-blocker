import Foundation

enum SpaceError: LocalizedError, Equatable {
    case format, name, list, window, overlap, size

    var errorDescription: String? {
        switch self {
        case .format: "Choose a v1 Aegis Space JSON file. For a standalone policy, use Transfer."
        case .name: "Use a space name of up to 48 characters on one line."
        case .list: "A space supports up to 500 sites per list. Shorten the list in the planner."
        case .window: "Check the week in the planner. Use one to eight windows, valid days, distinct times and current presets."
        case .overlap: "Two windows overlap. Check overnight hours in the planner and export the space again."
        case .size: "Choose an Aegis Space file up to 256 KB."
        }
    }
}

/// A space is a local forecast. Only an approved, static policy can leave it for the draft.
struct Space: Sendable {
    struct Window: Codable, Sendable {
        let policyId: String
        let days: [Int] // Sunday = 0. An overnight window belongs to its starting day.
        let start: String
        let end: String
    }

    struct Period: Identifiable, Sendable {
        let id: Int // Zero is the normal policy.
        let window: Window?
        let policy: Policy
        let impact: PolicyImpact

        init(_ policy: Policy, id: Int = 0, window: Window? = nil) {
            self.id = id
            self.window = window
            self.policy = policy
            self.impact = PolicyImpact(policy)
        }
    }

    struct Segment: Sendable, Equatable {
        let period: Int
        let from: Int
        let until: Int
    }

    struct Moment: Equatable, Sendable {
        var day: Int
        var minute: Int

        static func local(_ date: Date = .now, in calendar: Calendar = .current) -> Self {
            .init(day: calendar.component(.weekday, from: date) - 1,
                  minute: calendar.component(.hour, from: date) * 60 + calendar.component(.minute, from: date))
        }
    }

    let name: String
    let periods: [Period]
    let bands: [[Segment]]
    let scheduledMinutes: Int
    var normal: Period { periods[0] }

    private init(name: String, normal: Policy, windows: [Window], catalog: Catalog) throws {
        var bands = Array(repeating: [Segment](), count: 7)
        var periods = [Period(normal)]
        for (index, window) in windows.enumerated() {
            guard let preset = catalog.preset(window.policyId),
                  (1...7).contains(window.days.count), Set(window.days).count == window.days.count,
                  window.days.allSatisfy({ (0...6).contains($0) }),
                  let from = Self.minutes(window.start), let until = Self.minutes(window.end), from != until
            else { throw SpaceError.window }
            var policy = normal
            policy.choose(preset) // Keep site checks and exceptions in every window.
            let id = index + 1
            periods.append(Period(policy, id: id, window: window))
            for day in window.days {
                bands[day].append(Segment(period: id, from: from, until: from < until ? until : 1440))
                if until < from && until > 0 {
                    bands[(day + 1) % 7].append(Segment(period: id, from: 0, until: until))
                }
            }
        }
        for day in bands.indices {
            bands[day].sort { $0.from < $1.from }
            for (first, second) in zip(bands[day], bands[day].dropFirst()) where first.until > second.from {
                throw SpaceError.overlap
            }
        }
        self.name = name
        self.periods = periods
        self.bands = bands
        scheduledMinutes = bands.joined().reduce(0) { $0 + $1.until - $1.from }
    }

    func at(_ moment: Moment) -> Period {
        let segment = bands[moment.day].first { $0.from <= moment.minute && moment.minute < $0.until }
        return periods[segment?.period ?? 0]
    }

    struct Access {
        let minutes: Int
        let nextChange: Moment?
    }

    /// Count each covered minute once. A policy boundary only changes a site's
    /// forecast when the old and new rules disagree on this particular host.
    func access(_ host: String, after moment: Moment,
                blocked: KeyPath<PolicyImpact.Verdict, Bool>) -> Access {
        let open = periods.map { !$0.impact.preview(host)[keyPath: blocked] }
        let normal = open[0] ? 7 * 1440 - scheduledMinutes : 0
        let minutes = bands.joined().reduce(normal) {
            $0 + (open[$1.period] ? $1.until - $1.from : 0)
        }
        let now = open[at(moment).id]
        return Access(minutes: minutes, nextChange: next(after: moment) { now != open[$0.id] })
    }

    /// When a window ends exactly as the next one starts, the next preset wins.
    /// Ignore midnight if it only splits the active overnight window.
    func next(after moment: Moment, matching: (Period) -> Bool = { _ in true }) -> Moment? {
        let current = at(moment)
        for offset in 0...7 {
            let day = (moment.day + offset) % 7
            for band in bands[day] {
                for boundary in [band.from, band.until] where offset > 0 || boundary > moment.minute {
                    let change = Moment(day: (day + boundary / 1440) % 7, minute: boundary % 1440)
                    let period = at(change)
                    if period.id != current.id && matching(period) { return change }
                }
            }
        }
        return nil
    }

    private static func minutes(_ value: String) -> Int? {
        let bytes = Array(value.utf8)
        guard bytes.count == 5, bytes[2] == 58,
              [0, 1, 3, 4].allSatisfy({ (48...57).contains(bytes[$0]) }) else { return nil }
        let hour = Int(bytes[0] - 48) * 10 + Int(bytes[1] - 48)
        let minute = Int(bytes[3] - 48) * 10 + Int(bytes[4] - 48)
        return hour < 24 && minute < 60 ? hour * 60 + minute : nil
    }

    static func sample(catalog: Catalog) throws -> Self {
        var normal = Policy()
        guard let preset = catalog.preset("creative-allowed") else { throw PolicyError.wrongPack }
        normal.choose(preset)
        return try Self(name: "Studio", normal: normal, windows: [
            .init(policyId: "focus", days: [1, 2, 3, 4, 5], start: "09:00", end: "12:00"),
            .init(policyId: "workplace", days: [1, 2, 3, 4, 5], start: "13:00", end: "17:00"),
            .init(policyId: "strict-no-ai", days: Array(0...6), start: "20:00", end: "08:00"),
            .init(policyId: "strict-no-ai", days: [0, 6], start: "09:00", end: "13:00")
        ], catalog: catalog)
    }

    private struct Document: Decodable {
        let kind: String
        let version: Int
        let name: String
        let policy: PolicyFile
        let week: Week?

        struct Week: Decodable {
            let kind: String
            let version: Int
            let rulePackVersion: String
            let windows: [Window]
        }
    }

    // Swift's Decodable ignores extra keys, while the extension uses a closed format.
    private static func checkFields(_ data: Data) throws {
        typealias Object = [String: Any]
        guard let root = try? JSONSerialization.jsonObject(with: data) as? Object,
              Set(root.keys) == ["kind", "version", "name", "policy", "week"],
              let policy = root["policy"] as? Object,
              Set(policy.keys) == ["kind", "version", "createdAt", "rulePackVersion", "settings"],
              let settings = policy["settings"] as? Object,
              Set(settings.keys).subtracting(["mustWork", "mustBlock"]) ==
                ["enabledCategories", "activePolicyId", "strictMode", "exportFormat", "allowDomains", "blockDomains"]
        else { throw SpaceError.format }
        if root["week"] is NSNull { return }
        guard let week = root["week"] as? Object,
              Set(week.keys) == ["kind", "version", "rulePackVersion", "windows"],
              let windows = week["windows"] as? [Object], (1...8).contains(windows.count),
              windows.allSatisfy({ Set($0.keys) == ["policyId", "days", "start", "end"] })
        else { throw SpaceError.window }
    }

    static func read(_ data: Data, catalog: Catalog) throws -> Self {
        guard data.count <= PolicyFile.maxBytes else { throw SpaceError.size }
        guard String(data: data, encoding: .utf8) != nil else { throw SpaceError.format }
        try checkFields(data)
        guard let file = try? JSONDecoder().decode(Document.self, from: data),
              file.kind == "aegis-space", file.version == 1,
              [20, 24].contains(file.policy.createdAt.utf8.count)
        else { throw SpaceError.format }
        let name = file.name
        let trim = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{feff}"))
        guard (1...48).contains(name.utf16.count), name.trimmingCharacters(in: trim) == name,
              name.range(of: #"[\p{Cc}\x{2028}-\x{202e}\x{2066}-\x{2069}]"#, options: .regularExpression) == nil
        else { throw SpaceError.name }
        guard file.policy.settings.largestList <= 500 else { throw SpaceError.list }
        let normal = try file.policy.validated(catalog: catalog)
        if let week = file.week {
            guard week.kind == "aegis-week", week.version == 1 else { throw SpaceError.window }
            guard week.rulePackVersion == catalog.version else { throw PolicyError.wrongPack }
        }
        return try Self(name: name, normal: normal, windows: file.week?.windows ?? [], catalog: catalog)
    }

    static func readFile(at url: URL, catalog: Catalog) throws -> Self {
        let data: Data
        do { data = try PolicyFile.readBytes(at: url) }
        catch PolicyError.tooLarge { throw SpaceError.size }
        return try read(data, catalog: catalog)
    }
}
