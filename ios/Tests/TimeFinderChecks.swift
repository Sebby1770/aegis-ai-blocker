import Foundation

@main
struct TimeFinderChecks {
    typealias Object = [String: Any]

    static func main() throws {
        let catalog = try Catalog.read(URL(fileURLWithPath: "src/data/ai-services.json"))
        let sample = try Space.sample(catalog: catalog)
        let utc = ISO8601DateFormatter()
        func date(_ text: String) -> Date { utc.date(from: text)! }
        func window(_ day: Int, _ start: String, _ end: String, _ preset: String = "focus") -> Object {
            ["days": [day], "start": start, "end": end, "policyId": preset]
        }
        func space(_ windows: [Object], policy: Policy = Policy()) throws -> Space {
            let file = try JSONSerialization.jsonObject(with: PolicyFile(policy).encoded())
            var data: Object = ["kind": "aegis-space", "version": 1, "name": "Confidential",
                                "policy": file, "week": NSNull()]
            if !windows.isEmpty {
                data["week"] = ["kind": "aegis-week", "version": 1, "rulePackVersion": catalog.version, "windows": windows]
            }
            return try Space.read(JSONSerialization.data(withJSONObject: data), catalog: catalog)
        }

        let monday = date("2027-01-04T08:00:00Z")
        var local = Calendar(identifier: .gregorian)
        local.timeZone = TimeZone(secondsFromGMT: 0)!
        func run(_ space: Space, _ now: Date, minutes: Int = 60, daytime: Bool = false) -> TimeFinder {
            var search = TimeFinder.Search.example
            search.hours = daytime ? .daytime : .any
            search.minutes = minutes
            return TimeFinder(space: space, search: search, now: now, calendar: local)!
        }
        let week = run(sample, monday, daytime: true)
        precondition(week.first == monday && week.days.count == 7)
        precondition(week.days.map(\.slots.count) == [1, 1, 1, 1, 1, 2, 2])
        precondition(week.longest == 720)
        precondition(week.days[0].slots[0].last == date("2027-01-04T19:00:00Z"))
        precondition(week.slot(at: date("2027-01-04T19:01:00Z")) == nil)
        let saturday = week.days[5].slots
        precondition(saturday[0].first == saturday[0].last)
        precondition(saturday[1].first == date("2027-01-09T13:00:00Z"))
        let during = week.timeline(start: monday.addingTimeInterval(1800))
        precondition(during.map(\.period) == [0, 1])
        precondition(during[0].end == during[1].id)
        precondition(run(sample, monday.addingTimeInterval(1)).first == monday.addingTimeInterval(60))
        precondition(run(sample, date("2027-01-04T19:00:01Z")).first == date("2027-01-05T08:00:00Z"))
        precondition(run(sample, monday, minutes: 721).first == nil)

        let strict = try space([])
        let impossible = run(strict, monday)
        precondition(impossible.first == nil && impossible.longest == 0)
        precondition(impossible.conflicts == [["cursor.com"]])
        var custom = Policy()
        try custom.add(.allow, input: "cursor.com")
        let withException = try space([window(2, "12:00", "14:00", "strict-no-ai")], policy: custom)
        let allOpen = run(withException, monday, minutes: 1440)
        precondition(allOpen.days.map(\.slots.count) == Array(repeating: 1, count: 7))
        precondition(allOpen.days.last?.slots.first?.first == allOpen.days.last?.slots.first?.last)
        let clipped = run(withException, date("2027-01-04T23:59:01Z"))
        precondition(clipped.days[0].slots.isEmpty)
        precondition(clipped.first == date("2027-01-05T00:00:00Z"))

        var night = TimeFinder.Search(goals: TimeFinder.Search.example.goals, minutes: 90,
                                      hours: .custom, from: 23 * 60 + 15, until: 45)
        let late = TimeFinder(space: withException, search: night, now: monday, calendar: local)!
        precondition(late.first == date("2027-01-04T23:15:00Z"))
        precondition(late.longest == 90 && late.days[6].slots.isEmpty)
        night.until = night.from
        precondition(TimeFinder(space: withException, search: night, now: monday, calendar: local) == nil)
        night.from = -1
        precondition(TimeFinder(space: withException, search: night, now: monday, calendar: local) == nil)

        // Adjacent presets can span midnight. A one-minute policy gap breaks continuity.
        let adjacent = try space([window(6, "23:45", "00:15"), window(0, "00:15", "00:45", "creative-allowed")])
        let overnight = run(adjacent, monday)
        precondition(overnight.first == date("2027-01-09T23:45:00Z"))
        precondition(overnight.longest == 60 && overnight.days[6].slots.isEmpty)
        precondition(overnight.timeline(start: overnight.first!).map(\.period) == [1, 2])
        precondition(run(adjacent, monday, daytime: true).first == nil)
        let gap = try space([window(6, "23:45", "00:15"), window(0, "00:16", "00:45", "creative-allowed")])
        precondition(run(gap, monday).first == nil && run(gap, monday).longest == 30)

        // Compare every possible start in a standard week with a minute-level policy scan.
        let goals = TimeFinder.Search.example.goals
        var consecutive = 0
        for tick in (0..<10080).reversed() {
            let when = monday.addingTimeInterval(Double(tick * 60))
            let moment = Space.Moment.local(when, in: local)
            let active = sample.at(moment)
            let fits = (480..<1200).contains(moment.minute)
                && goals.allSatisfy { active.impact.preview($0.host).browserBlocked == $0.blocked }
            consecutive = fits ? consecutive + 1 : 0
            precondition((week.slot(at: when) != nil) == (consecutive >= 60))
        }

        // A gap is skipped. A repeated hour adds actual time, never a second local date.
        local.timeZone = TimeZone(identifier: "America/New_York")!
        let spring = date("2027-03-14T05:00:00Z")
        let skip = try space([window(0, "01:30", "03:30")])
        let short = run(skip, spring)
        precondition(short.first == date("2027-03-14T06:30:00Z"))
        precondition(short.days[0].end.timeIntervalSince(spring) == 23 * 3600)
        precondition(short.longest == 60 && run(skip, spring, minutes: 61).first == nil)
        let fall = date("2027-11-07T04:00:00Z")
        let repeatHour = try space([window(0, "01:00", "02:00")])
        let long = run(repeatHour, fall, minutes: 120)
        precondition(long.days[0].end.timeIntervalSince(fall) == 25 * 3600)
        precondition(long.first == date("2027-11-07T05:00:00Z"))
        precondition(long.longest == 120 && long.days[0].slots[0].last == long.first)
        let split = try space([window(0, "01:00", "01:30")])
        let repeated = run(split, fall, minutes: 30)
        precondition(repeated.days[0].slots.map(\.first) == [date("2027-11-07T05:00:00Z"), date("2027-11-07T06:00:00Z")])
        precondition(run(split, fall).first == nil)

        let event = FocusEvent(start: long.first!, end: long.first!.addingTimeInterval(7200))
        let text = String(decoding: event.calendarData(), as: UTF8.self)
        precondition(text.hasPrefix("BEGIN:VCALENDAR\r\n") && text.hasSuffix("END:VCALENDAR\r\n"))
        precondition(text.contains("DTSTART:20271107T050000Z\r\nDTEND:20271107T070000Z\r\n"))
        precondition(text.contains("SUMMARY:Focus time\r\nCLASS:PRIVATE\r\n"))
        precondition(!text.contains("cursor.com") && !text.contains("chatgpt.com") && !text.contains("Confidential"))
        precondition(text.components(separatedBy: "\r\n").allSatisfy { $0.utf8.count <= 75 })

        precondition(TimeFinder.Goal("https://me@invalid.example/private", blocked: true) == nil)
        let exact = TimeFinder.Goal("https://www.cursor.com/private?abc", blocked: false)!
        precondition(exact.host == "www.cursor.com")
        func invalid(_ request: TimeFinder.Search) -> Bool {
            TimeFinder(space: sample, search: request, now: monday, calendar: local) == nil
        }
        precondition(invalid(.init(goals: [])))
        precondition(invalid(.init(goals: [exact, exact])))
        precondition(invalid(.init(goals: [exact], minutes: 0)))
        precondition(invalid(.init(goals: [exact], minutes: 1441)))
        let tooMany = (1...21).compactMap { TimeFinder.Goal("site\($0).example", blocked: false) }
        precondition(invalid(.init(goals: tooMany)))
        precondition(!invalid(.init(goals: Array(tooMany.prefix(20)))))
        print("Time finder passed 10,080 starts, clock changes, adjacent and overnight periods, exceptions and private calendar export.")
    }
}
