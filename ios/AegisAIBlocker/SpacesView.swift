import SwiftUI
import UniformTypeIdentifiers

struct SpacesLink: View {
    let workspace: PolicyWorkspace
    let saved: () -> Void

    var body: some View {
        NavigationLink {
            SpacesView(workspace: workspace, saved: saved)
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "calendar.badge.clock")
                    .font(.title2).foregroundStyle(Color.aegis)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Spaces").font(.headline)
                    Text("Explore a week or find time for your sites.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                VStack(spacing: 4) {
                    ForEach(0..<3) { i in
                        Capsule()
                            .fill(Space.tints[i + 1])
                            .frame(width: [27, 16, 20][i], height: 6)
                            .frame(width: 40, alignment: i == 1 ? .trailing : .leading)
                    }
                }
                .accessibilityHidden(true)
                Image(systemName: "chevron.right").foregroundStyle(.secondary).font(.caption.bold())
            }
            .multilineTextAlignment(.leading)
            .panel()
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("open-spaces")
    }
}

/// The preview belongs to this screen. Leaving it releases the file contents and the test site.
private struct SpacesView: View {
    let workspace: PolicyWorkspace
    let saved: () -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var size
    @State private var preview: Space?
    @State private var sample = true
    @State private var importing = false
    @State private var loading = false
    @State private var error: String?
    @State private var review: ImportReview?
    @State private var sourceName = ""
    @State private var selection = Space.Moment(day: 1, minute: 600)
    @State private var query = "cursor.com"
    @FocusState private var typing: Bool
    private var catalog: Catalog { workspace.catalog }
    private var host: String { RuleStore.normalizedDomain(query) }

    var body: some View {
        GeometryReader { bounds in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if loading {
                        ProgressView("Reading space…").frame(maxWidth: .infinity).padding()
                    } else if let space = preview {
                        forecast(space, wide: bounds.size.width >= 740 && size <= .xxLarge)
                            .disabled(importing)
                    } else if let error {
                        ContentUnavailableView {
                            Label("Space unavailable", systemImage: "doc.badge.ellipsis")
                        } description: {
                            Text(error)
                        } actions: {
                            Button("Choose another file") { importing = true }
                                .buttonStyle(.borderedProminent)
                            Button("Show sample") { showSample() }
                        }
                    }
                }
                .padding(16)
                .frame(maxWidth: 1080)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .toolbar(.hidden, for: .tabBar)
        .navigationTitle("Spaces")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    typing = false
                    importing = true
                } label: {
                    Label("Open space", systemImage: "folder")
                }
                .disabled(loading)
            }
            if typing {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") { typing = false }
                }
            }
        }
        .onAppear {
            if preview == nil && error == nil && !loading { showSample() }
        }
        .onChange(of: typing) {
            if !typing && !host.isEmpty { query = host }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): read(url)
            case .failure: unavailable("Save the space file locally in Files and try again.")
            }
        }
        .sheet(item: $review) { proposal in
            ImportSheet(review: proposal, catalog: catalog, sourceName: sourceName) {
                review = nil
                if workspace.replace(proposal) {
                    dismiss()
                    saved()
                }
            }
            .tint(.aegis)
        }
    }

    @ViewBuilder private func forecast(_ space: Space, wide: Bool) -> some View {
        let period = space.at(selection)
        if wide {
            HStack(alignment: .top, spacing: 16) {
                VStack(spacing: 16) {
                    SpaceTimeline(space: space, sample: sample, selection: $selection)
                    timeFinder(space)
                    fileActions
                }
                VStack(spacing: 16) {
                    predictions(space, period)
                    periods(space, active: period)
                }
            }
        } else {
            SpaceTimeline(space: space, sample: sample, selection: $selection)
            timeFinder(space)
            predictions(space, period)
            periods(space, active: period)
            fileActions
        }
    }

    private func timeFinder(_ space: Space) -> some View {
        NavigationLink {
            TimeFinderView(space: space, catalog: catalog, selection: $selection)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "clock.badge.checkmark")
                    .font(.title2).foregroundStyle(Color.aegis)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Time finder").font(.headline)
                    Text("When will all your sites match?")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.leading)
            .panel()
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("open-time")
    }

    private func predictions(_ space: Space, _ period: Space.Period) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                SpaceBadge(period: period)
                VStack(alignment: .leading, spacing: 3) {
                    Text(period.policy.label(in: catalog))
                        .font(.headline)
                        .accessibilityIdentifier("space-active")
                    if let next = space.next(after: selection) {
                        Text("Until \(Space.weekdays[next.day]) \(Space.clock(next.minute))")
                            .font(.subheadline).foregroundStyle(.secondary)
                    } else {
                        Text("All week").font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                Button("Review") { compare(space, period) }
                    .buttonStyle(.bordered)
                    .accessibilityHint("Compare this policy with your draft")
                    .accessibilityIdentifier("space-review")
            }
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Website or URL", text: $query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.done)
                    .focused($typing)
                    .accessibilityIdentifier("space-site")
                if !query.isEmpty {
                    Button("Clear website", systemImage: "xmark.circle.fill") {
                        query = ""
                        typing = true
                    }
                    .labelStyle(.iconOnly).foregroundStyle(.secondary)
                }
            }
            .padding(12)
            .background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
            if host.isEmpty {
                Text("Enter a website without credentials. Aegis checks the hostname locally.")
                    .font(.subheadline).foregroundStyle(.secondary)
            } else {
                let active = period.impact.preview(host)
                let normal = space.normal.impact.preview(host)
                verdict(title: "Safari & browser", normal: normal.browserBlocked,
                        blocked: active.browserBlocked, explain: reason(active),
                        access: space.access(host, after: selection, blocked: \.browserBlocked))
                Divider()
                verdict(title: "Desktop", normal: normal.desktopBlocked,
                        blocked: active.desktopBlocked,
                        explain: active.desktopBlocked ? "Exact entry for \(host)" : "No exact entry for \(host)",
                        access: space.access(host, after: selection, blocked: \.desktopBlocked))
            }
            Label("Preview only. Safari won’t switch on a schedule.", systemImage: "info.circle")
                .foregroundStyle(.secondary).font(.footnote)
        }
        .panel()
    }

    private func reason(_ verdict: PolicyImpact.Verdict) -> String {
        if let allowed = verdict.exception { return "Exception for \(allowed) and its subdomains" }
        if let block = verdict.inherited {
            return block == verdict.host ? "Direct block on \(block)" : "Inherits a block from \(block)"
        }
        return "No matching rule for \(verdict.host)"
    }

    private func verdict(title: String, normal: Bool,
                         blocked: Bool, explain: String, access: Space.Access) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            ViewThatFits(in: .horizontal) {
                HStack {
                    Text(title).font(.subheadline.bold()).fixedSize()
                    Spacer()
                    state(blocked).fixedSize()
                }
                VStack(alignment: .leading) {
                    Text(title).font(.subheadline.bold())
                    state(blocked)
                }
            }
            .accessibilityElement(children: .combine)
            Text(explain).font(.footnote).foregroundStyle(.secondary)
            if let change = access.nextChange {
                let day = Space.weekdays[change.day].prefix(3)
                let next = blocked ? "Opens" : "Blocks"
                Button {
                    typing = false
                    selection = change
                } label: {
                    HStack {
                        Text("\(Space.duration(access.minutes)) allowed per week · \(next) \(day) \(Space.clock(change.minute))")
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.forward.circle.fill")
                    }
                    .font(.footnote.weight(.semibold))
                    .frame(minHeight: 32)
                    .contentShape(Rectangle())
                }
                .accessibilityHint("Jump to the next change for this site in \(title)")
                ProgressView(value: Double(access.minutes), total: 10080)
                    .tint(Color.aegis)
                    .accessibilityHidden(true)
            } else {
                Text(blocked ? "Blocked all week" : "Allowed all week")
                    .font(.footnote.weight(.medium))
            }
            if normal != blocked {
                Label(normal ? "Blocked in normal hours" : "Allowed in normal hours",
                      systemImage: "arrow.left.arrow.right")
                    .font(.footnote.bold()).foregroundStyle(Color.aegis)
            }
        }
    }

    private func state(_ blocked: Bool) -> some View {
        Label(blocked ? "Would block" : "Would allow",
              systemImage: blocked ? "minus.circle.fill" : "checkmark.circle.fill")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(blocked ? Color(uiColor: .systemBrown) : Color.aegis)
    }

    private func periods(_ space: Space, active: Space.Period) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Compare policies").font(.headline)
            Text("Choose one policy to review for your draft. Your saved site checks carry over.")
                .font(.subheadline).foregroundStyle(.secondary)
            ForEach(space.periods) { period in
                Divider()
                Button {
                    compare(space, period)
                } label: {
                    HStack(alignment: .center, spacing: 12) {
                        SpaceBadge(period: period)
                        VStack(alignment: .leading, spacing: 5) {
                            if active.id == period.id {
                                Text("SELECTED TIME").font(.caption2.bold()).tracking(0.9)
                                    .foregroundStyle(Color.aegis)
                            }
                            Text(period.policy.label(in: catalog))
                                .font(.subheadline.bold())
                            Text(period.hours).font(.footnote).foregroundStyle(.secondary)
                            if !host.isEmpty {
                                let result = period.impact.preview(host)
                                let browser = result.browserBlocked ? "Block" : "Allow"
                                let desktop = result.desktopBlocked ? "Block" : "Allow"
                                Text("Safari \(browser) · Desktop \(desktop)").font(.footnote)
                            }
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").foregroundStyle(.secondary).font(.caption.bold())
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("space-copy-\(period.id)")
            }
        }
        .panel()
    }

    private var fileActions: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("From the planner", systemImage: "square.and.arrow.down")
                .font(.headline)
            Text("Open an Aegis Space JSON file to see the normal policy and any weekly windows. Times follow this device’s clock. Weekly totals use a standard seven-day week.")
                .font(.subheadline).foregroundStyle(.secondary)
            Button {
                typing = false
                importing = true
            } label: {
                Label("Open space file", systemImage: "folder").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent).controlSize(.large)
            if !sample {
                Button("Back to sample") { showSample() }
            }
            Text("Files may include private sites. Use Back to close the preview and clear its contents. Nothing changes in Safari.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .panel()
    }

    private func compare(_ space: Space, _ period: Space.Period) {
        typing = false
        do {
            let selected = host.isEmpty ? [] : [host]
            let proposal = try ImportReview(replacing: workspace.policy, with: period.policy, observing: selected)
            sourceName = space.name + " · " + period.hours
            review = proposal
        } catch { workspace.message = error.localizedDescription }
    }

    private func showSample() {
        do {
            preview = try Space.sample(catalog: catalog)
            sample = true
            query = "cursor.com"
            selection = .init(day: 1, minute: 600)
            error = nil
        } catch { unavailable(error.localizedDescription) }
    }

    private func unavailable(_ message: String) {
        preview = nil
        query = ""
        error = message
    }

    private func read(_ url: URL) {
        let catalog = workspace.catalog
        loading = true
        Task {
            defer { loading = false }
            do {
                preview = try await Task.detached(priority: .userInitiated) {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    return try Space.readFile(at: url, catalog: catalog)
                }.value
                sample = false
                selection = .local()
                query = "cursor.com"
                error = nil
            } catch let error as LocalizedError {
                unavailable(error.errorDescription ?? "Could not read the space.")
            } catch {
                unavailable("Save the space locally in Files and try again.")
            }
        }
    }
}
