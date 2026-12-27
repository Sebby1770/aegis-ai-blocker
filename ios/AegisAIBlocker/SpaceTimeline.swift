import SwiftUI

extension Space {
    static let days = [1, 2, 3, 4, 5, 6, 0]
    static let weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    static let tints: [Color] = [
        Color(hex: 0xd3e4db), .mintLeaf, Color(hex: 0x85dcd8), Color(hex: 0xffca8a),
        Color(hex: 0xd3baff), Color(hex: 0xffb8ca), Color(hex: 0x9bd2fd),
        Color(hex: 0xffaa85), Color(hex: 0xfdf4a2)
    ]

    static func clock(_ minute: Int) -> String {
        String(format: "%02d:%02d", minute / 60, minute % 60)
    }

    static func duration(_ minutes: Int) -> String {
        let hours = minutes / 60
        let mins = minutes % 60
        if mins == 0 { return "\(hours)h" }
        return hours > 0 ? "\(hours)h \(mins)m" : "\(mins)m"
    }
}

extension Space.Period {
    var hours: String {
        guard let window else { return "Normal hours" }
        let label: String
        switch Set(window.days) {
        case Set(0...6): label = "Every day"
        case Set(1...5): label = "Mon–Fri"
        case [0, 6]: label = "Sat–Sun"
        default:
            label = Space.days.filter { window.days.contains($0) }
                .map { String(Space.weekdays[$0].prefix(3)) }.joined(separator: ", ")
        }
        return label + " · " + window.start + "–" + window.end + (window.end < window.start ? " next day" : "")
    }
}

struct SpaceBadge: View {
    let period: Space.Period

    var body: some View {
        Group {
            if period.id == 0 {
                Image(systemName: "house.fill")
            } else {
                Text(String(period.id))
            }
        }
        .font(.caption.bold())
        .foregroundStyle(Color(hex: 0x12352f))
        .padding(6)
        .frame(minWidth: 28, minHeight: 28)
        .background(Space.tints[period.id], in: RoundedRectangle(cornerRadius: 9))
        .accessibilityLabel(period.id == 0 ? "Normal policy" : "Window \(period.id)")
    }
}

struct SpaceTimeline: View {
    let space: Space
    let sample: Bool
    @Binding var selection: Space.Moment

    private var hasWindows: Bool { space.periods.count > 1 }
    private var clockLabel: String {
        Space.weekdays[selection.day] + " · " + Space.clock(selection.minute)
    }
    private var minute: Binding<Double> {
        Binding(get: { Double(selection.minute) }, set: { selection.minute = Int($0) })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Label(sample ? "SAMPLE SPACE" : "SPACE PREVIEW", systemImage: "square.stack.3d.up")
                    .font(.caption.bold()).tracking(1.2).foregroundStyle(Color.mintLeaf)
                Text(space.name)
                    .font(.system(.title, design: .serif, weight: .medium))
                    .shadow(color: .black.opacity(0.6), radius: 3)
                Text(hasWindows ? "\(Space.duration(space.scheduledMinutes)) scheduled · \(space.periods.count - 1) \(space.periods.count == 2 ? "window" : "windows")" : "Normal policy all week")
                    .font(.subheadline)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if hasWindows {
                chart
                ViewThatFits(in: .horizontal) {
                    HStack { controls }.fixedSize(horizontal: true, vertical: false)
                        .frame(maxWidth: .infinity)
                    VStack(alignment: .leading) { controls }
                }
                .font(.subheadline.bold()).buttonStyle(.plain)
                Slider(value: minute, in: 0...1439, step: 1)
                    .tint(Color.mintLeaf)
                    .accessibilityLabel("Preview time")
                    .accessibilityValue(clockLabel)
            }
        }
        .foregroundStyle(.white)
        .padding(18)
        .background {
            ZStack(alignment: .topTrailing) {
                Color(hex: 0x10382e)
                SpaceLandscape()
                    .frame(height: 125)
                LinearGradient(colors: [Color(hex: 0x10382e), Color(hex: 0x10382e).opacity(0.92), .clear],
                               startPoint: .leading, endPoint: .trailing)
                    .frame(height: 125)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 22))
        .sensoryFeedback(.selection, trigger: space.at(selection).id)
    }

    @ViewBuilder private var controls: some View {
        Menu {
            Picker("Preview day", selection: $selection.day) {
                ForEach(Space.days, id: \.self) { day in
                    Text(Space.weekdays[day]).tag(day)
                }
            }
        } label: {
            Label(String(Space.weekdays[selection.day].prefix(3)), systemImage: "calendar")
                .padding(.vertical, 9).padding(.horizontal, 10)
                .background(.white.opacity(0.14), in: Capsule())
        }
        .accessibilityLabel("Preview day")
        .accessibilityValue(Space.weekdays[selection.day])
        HStack(spacing: 0) {
            Button {
                step(-1)
            } label: {
                Image(systemName: "minus").frame(width: 36, height: 40).contentShape(Rectangle())
            }
            .accessibilityLabel("One minute earlier")
            Text(Space.clock(selection.minute))
                .monospacedDigit()
                .accessibilityIdentifier("space-clock")
            Button {
                step(1)
            } label: {
                Image(systemName: "plus").frame(width: 36, height: 40).contentShape(Rectangle())
            }
            .accessibilityLabel("One minute later")
        }
        Button("Now") { selection = .local() }
            .padding(.horizontal, 12).padding(.vertical, 9)
            .background(.white.opacity(0.14), in: Capsule())
    }

    private func step(_ delta: Int) {
        let total = (selection.day * 1440 + selection.minute + delta + 10080) % 10080
        selection = .init(day: total / 1440, minute: total % 1440)
    }

    private var chart: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Color.clear.frame(width: 34, height: 1)
                HStack(spacing: 0) {
                    ForEach([0, 6, 12, 18, 24], id: \.self) { hour in
                        if hour > 0 { Spacer(minLength: 0) }
                        Text(String(format: "%02d", hour)).font(.caption2.monospacedDigit())
                    }
                }
                .foregroundStyle(.white.opacity(0.8))
                .accessibilityHidden(true)
            }
            .padding(.bottom, 4)
            ForEach(Space.days, id: \.self) { day in
                let selected = selection.day == day
                let time = Space.Moment(day: day, minute: selection.minute)
                HStack(spacing: 8) {
                    Button {
                        selection.day = day
                    } label: {
                        Text(String(Space.weekdays[day].prefix(3)))
                            .font(.caption.weight(selected ? .bold : .medium))
                            .foregroundStyle(selected ? Color.mintLeaf : .white)
                            .frame(width: 34, height: 28, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("space-day-\(day)")
                    .accessibilityLabel("Preview \(Space.weekdays[day])")
                    .accessibilityValue(describe(time))
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    GeometryReader { bounds in
                        let scale = bounds.size.width / 1440
                        let x = CGFloat(selection.minute) * scale
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 5)
                                .fill(.white.opacity(selected ? 0.22 : 0.10))
                            ForEach([6, 12, 18], id: \.self) { hour in
                                Rectangle().fill(.white.opacity(0.16))
                                    .frame(width: 1).offset(x: scale * CGFloat(hour * 60))
                            }
                            ForEach(space.bands[day], id: \.from) { band in
                                let width = max(1, CGFloat(band.until - band.from) * scale)
                                RoundedRectangle(cornerRadius: min(4, width / 2))
                                    .fill(Space.tints[band.period])
                                    .frame(width: width)
                                    .overlay {
                                        if width >= 16 {
                                            Text(String(band.period)).font(.caption2.bold())
                                                .foregroundStyle(Color(hex: 0x12352f))
                                        }
                                    }
                                    .offset(x: CGFloat(band.from) * scale)
                            }
                            if selected {
                                Capsule().fill(.white).frame(width: 3, height: 27)
                                    .shadow(color: .black.opacity(0.9), radius: 2)
                                    .offset(x: x - 1.5)
                            }
                        }
                        .frame(height: 20)
                        .frame(maxHeight: .infinity)
                        .contentShape(Rectangle())
                        .onTapGesture { point in
                            guard scale > 0 else { return }
                            selection = .init(day: day, minute: min(1439, max(0, Int(point.x / scale))))
                        }
                    }
                    .frame(height: 28)
                    .accessibilityHidden(true)
                }
            }
        }
        // The list below repeats every time range at the user's preferred type size.
        .dynamicTypeSize(...DynamicTypeSize.large)
        .environment(\.layoutDirection, .leftToRight)
    }

    private func describe(_ time: Space.Moment) -> String {
        let id = space.at(time).id
        return Space.clock(time.minute) + (id == 0 ? ", normal hours" : ", window \(id)")
    }
}

/// A small vector illustration keeps the timetable self-contained in the signed app.
private struct SpaceLandscape: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width, h = size.height
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .linearGradient(
                Gradient(colors: [Color(hex: 0x92cbb1), Color(hex: 0xf4db97)]),
                startPoint: .zero, endPoint: CGPoint(x: w, y: h)))
            let sun = CGPoint(x: w - 55, y: 42)
            for diameter in [96.0, 64.0, 34.0] {
                let disc = CGRect(x: sun.x - diameter / 2, y: sun.y - diameter / 2, width: diameter, height: diameter)
                context.fill(Path(ellipseIn: disc), with: .color(Color(hex: 0xffedab).opacity(diameter > 34 ? 0.22 : 1)))
            }
            for (layer, color) in [0x649a82, 0x387760, 0x235544, 0x10382e].enumerated() {
                var ridge = Path()
                ridge.move(to: CGPoint(x: 0, y: h))
                for step in 0...100 {
                    let x = w * CGFloat(step) / 100
                    let phase = CGFloat(layer) * 3.7
                    let slope = sin(x * 0.037 + phase) * 9 + cos(x * 0.09 + phase) * 3
                    let y = 53 + 14 * CGFloat(layer) + slope + (w - x) * 0.15
                    ridge.addLine(to: CGPoint(x: x, y: y))
                }
                ridge.addLine(to: CGPoint(x: w, y: h))
                ridge.closeSubpath()
                context.fill(ridge, with: .color(Color(hex: UInt(color))))
            }
        }
        .accessibilityHidden(true)
    }
}
