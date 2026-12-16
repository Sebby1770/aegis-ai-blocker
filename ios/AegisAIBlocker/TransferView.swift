import SwiftUI
import UniformTypeIdentifiers

private struct PolicyDocument: FileDocument {
    static let readableContentTypes: [UTType] = [.json]
    let data: Data

    init(_ policy: Policy) throws { data = try PolicyFile(policy).encoded() }
    init(configuration: ReadConfiguration) throws {
        guard let bytes = configuration.file.regularFileContents, bytes.count <= PolicyFile.maxBytes
        else { throw PolicyError.invalid }
        data = bytes
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

struct TransferView: View {
    let workspace: PolicyWorkspace
    let onImport: () -> Void
    @State private var importing = false
    @State private var busy = false
    @State private var review: ImportReview?
    @State private var exporting = false
    @State private var document: PolicyDocument?
    @State private var status = ""

    private var impact: PolicyImpact { workspace.impact }
    private var filters: String {
        RuleStore.adguardExport(domains: impact.blocked.sorted(), allowed: Array(impact.allowed), disclaimer: workspace.catalog.disclaimer)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 14) {
                    Label("Aegis policy", systemImage: "doc.badge.gearshape").font(.headline)
                    Text("Open a JSON file from the dashboard or desktop app. Review changes before replacing your draft.")
                    Button {
                        status = ""
                        importing = true
                    } label: {
                        Label(busy ? "Reading policy…" : "Import policy", systemImage: "square.and.arrow.down")
                            .frame(maxWidth: .infinity)
                    }
                    .disabled(busy)
                    .buttonStyle(.borderedProminent)
                    Divider()
                    Text(workspace.policy.label(in: workspace.catalog)).font(.headline)
                    Readiness(policy: workspace.policy, impact: impact)
                    Button {
                        do {
                            document = try PolicyDocument(workspace.policy)
                            exporting = true
                        } catch { workspace.message = error.localizedDescription }
                    } label: {
                        Label("Save policy to Files", systemImage: "folder.badge.plus")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    Text("Your JSON includes private site checks and exceptions. Share the saved file only with people you trust. Saving a draft won’t install rules.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .panel()
                VStack(alignment: .leading, spacing: 14) {
                    Label("AdGuard filters", systemImage: "line.3.horizontal.decrease.circle").font(.headline)
                    Text("\(impact.blocked.count) blocks · \(impact.allowed.count) allow rules")
                    if impact.browserConflicts > 0 {
                        Text("Resolve browser conflicts before sharing filters.").foregroundStyle(.secondary)
                    } else {
                        Text("Import these rules in a compatible blocker and test your sites there. Allow rules require a compatible filter engine.")
                            .font(.subheadline).foregroundStyle(.secondary)
                        HStack {
                            Button {
                                UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: filters]],
                                    options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(300)])
                                status = "Copied rules to this device for five minutes."
                            } label: {
                                Label("Copy", systemImage: "doc.on.doc")
                            }
                            ShareLink(item: filters) {
                                Label("Share", systemImage: "square.and.arrow.up")
                            }
                        }
                        .buttonStyle(.bordered)
                        Text("Filter lists include your exceptions. Site checks stay out of the list.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .panel()
                if !status.isEmpty { Text(status).foregroundStyle(Color.aegis).font(.subheadline.bold()) }
                Text("Rule pack \(RuleStore.version)").font(.footnote).foregroundStyle(.secondary)
            }
            .controlSize(.large)
            .padding(18)
        }
        .onChange(of: workspace.policy) { status = "" }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): read(url)
            case .failure: workspace.message = "The selected file could not be opened."
            }
        }
        .fileExporter(isPresented: $exporting, document: document, contentType: .json, defaultFilename: "aegis-policy") { result in
            document = nil
            switch result {
            case .success: status = "Policy saved to Files."
            case .failure: workspace.message = "The policy could not be saved. Check available storage."
            }
        }
        .sheet(item: $review) { preview in
            ImportSheet(review: preview, catalog: workspace.catalog) {
                review = nil
                guard workspace.policy == preview.original else {
                    workspace.message = "The draft changed. Open the file again to review the latest differences."
                    return
                }
                workspace.edit { $0 = preview.proposed }
                if workspace.policy == preview.proposed { onImport() }
            }
        }
    }

    private func read(_ url: URL) {
        let catalog = workspace.catalog
        let original = workspace.policy
        busy = true
        Task {
            defer { busy = false }
            do {
                let proposal = try await Task.detached(priority: .userInitiated) {
                    let accessed = url.startAccessingSecurityScopedResource()
                    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                    let policy = try PolicyFile.readFile(at: url, catalog: catalog)
                    return try ImportReview(replacing: original, with: policy)
                }.value
                review = proposal
            } catch let error as PolicyError {
                workspace.message = error.localizedDescription
            } catch {
                workspace.message = "Could not read this file. Save it locally in Files and try again."
            }
        }
    }
}

private struct Readiness: View {
    let policy: Policy
    let impact: PolicyImpact

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(impact.checks.count) site checks").font(.subheadline.bold())
            Text("Browser conflicts · \(impact.browserConflicts)")
            Text("Desktop conflicts · \(impact.desktopConflicts)")
            if policy.largestList > 500 {
                Text("The browser extension accepts up to 500 names per list. Shorten the lists before importing.")
            }
            if impact.desktop.count > 2000 {
                Text("Desktop accepts up to 2,000 entries, including www aliases.")
            }
            if impact.browserConflicts + impact.desktopConflicts > 0 {
                Text("Review conflicts in Checks before applying in the affected app.")
            }
        }
        .font(.subheadline)
        .foregroundStyle(.secondary)
    }
}

private struct ImportSheet: View {
    let review: ImportReview
    let catalog: Catalog
    let approve: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(review.proposed.label(in: catalog)).font(.title3.bold())
                    Text("This replaces your categories, preset and exceptions. Existing site checks stay in the draft. Installed rules remain unchanged.")
                    Readiness(policy: review.proposed, impact: review.impact)
                }
                Section("New settings") {
                    ForEach(RuleStore.categories) { category in
                        LabeledContent(category.name, value: review.proposed.enabled.contains(category.id) ? "On" : "Off")
                    }
                    LabeledContent("Strict mode", value: review.proposed.strictMode ? "On" : "Off")
                }
                Section("Browser changes for known sites") {
                    names("New blocks", review.added)
                    names("Blocks lifted", review.removed)
                    Text("A browser rule also covers subdomains.").font(.footnote).foregroundStyle(.secondary)
                }
                Section("Desktop entries") {
                    names("Added", review.desktopAdded)
                    names("Removed", review.desktopRemoved)
                }
                Section("Exceptions") {
                    names("Allow", review.proposed.allowDomains)
                    names("Block", review.proposed.blockDomains)
                    names("Removed allows", review.original.allowDomains.filter { !review.impact.allowed.contains($0) })
                    let blocks = Set(review.proposed.blockDomains)
                    names("Removed blocks", review.original.blockDomains.filter { !blocks.contains($0) })
                }
                Section("Combined site checks") {
                    ForEach(review.impact.checks) { check in
                        VStack(alignment: .leading, spacing: 5) {
                            Text(check.kind.rawValue + " · " + check.result.host)
                            CheckSummary(check: check)
                        }
                    }
                }
                Button("Replace draft", action: approve)
                    .font(.headline)
                    .frame(maxWidth: .infinity)
            }
            .navigationTitle("Review policy")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }

    @ViewBuilder
    private func names(_ title: String, _ entries: [String]) -> some View {
        if entries.isEmpty {
            LabeledContent(title, value: "None")
        } else {
            DisclosureGroup(title + " · \(entries.count)") {
                ForEach(entries, id: \.self) { Text($0).font(.subheadline) }
            }
        }
    }
}
