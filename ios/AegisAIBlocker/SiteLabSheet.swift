import SwiftUI
import UniformTypeIdentifiers

/// The lab owns its temporary list. Nothing enters the shared draft until the final review.
struct SiteLabSheet: View {
    let workspace: PolicyWorkspace
    var saved: () -> Void = {}
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sites: SiteList?
    @State private var importing = false
    @State private var confirmImport = false
    @State private var loading = false
    @State private var error: String?
    @State private var readFailed = false
    @FocusState private var typing: Bool

    var body: some View {
        if #available(iOS 18.0, *) {
            lab.presentationSizing(.page)
        } else {
            lab
        }
    }

    private var lab: some View {
        NavigationStack {
            Group {
                if let sites {
                    SiteLabResults(workspace: workspace, initial: sites) { current in
                        text = current.csv
                        self.sites = nil
                    } saved: {
                        dismiss()
                        saved()
                    }
                } else {
                    entry
                }
            }
            .navigationTitle("Policy Lab")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
                if typing {
                    ToolbarItemGroup(placement: .keyboard) {
                        Spacer()
                        Button("Done") { typing = false }
                    }
                }
            }
        }
        .tint(.aegis)
        .confirmationDialog("Replace the typed list?", isPresented: $confirmImport, titleVisibility: .visible) {
            Button("Choose file") { importing = true }
        } message: {
            Text("Opening a readable list replaces the text above. It leaves your draft alone.")
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.commaSeparatedText, .tabSeparatedText, .plainText]) { result in
            switch result {
            case .success(let url): read(from: url)
            case .failure: fail("Unable to open the list. Choose another file or edit the text.")
            }
        }
    }

    private var entry: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 10) {
                    Label("LOCAL PREVIEW", systemImage: "lock.shield")
                        .font(.caption.bold()).tracking(1.2).foregroundStyle(Color.aegis)
                    Text("Which sites do you need?")
                        .font(.system(.title, design: .serif, weight: .medium))
                    Text("Compare up to 500 sites across policies. Aegis checks the rules locally without visiting the sites.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                VStack(alignment: .leading, spacing: 14) {
                    TextField("Paste sites, one per line", text: $text, axis: .vertical)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                        .font(.system(.subheadline, design: .monospaced))
                        .lineLimit(4...9)
                        .padding(12)
                        .background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                        .focused($typing)
                        .onChange(of: text) {
                            readFailed = false
                            error = nil
                        }
                    Text("Add a comma and a goal to each site. Leave it blank for a prediction only.")
                        .font(.footnote).foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("api.openai.com,allow")
                        Text("chatgpt.com,block")
                        Text("docs.openai.com,check")
                    }
                    .font(.system(.footnote, design: .monospaced)).foregroundStyle(Color.aegis)
                    if let error {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .font(.subheadline).foregroundStyle(.red)
                    }
                    Button {
                        read(input: text)
                    } label: {
                        Label(loading ? "Reading…" : "Check sites", systemImage: "arrow.right.circle")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    .disabled(readFailed || text.isEmpty)
                    Divider()
                    Button {
                        typing = false
                        if text.isEmpty { importing = true } else { confirmImport = true }
                    } label: {
                        Label("Open CSV or text", systemImage: "folder")
                            .frame(maxWidth: .infinity, alignment: .leading).frame(minHeight: 36)
                    }
                    if text.isEmpty {
                        Button {
                            read(input: SiteList.example)
                        } label: {
                            Label("Try developer example", systemImage: "play.circle")
                                .frame(maxWidth: .infinity, alignment: .leading).frame(minHeight: 36)
                        }
                    }
                }
                .panel()
                .disabled(loading)
                Label("Choose a UTF-8 CSV, TSV or TXT file up to 256 KB. Only hostnames and goals appear in results. Close the lab to clear the temporary list.", systemImage: "info.circle")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color(uiColor: .systemGroupedBackground))
    }

    private func fail(_ message: String) {
        error = message
        readFailed = true
    }

    private func read(input: String = "", from file: URL? = nil) {
        guard !loading else { return }
        typing = false
        error = nil
        loading = true
        Task {
            defer { loading = false }
            do {
                let parsed = try await Task.detached(priority: .userInitiated) {
                    if let file { return try SiteList.selected(file) }
                    return try SiteList(input)
                }.value
                text = ""
                sites = parsed
                readFailed = false
            } catch let problem as SiteList.Problem {
                fail(problem.localizedDescription + (file != nil && !text.isEmpty ? " Edit the text or choose another file." : ""))
            } catch {
                fail("Choose another file or edit the text. Your draft is unchanged.")
            }
        }
    }
}

private struct SitesDocument: FileDocument {
    static let readableContentTypes: [UTType] = [.commaSeparatedText]
    let bytes: Data
    init(_ list: SiteList) { bytes = Data(list.csv.utf8) }
    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents, data.count <= PolicyFile.maxBytes,
              let text = String(data: data, encoding: .utf8) else { throw SiteList.Problem.invalid }
        self.init(try SiteList(text))
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: bytes)
    }
}

private enum LabFilter: String, CaseIterable {
    case all = "All sites"
    case conflicts = "Conflicts"
    case different = "Apps differ"
    case check = "Check only"

    func includes(_ result: SiteList.Result) -> Bool {
        switch self {
        case .all: true
        case .conflicts: result.conflict || result.opposing
        case .different: result.verdict.differs
        case .check: result.row.goal == .check
        }
    }
}

private struct SiteLabResults: View {
    let workspace: PolicyWorkspace
    let edit: (SiteList) -> Void
    let saved: () -> Void
    @State private var sites: SiteList
    @State private var selectedPreset: Catalog.Preset?
    @State private var comparing = false
    @State private var filter = LabFilter.all
    @State private var query = ""
    @State private var review: SiteListReview?
    @State private var loading = false
    @State private var error: String?
    @State private var exporting = false
    @State private var document: SitesDocument?

    init(workspace: PolicyWorkspace, initial: SiteList, edit: @escaping (SiteList) -> Void, saved: @escaping () -> Void) {
        self.workspace = workspace
        self.edit = edit
        self.saved = saved
        _sites = State(initialValue: initial)
    }

    private var previewImpact: PolicyImpact {
        guard let selectedPreset else { return workspace.impact }
        var copy = workspace.policy
        copy.choose(selectedPreset)
        return PolicyImpact(copy)
    }

    var body: some View {
        let results = sites.analyze(workspace.policy, impact: previewImpact)
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let visible = results.filter { filter.includes($0) && (term.isEmpty || $0.id.localizedCaseInsensitiveContains(term)) }
        let opposing = results.contains(where: \.opposing)
        List {
            Section {
                summary(results)
                    .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            } footer: {
                if sites.duplicates > 0 {
                    Text(sites.duplicates == 1 ? "1 duplicate row merged." : "\(sites.duplicates) duplicate rows merged.")
                }
            }
            Section {
                HStack(spacing: 10) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("Find a site", text: $query)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                    if !query.isEmpty {
                        Button("Clear search", systemImage: "xmark.circle.fill") { query = "" }
                            .labelStyle(.iconOnly).buttonStyle(.borderless)
                    }
                    Menu {
                        Picker("Filter", selection: $filter) {
                            ForEach(LabFilter.allCases, id: \.self) { option in Text(option.rawValue).tag(option) }
                        }
                    } label: {
                        Label(filter.rawValue, systemImage: "line.3.horizontal.decrease.circle")
                            .font(.subheadline.weight(.medium))
                    }
                    .buttonStyle(.borderless)
                }
                if visible.isEmpty {
                    Text("No sites match these filters.").foregroundStyle(.secondary)
                }
                ForEach(visible) { result in
                    SiteResultRow(result: result) { goal in
                        guard let index = sites.rows.firstIndex(where: { $0.id == result.id }) else { return }
                        sites.rows[index].goal = goal
                    }
                }
            } header: {
                Text("\(visible.count) of \(results.count) sites")
            } footer: {
                Text("Tap a site for the rule behind each result. Check only leaves the hostname out of the draft. Previews exclude other blockers, pauses and schedules.")
            }
            Section {
                Button {
                    edit(sites)
                } label: {
                    Label("Edit list", systemImage: "square.and.pencil")
                }
                Button {
                    document = SitesDocument(sites)
                    exporting = true
                } label: {
                    Label("Save private CSV", systemImage: "square.and.arrow.up")
                }
            } footer: {
                Text("The CSV contains all hostnames and goals, including filtered and check-only sites. Share it only with people you trust.")
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .contentMargins(.top, 12, for: .scrollContent)
        .disabled(loading)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if opposing {
                    Text("A goal opposes a saved check. Choose Check only or change the goal.")
                        .font(.footnote)
                } else if sites.goals == 0 && selectedPreset == nil {
                    Text("Choose Keep working or Keep blocked to include a site in the draft.")
                        .font(.footnote)
                }
                Button {
                    prepare()
                } label: {
                    HStack {
                        if loading { ProgressView().tint(.white) }
                        Text(loading ? "Preparing…" : selectedPreset == nil ? "Review all goals (\(sites.goals))" : "Review policy and goals")
                            .fontWeight(.semibold)
                    }
                    .frame(maxWidth: .infinity)
                }
                .accessibilityIdentifier("lab-review")
                .buttonStyle(.borderedProminent).controlSize(.large)
                .disabled((sites.goals == 0 && selectedPreset == nil) || opposing || loading)
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            .background(.regularMaterial)
        }
        .sheet(isPresented: $comparing) {
            SiteLabPolicies(policy: workspace.policy, catalog: workspace.catalog, sites: sites,
                            selection: $selectedPreset)
        }
        .fileExporter(isPresented: $exporting, document: document, contentType: .commaSeparatedText, defaultFilename: "aegis-private-sites") { result in
            document = nil
            if case .failure = result { error = "The site list could not be saved. Check available storage and try again." }
        }
        .alert("Couldn’t finish", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
        .navigationDestination(isPresented: Binding(get: { review != nil }, set: { if !$0 { review = nil } })) {
            if let review { SiteLabApproval(review: review, workspace: workspace, saved: saved) }
        }
    }

    private func prepare() {
        let original = workspace.policy
        let list = sites
        let preset = selectedPreset
        loading = true
        Task {
            defer { loading = false }
            do {
                review = try await Task.detached(priority: .userInitiated) {
                    try SiteListReview(policy: original, sites: list, preset: preset)
                }.value
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private func summary(_ results: [SiteList.Result]) -> some View {
        let conflicts = results.filter(\.conflict).count
        let different = results.filter(\.verdict.differs).count
        let browser = results.filter(\.verdict.browserBlocked).count
        let desktop = results.filter(\.verdict.desktopBlocked).count
        return VStack(alignment: .leading, spacing: 12) {
            Button {
                comparing = true
            } label: {
                HStack(spacing: 9) {
                    Text(selectedPreset.map { "Preview · " + $0.name } ?? "Draft · " + workspace.policy.label(in: workspace.catalog))
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: 6)
                    Label("Compare", systemImage: "arrow.left.arrow.right")
                        .font(.footnote.bold())
                        .padding(.horizontal, 12).padding(.vertical, 7)
                        .foregroundStyle(Color(hex: 0x10342d))
                        .background(Color.mintLeaf, in: Capsule())
                }
                .font(.subheadline.weight(.medium)).foregroundStyle(Color.mintLeaf)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityIdentifier("compare-presets")
            .accessibilityLabel("Compare presets")
            .accessibilityValue(selectedPreset?.name ?? workspace.policy.label(in: workspace.catalog))
            Text(sites.goals == 0 ? "\(results.count) sites checked" : "\(sites.goals - conflicts) of \(sites.goals) goals met")
                .font(.system(.title, design: .serif, weight: .medium))
            comparison("Safari & browser", blocks: browser, total: results.count)
            comparison("Desktop", blocks: desktop, total: results.count)
            if different > 0 {
                Label(different == 1 ? "Apps differ on 1 site" : "Apps differ on \(different) sites", systemImage: "arrow.triangle.branch")
                    .font(.footnote)
            }
        }
        .foregroundStyle(.white)
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Color(hex: 0x10342d), Color(hex: 0x285c43)], startPoint: .topLeading, endPoint: .bottomTrailing))
        .clipShape(RoundedRectangle(cornerRadius: 20))
    }

    private func comparison(_ name: String, blocks: Int, total: Int) -> some View {
        VStack(spacing: 5) {
            HStack {
                Text(name)
                Spacer()
                Text("\(blocks) blocked").monospacedDigit()
            }
            .font(.footnote.weight(.medium))
            GeometryReader { geo in
                Capsule().fill(Color.white.opacity(0.2))
                    .overlay(alignment: .leading) {
                        Capsule().fill(Color.mintLeaf).frame(width: geo.size.width * CGFloat(blocks) / CGFloat(total))
                    }
            }
            .frame(height: 5)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct SiteResultRow: View {
    let result: SiteList.Result
    let change: (SiteList.Goal) -> Void
    @State private var expanded = false
    @Environment(\.dynamicTypeSize) private var typeSize

    private var detail: String {
        let v = result.verdict
        if let allow = v.exception { return "Allowed by \(allow) in both previews." }
        let browser = v.inherited.map { $0 == v.host ? "Direct browser rule." : "Browser and Safari inherit a block from \($0)." } ?? "No matching browser rule."
        let desktop = v.desktopBlocked ? "Desktop includes this exact hostname." : "No exact desktop entry."
        return browser + " " + desktop
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Button {
                expanded.toggle()
            } label: {
                HStack {
                    Image(systemName: result.conflict || result.opposing ? "exclamationmark.triangle.fill" :
                          result.row.goal == .check ? "eye" : "checkmark.circle.fill")
                        .foregroundStyle(result.conflict || result.opposing ? Color.orange : Color.aegis)
                    Text(result.id).font(.subheadline.weight(.semibold))
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: 3)
                    Image(systemName: expanded ? "chevron.up" : "chevron.down")
                        .font(.caption.bold()).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle()).frame(minHeight: 34)
            }
            .buttonStyle(.borderless).tint(.primary)
            .accessibilityLabel(result.id)
            .accessibilityValue(result.conflict || result.opposing ? "Conflict" : result.row.goal == .check ? "Preview" : "Goal met")
            .accessibilityHint(expanded ? "Hide rule details" : "Show matching rules")
            let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 14))
            layout {
                outcome("Safari & browser", result.verdict.browserBlocked)
                outcome("Desktop", result.verdict.desktopBlocked)
            }
            if expanded { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            Menu {
                ForEach(SiteList.Goal.allCases, id: \.self) { goal in
                    Button {
                        change(goal)
                    } label: {
                        if goal == result.row.goal { Label(goal.title, systemImage: "checkmark") }
                        else { Text(goal.title) }
                    }
                }
            } label: {
                Label(result.row.goal.title, systemImage: "chevron.up.chevron.down")
                    .font(.footnote.bold()).frame(minHeight: 32)
            }
            .accessibilityLabel("Goal for \(result.id)")
            .accessibilityValue(result.row.goal.title)
            .buttonStyle(.borderless)
            if result.opposing {
                Text("Opposes a saved check.").font(.footnote.weight(.medium))
            } else if result.saved {
                Text("Already in your draft.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func outcome(_ label: String, _ blocked: Bool) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).foregroundStyle(.secondary)
            Text(blocked ? "Block" : "Allow").fontWeight(.semibold)
        }
        .font(.footnote)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
