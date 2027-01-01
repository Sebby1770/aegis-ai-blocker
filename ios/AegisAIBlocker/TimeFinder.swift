import Foundation

/// A browser forecast never modifies the Space, the draft or Safari's shared file.
struct TimeFinder: Sendable {
    struct Goal: Hashable, Identifiable, Sendable {
        let host: String
        var blocked: Bool
        var id: String { host }

        init?(_ input: String, blocked: Bool) {
            let host = RuleStore.normalizedDomain(input)
            guard !host.isEmpty else { return nil }
            self.host = host
            self.blocked = blocked
        }
    }

    struct Search: Hashable, Sendable {
        static let limit = 20
        var goals: [Goal]
        var minutes = 60
        enum Hours: Hashable, Sendable { case daytime, any, custom }
        var hours = Hours.daytime
        var from = 9 * 60
        var until = 17 * 60

        var validHours: Bool {
            hours != .custom || ((0..<1440).contains(from) && (0..<1440).contains(until) && from != until)
        }

        func includes(_ minute: Int) -> Bool {
            switch hours {
            case .daytime: (480..<1200).contains(minute)
            case .any: true
            case .custom: from < until ? (from..<until).contains(minute) : minute >= from || minute < until
            }
        }

        static var example: Search {
            Search(goals: [Goal("cursor.com", blocked: false), Goal("chatgpt.com", blocked: true)].compactMap { $0 })
        }
    }

    struct Span: Identifiable, Sendable {
        let id: Date
        let period: Int
        var end: Date
    }

    struct Slot: Identifiable, Sendable {
        let first: Date
        let last: Date
        var id: Date { first }
        func contains(_ start: Date) -> Bool { (first...last).contains(start) }
    }

    struct Day: Identifiable, Sendable {
        let id: Date
        let end: Date
        var slots: [Slot] = []
    }

    let days: [Day]
    let spans: [Span]
    let longest: Int
    let conflicts: [[String]]
    let minutes: Int

    var first: Date? { days.lazy.compactMap { $0.slots.first?.first }.first }

    func slot(at date: Date) -> Slot? {
        days.first { $0.id <= date && date < $0.end }?.slots.first { $0.contains(date) }
    }

    func timeline(start: Date) -> [Span] {
        let end = start.addingTimeInterval(Double(minutes * 60))
        return spans.compactMap { span in
            guard span.id < end && span.end > start else { return nil }
            return Span(id: max(start, span.id), period: span.period, end: min(end, span.end))
        }
    }

    init?(space: Space, search: Search, now: Date, calendar: Calendar) {
        guard search.validHours, (1...Search.limit).contains(search.goals.count),
              Set(search.goals.map(\.host)).count == search.goals.count,
              (1...1440).contains(search.minutes) else { return nil }
        let conflicts = space.periods.map { period in
            search.goals.filter {
                period.impact.preview($0.host).browserBlocked != $0.blocked
            }.map(\.host)
        }
        let start = Date(timeIntervalSince1970: ceil(now.timeIntervalSince1970 / 60) * 60)
        var days = [Day]()
        var spans = [Span]()
        var ranges = [Range<Date>]()
        var date = calendar.startOfDay(for: now)
        for _ in 0..<7 {
            guard let end = calendar.dateInterval(of: .day, for: date)?.end, end > date else { return nil }
            days.append(Day(id: date, end: end))
            let weekday = calendar.component(.weekday, from: date) - 1
            // Each tick is one real minute. A skipped hour contributes no ticks,
            // and both occurrences of a repeated local time use the same preset.
            var tick = max(date, start)
            while tick < end {
                let local = calendar.dateComponents([.hour, .minute], from: tick)
                guard let hour = local.hour, let minute = local.minute else { return nil }
                let next = tick.addingTimeInterval(60)
                let wall = hour * 60 + minute
                if search.includes(wall) {
                    let period = space.at(.init(day: weekday, minute: wall)).id
                    if let last = spans.last, last.period == period, last.end == tick {
                        spans[spans.count - 1].end = next
                    } else {
                        spans.append(Span(id: tick, period: period, end: next))
                    }
                    if conflicts[period].isEmpty {
                        // Join adjacent matching policies, including at midnight.
                        if let run = ranges.last, run.upperBound == tick {
                            ranges[ranges.count - 1] = run.lowerBound..<next
                        } else {
                            ranges.append(tick..<next)
                        }
                    }
                }
                tick = next
            }
            date = end
        }
        let duration = Double(search.minutes * 60)
        var longest = 0
        for range in ranges {
            longest = max(longest, Int(range.upperBound.timeIntervalSince(range.lowerBound) / 60))
            for day in days.indices {
                let first = max(days[day].id, range.lowerBound)
                let last = min(days[day].end.addingTimeInterval(-60), range.upperBound.addingTimeInterval(-duration))
                if first <= last { days[day].slots.append(Slot(first: first, last: last)) }
            }
        }
        self.days = days
        self.longest = longest
        self.spans = spans
        self.conflicts = conflicts
        self.minutes = search.minutes
    }
}

/// Only two instants enter the export. The event contains no site, Space or policy names.
struct FocusEvent: Sendable {
    let start: Date
    let end: Date

    func calendarData() -> Data {
        let utc = DateFormatter()
        utc.locale = Locale(identifier: "en_US_POSIX")
        utc.calendar = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0)
        utc.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
        let lines = [
            "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Aegis//Time finder//EN",
            "CALSCALE:GREGORIAN", "BEGIN:VEVENT", "UID:\(UUID().uuidString)@aegis.invalid",
            "DTSTAMP:\(utc.string(from: .now))", "DTSTART:\(utc.string(from: start))",
            "DTEND:\(utc.string(from: end))", "SUMMARY:Focus time", "CLASS:PRIVATE",
            "END:VEVENT", "END:VCALENDAR", ""
        ]
        return Data(lines.joined(separator: "\r\n").utf8)
    }
}
