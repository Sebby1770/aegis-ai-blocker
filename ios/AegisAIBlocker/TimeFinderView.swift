import SwiftUI
import UniformTypeIdentifiers

extension FocusEvent: Transferable {
    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: UTType(filenameExtension: "ics") ?? .data) {
            $0.calendarData()
        }
        .suggestedFileName("Focus time.ics")
    }
}

struct TimeFinderView: View {
    let space: Space
    let catalog: Catalog
    @Binding var selection: Space.Moment
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.calendar) private var calendar
    @Environment(\.timeZone) private var timeZone
    @State private var search = TimeFinder.Search.example
    @State private var editing: Edit?
    @State private var settingDuration = false
    @State private var chosen: Date?
    @State private var result: (key: Key, forecast: TimeFinder?)?

    private struct Edit: Identifiable {
        let goal: TimeFinder.Goal?
        let id = UUID()
    }

    private struct Key: Equatable {
        let search: TimeFinder.Search
        let calendar: Calendar
        let now: Date
    }

    var body: some View {
        GeometryReader { bounds in
            TimelineView(.everyMinute) { _ in
                // Use the current instant even after the device wakes or changes zones.
                let key = query(now: Date.now)
                ScrollView {
                    if bounds.size.width >= 760 && size <= .xxLarge {
                        HStack(alignment: .top, spacing: 16) {
                            results(key)
                            requirements
                        }
                        .padding().frame(maxWidth: 1080).frame(maxWidth: .infinity)
                    } else {
                        VStack(alignment: .leading, spacing: 16) {
                            forecast(key)
                            requirements
                            explanation(key)
                        }
                        .padding().frame(maxWidth: 620).frame(maxWidth: .infinity)
                    }
                }
                .task(id: key) {
                    let answer = await Task.detached(priority: .userInitiated) { [space] in
                        TimeFinder(space: space, search: key.search, now: key.now, calendar: key.calendar)
                    }.value
                    guard !Task.isCancelled else { return }
                    result = (key, answer)
                }
            }
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .toolbar(.hidden, for: .tabBar)
        .navigationTitle("Time finder")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: search) { chosen = nil }
        .sheet(isPresented: $settingDuration) {
            DurationEditor(minutes: $search.minutes).tint(.aegis)
        }
        .sheet(item: $editing) { edit in
            GoalEditor(original: edit.goal, goals: $search.goals)
                .tint(.aegis)
        }
    }

    private func query(now: Date) -> Key {
        var local = calendar
        local.timeZone = timeZone
        let nextMinute = (floor(now.timeIntervalSince1970 / 60) + 1) * 60
        return Key(search: search, calendar: local, now: Date(timeIntervalSince1970: nextMinute))
    }

    private func results(_ key: Key) -> some View {
        VStack(spacing: 16) {
            forecast(key)
            explanation(key)
        }
    }

    private func selected(_ forecast: TimeFinder) -> Date? {
        if let chosen, forecast.slot(at: chosen) != nil { return chosen }
        return forecast.first
    }

    @ViewBuilder private func forecast(_ key: Key) -> some View {
        if search.goals.isEmpty {
            Label("Add a site to find matching times.", systemImage: "globe")
                .panel()
        } else if !search.validHours {
            Label("Choose different start and end times or select Any time.", systemImage: "clock.badge.exclamationmark")
                .panel()
        } else if result?.key != key {
            ProgressView("Finding a time…").panel()
        } else if let answer = result?.forecast {
            TimeCard(space: space, forecast: answer, start: selected(answer), chosen: $chosen)
        } else {
            Label("Check your sites and device clock, then try again.", systemImage: "exclamationmark.circle")
                .panel()
        }
    }

    private var requirements: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Find time for").font(.headline)
                Spacer()
                Menu {
                    let choices = Set([15, 25, 30, 45, 60, 90, 120, 180, 240, 480, search.minutes]).sorted()
                    Picker("Duration", selection: $search.minutes) {
                        ForEach(choices, id: \.self) { minutes in
                            Text(Space.duration(minutes)).tag(minutes)
                        }
                    }
                    Button("Custom length…") { settingDuration = true }
                } label: {
                    HStack {
                        Text(Space.duration(search.minutes))
                        Image(systemName: "chevron.up.chevron.down").font(.caption.bold())
                    }
                    .font(.headline)
                    .padding(.vertical, 9).padding(.horizontal, 14)
                    .background(Color.aegis.opacity(0.1), in: Capsule())
                }
                .accessibilityLabel("Duration")
                .accessibilityValue("\(search.minutes) minutes")
                .accessibilityIdentifier("time-duration")
            }
            if size.isAccessibilitySize {
                hours.pickerStyle(.inline)
            } else {
                hours.pickerStyle(.segmented)
            }
            if search.hours == .custom {
                clock("From", value: $search.from)
                clock("Until", value: $search.until)
                if search.from > search.until {
                    Label("Includes time after midnight.", systemImage: "moon.stars")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            Text("All sites must match for the whole session. Times use this device’s clock.")
                .font(.footnote).foregroundStyle(.secondary)
            ForEach(search.goals) { goal in
                Divider()
                Button {
                    editing = Edit(goal: goal)
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: goal.blocked ? "minus.circle.fill" : "checkmark.circle.fill")
                            .font(.title3).foregroundStyle(goal.blocked ? Color(uiColor: .systemBrown) : Color.aegis)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(goal.host).font(.body.weight(.medium))
                            Text(goal.blocked ? "Keep blocked" : "Keep working")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Edit or remove this requirement")
                .accessibilityIdentifier("time-goal-" + goal.host)
            }
            Button {
                editing = Edit(goal: nil)
            } label: {
                Label(search.goals.count < TimeFinder.Search.limit ? "Add site" : "20 sites added",
                      systemImage: "plus.circle")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered).controlSize(.large)
            .disabled(search.goals.count >= TimeFinder.Search.limit)
            .accessibilityIdentifier("time-add")
            let policy = space.normal.policy
            let count = policy.mustWork.count + policy.mustBlock.count
            if count > 0 && count <= TimeFinder.Search.limit {
                Button("Use Space checks (\(count))") {
                    search.goals = policy.mustWork.compactMap { TimeFinder.Goal($0, blocked: false) }
                        + policy.mustBlock.compactMap { TimeFinder.Goal($0, blocked: true) }
                }
                .font(.subheadline.weight(.medium))
                .accessibilityHint("Replaces your search goals with this Space’s checks")
            }
            if space.periods.contains(where: { $0.impact.browserConflicts > 0 }) {
                Label("A saved check conflicts with this Space. Resolve it in the planner before applying the schedule.",
                      systemImage: "exclamationmark.triangle")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if search != .example {
                Button("Reset example") { search = .example }
                    .font(.subheadline.weight(.medium))
                    .accessibilityIdentifier("time-reset")
            }
            Label("Browser forecast for \(space.name). Safari won’t change. Sites stay on this device and are cleared when you leave.", systemImage: "lock")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .panel()
    }

    private var hours: some View {
        Picker("Daily hours", selection: $search.hours) {
            Text("08–20").tag(TimeFinder.Search.Hours.daytime)
                .accessibilityLabel("08:00 to 20:00")
            Text("Any time").tag(TimeFinder.Search.Hours.any)
            Text("Custom").tag(TimeFinder.Search.Hours.custom)
        }
    }

    // Anchor the picker to a UTC day, so a skipped hour today can still be
    // chosen as a wall time for tomorrow. The search uses the device zone.
    private func clock(_ title: String, value: Binding<Int>) -> some View {
        let selection = Binding<Date>(
            get: { Date(timeIntervalSince1970: Double(value.wrappedValue * 60)) },
            set: { value.wrappedValue = Int($0.timeIntervalSince1970) / 60 % 1440 }
        )
        return DatePicker(title, selection: selection, displayedComponents: .hourAndMinute)
            .environment(\.timeZone, TimeZone(secondsFromGMT: 0)!)
    }

    @ViewBuilder private func explanation(_ key: Key) -> some View {
        if result?.key == key, let answer = result?.forecast {
            if let start = selected(answer) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("During this time").font(.headline)
                    ForEach(answer.timeline(start: start)) { span in
                        let period = space.periods[span.period]
                        HStack {
                            SpaceBadge(period: period)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(period.policy.label(in: catalog)).font(.subheadline.bold())
                                Text(timeLabel(span.id) + " – " + timeLabel(span.end))
                                    .font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                            }
                        }
                    }
                    Button {
                        selection = .local(start, in: key.calendar)
                        dismiss()
                    } label: {
                        Label("Show start in Spaces", systemImage: "calendar.badge.clock")
                            .frame(minHeight: 44)
                    }
                    .font(.subheadline.bold())
                    .accessibilityIdentifier("time-preview")
                }
                .panel()
            } else if !search.goals.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Text("What gets in the way").font(.headline)
                    ForEach(space.periods) { period in
                        let conflicts = answer.conflicts[period.id]
                        if !conflicts.isEmpty, answer.spans.contains(where: { $0.period == period.id }) {
                            HStack(alignment: .top, spacing: 12) {
                                SpaceBadge(period: period)
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(period.policy.label(in: catalog)).font(.subheadline.bold())
                                    Text(period.hours).font(.footnote).foregroundStyle(.secondary)
                                    ForEach(conflicts, id: \.self) { host in
                                        let verdict = period.impact.preview(host)
                                        Text(verdict.browserBlocked ? "Blocks \(host)" : "Allows \(host)")
                                            .font(.subheadline)
                                    }
                                }
                            }
                            Divider()
                        }
                    }
                    if answer.longest > 0 {
                        Button("Try \(Space.duration(answer.longest))") { search.minutes = answer.longest }
                            .buttonStyle(.bordered)
                    }
                }
                .panel()
            }
        }
    }
}

private struct TimeCard: View {
    let space: Space
    let forecast: TimeFinder
    let start: Date?
    @Binding var chosen: Date?
    @Environment(\.calendar) private var calendar
    @Environment(\.dynamicTypeSize) private var size
    private let ink = Color(hex: 0x10382e)

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(space.name + " · Browser forecast", systemImage: "calendar.badge.clock")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.mintLeaf)
            if let start {
                let end = start.addingTimeInterval(Double(forecast.minutes * 60))
                VStack(alignment: .leading, spacing: 3) {
                    Text(timeLabel(start) + " – " + timeLabel(end))
                        .font(.system(.largeTitle, design: .serif, weight: .medium))
                        .monospacedDigit().accessibilityIdentifier("time-result")
                    Text(dateLabel(start, end: end))
                        .font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.9))
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("time-result")
                days(start: start)
                ViewThatFits(in: .horizontal) {
                    HStack { actions(start: start, end: end) }.fixedSize()
                    VStack(alignment: .leading) { actions(start: start, end: end) }
                }
                .frame(maxWidth: .infinity)
                Label("The .ics file contains a private “Focus time” event without sites or policy details.",
                      systemImage: "lock.fill")
                    .font(.footnote).foregroundStyle(.white.opacity(0.85))
            } else {
                Text("No matching time")
                    .font(.system(.title, design: .serif, weight: .medium))
                    .accessibilityIdentifier("time-no-match")
                Text(forecast.longest == 0
                     ? "No window fits every site today or in the next six days. Check the rules below."
                     : "The longest match is \(Space.duration(forecast.longest)). Try a shorter duration or different hours.")
                    .font(.subheadline)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(.white)
        .padding(18)
        .background {
            ZStack(alignment: .topTrailing) {
                ink
                SpaceLandscape().frame(height: 110)
                LinearGradient(colors: [ink, ink.opacity(0.95), ink.opacity(0.5)], startPoint: .leading, endPoint: .trailing)
                    .frame(height: 110)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 22))
    }

    @ViewBuilder private func days(start: Date) -> some View {
        if size > .xLarge {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 76))]) { dateButtons(start) }
        } else {
            HStack(spacing: 3) { dateButtons(start) }
        }
    }

    private func dateButtons(_ start: Date) -> some View {
        ForEach(forecast.days) { day in
            let active = day.id <= start && start < day.end
            Button {
                chosen = day.slots.first?.first
            } label: {
                VStack(spacing: 5) {
                    Text(day.id.formatted(.dateTime.weekday(.abbreviated)))
                        .font(.caption.weight(.medium))
                    Text(day.id.formatted(.dateTime.day()))
                        .font(.headline.monospacedDigit())
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 10)
                .foregroundStyle(active ? ink : Color.white)
                .background(active ? Color.mintLeaf : .white.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(.plain)
            .opacity(day.slots.isEmpty ? 0.46 : 1)
            .disabled(day.slots.isEmpty)
            .accessibilityLabel(day.id.formatted(.dateTime.weekday(.wide).month().day()))
            .accessibilityValue(day.slots.isEmpty ? "No matching time" : "Starts at \(timeLabel(day.slots[0].first))")
            .accessibilityAddTraits(active ? .isSelected : [])
            .accessibilityIdentifier("time-day-\(calendar.component(.weekday, from: day.id))")
        }
    }

    @ViewBuilder private func actions(start: Date, end: Date) -> some View {
        Menu {
            if let day = forecast.days.first(where: { $0.id <= start && start < $0.end }) {
                ForEach(day.slots) { slot in
                    Section {
                        ForEach(suggestions(slot), id: \.self) { time in
                            Button {
                                chosen = time
                            } label: {
                                if time == start {
                                    Label(timeLabel(time), systemImage: "checkmark")
                                } else {
                                    Text(timeLabel(time))
                                }
                            }
                        }
                    }
                }
            }
        } label: {
            Label("Start time", systemImage: "clock")
                .padding(12).background(.white.opacity(0.13), in: Capsule())
        }
        .accessibilityIdentifier("time-pick")
        ShareLink(item: FocusEvent(start: start, end: end), preview: SharePreview("Focus time.ics")) {
            Label("Share .ics", systemImage: "square.and.arrow.up")
                .foregroundStyle(ink)
                .padding(12).background(Color.mintLeaf, in: Capsule())
        }
        .accessibilityIdentifier("time-share")
    }

    /// Include the edges even if the first or last possible start falls between quarter hours.
    private func suggestions(_ slot: TimeFinder.Slot) -> [Date] {
        let step: TimeInterval = 15 * 60
        var dates = [slot.first]
        var time = slot.first.addingTimeInterval(step - slot.first.timeIntervalSince1970.truncatingRemainder(dividingBy: step))
        while time < slot.last {
            dates.append(time)
            time.addTimeInterval(step)
        }
        if slot.last > slot.first { dates.append(slot.last) }
        return dates
    }

    private func dateLabel(_ start: Date, end: Date) -> String {
        let date = start.formatted(.dateTime.weekday(.wide).day().month(.abbreviated))
        let next = calendar.isDate(start, inSameDayAs: end) ? "" : " → " + end.formatted(.dateTime.weekday(.wide))
        let zone = calendar.timeZone.abbreviation(for: start) ?? calendar.timeZone.identifier
        return "\(date)\(next) · \(Space.duration(forecast.minutes)) · \(zone)"
    }
}

private func timeLabel(_ date: Date) -> String {
    let zone = TimeZone.current
    let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
    let time = Space.clock((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
    let offset = zone.secondsFromGMT(for: date)
    let nearby = [date.addingTimeInterval(-86400), date.addingTimeInterval(86400)]
    return nearby.contains { zone.secondsFromGMT(for: $0) != offset } ? time + " " + (zone.abbreviation(for: date) ?? "") : time
}

private struct DurationEditor: View {
    @Binding var minutes: Int
    @State private var text: String
    @Environment(\.dismiss) private var dismiss

    init(minutes: Binding<Int>) {
        _minutes = minutes
        _text = State(initialValue: String(minutes.wrappedValue))
    }

    var body: some View {
        let value = Int(text) ?? 0
        NavigationStack {
            Form {
                Section("1 to 1,440 minutes") {
                    TextField("Minutes", text: $text).keyboardType(.numberPad)
                }
            }
            .navigationTitle("Custom length")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        minutes = value
                        dismiss()
                    }
                    .disabled(!(1...1440).contains(value))
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct GoalEditor: View {
    let original: TimeFinder.Goal?
    @Binding var goals: [TimeFinder.Goal]
    @State private var input: String
    @State private var blocked: Bool
    @Environment(\.dismiss) private var dismiss

    init(original: TimeFinder.Goal?, goals: Binding<[TimeFinder.Goal]>) {
        self.original = original
        self._goals = goals
        _input = State(initialValue: original?.host ?? "")
        _blocked = State(initialValue: original?.blocked ?? false)
    }

    var body: some View {
        let goal = TimeFinder.Goal(input, blocked: blocked)
        let duplicate = goals.contains { $0.host == goal?.host && $0.host != original?.host }
        NavigationStack {
            Form {
                Section {
                    TextField("Website or URL", text: $input)
                        .keyboardType(.URL)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .accessibilityIdentifier("time-site")
                    Picker("Required outcome", selection: $blocked) {
                        Text("Keep working").tag(false)
                        Text("Keep blocked").tag(true)
                    }
                } footer: {
                    if duplicate {
                        Text("That site is already on your list. Edit its existing requirement.")
                    } else if let goal {
                        Text("Only \(goal.host) will be checked. No request is sent to this site.")
                    } else {
                        Text("Enter a hostname or web address without credentials.")
                    }
                }
                if let original {
                    Button("Remove site", role: .destructive) {
                        goals.removeAll { $0 == original }
                        dismiss()
                    }
                }
            }
            .navigationTitle(original == nil ? "Add site" : "Edit site")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        guard let goal, !duplicate else { return }
                        if let original, let index = goals.firstIndex(of: original) {
                            goals[index] = goal
                        } else {
                            goals.append(goal)
                        }
                        dismiss()
                    }
                    .disabled(duplicate || goal == nil)
                    .accessibilityIdentifier("time-save")
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
