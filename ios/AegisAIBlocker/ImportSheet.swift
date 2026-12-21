import SwiftUI

/// File imports and library restores deliberately use the same comparison.
struct ImportSheet: View {
    let review: ImportReview
    let catalog: Catalog
    var sourceName: String?
    let approve: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var confirmConflict = false

    private var before: Policy { review.original }
    private var after: Policy { review.proposed }
    private var hasConflicts: Bool {
        review.impact.browserConflicts > 0 || review.impact.desktopConflicts > 0
    }

    var body: some View {
        NavigationStack {
            List {
                overview
                changes
                preferences
                details
                Section {
                    if before == after {
                        Label("Your draft already matches.", systemImage: "checkmark.circle")
                    } else {
                        Button("Replace draft") {
                            if hasConflicts { confirmConflict = true } else { approve() }
                        }
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                    }
                } footer: {
                    Text("Undo restores your previous draft. Safari rules and other devices stay unchanged.")
                }
            }
            .navigationTitle("Review policy")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .confirmationDialog("Some site checks would fail.", isPresented: $confirmConflict, titleVisibility: .visible) {
                Button("Replace draft only", action: approve)
            } message: {
                Text("Resolve conflicts in Checks before using this policy in the affected app.")
            }
        }
    }

    private var overview: some View {
        Section {
            if let sourceName {
                Label(sourceName, systemImage: "bookmark.fill")
                    .font(.headline).foregroundStyle(Color.aegis)
            }
            Text(transition(before.label(in: catalog), after.label(in: catalog)))
                .font(.system(.title2, design: .serif, weight: .medium))
            Text("Replaces your preset, categories and exceptions. Your existing site checks carry over.")
                .font(.subheadline)
            Readiness(policy: after, impact: review.impact)
        }
    }

    private var changes: some View {
        Section {
            LabeledContent("Safari & browser", value: counts(review.added, review.removed))
            LabeledContent("Desktop", value: counts(review.desktopAdded, review.desktopRemoved))
            if review.sites.isEmpty {
                Text("No known sites change.").foregroundStyle(.secondary)
            } else {
                NavigationLink {
                    ChangedSites(sites: review.sites)
                } label: {
                    Label("Review \(review.sites.count) changed sites", systemImage: "arrow.left.arrow.right")
                        .foregroundStyle(Color.aegis)
                }
            }
        } header: {
            Text("Draft changes")
        } footer: {
            Text("Known hostnames and aliases only. Browser and Safari rules can affect unlisted subdomains. Desktop blocks exact entries.")
        }
    }

    private var preferences: some View {
        Section {
            DisclosureGroup("Categories and preferences") {
                ForEach(RuleStore.categories) { category in
                    let old = before.enabled.contains(category.id)
                    let new = after.enabled.contains(category.id)
                    LabeledContent(category.name, value: transition(old, new))
                }
                LabeledContent("Strict mode", value: transition(before.strictMode, after.strictMode))
                LabeledContent("Format", value: transition(before.exportFormat, after.exportFormat))
            }
            DisclosureGroup("Exceptions") {
                ForEach([EntryKind.allow, .block]) { kind in
                    let old = Set(before[keyPath: kind.key])
                    let new = Set(after[keyPath: kind.key])
                    let title = kind == .allow ? "allows" : "blocks"
                    names("New \(title)", new.subtracting(old).sorted())
                    names("Removed \(title)", old.subtracting(new).sorted())
                    names("Kept \(title)", old.intersection(new).sorted())
                }
            }
        }
    }

    private var details: some View {
        Section("Combined site checks") {
            if review.impact.checks.isEmpty {
                Text("No checks saved").foregroundStyle(.secondary)
            }
            ForEach(review.impact.checks) { check in
                VStack(alignment: .leading, spacing: 5) {
                    Text(check.kind.rawValue + " · " + check.result.host)
                    CheckSummary(check: check)
                }
            }
        }
    }

    private func counts(_ added: [String], _ removed: [String]) -> String {
        "\(added.count) blocked · \(removed.count) lifted"
    }

    private func transition(_ old: String, _ new: String) -> String {
        old == new ? new : "\(old) → \(new)"
    }

    private func transition(_ old: Bool, _ new: Bool) -> String {
        transition(old ? "On" : "Off", new ? "On" : "Off")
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

private struct ChangedSites: View {
    let sites: [SiteChange]
    @State private var query = ""
    @State private var scope: SiteChange.Scope = .all

    var body: some View {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let matching = sites.filter { $0.matches(scope: scope, query: term) }
        List {
            Picker("Show", selection: $scope) {
                ForEach(SiteChange.Scope.allCases) { item in Text(item.rawValue).tag(item) }
            }
            Section("\(matching.count) of \(sites.count) sites") {
                if matching.isEmpty { Text("No sites match these filters.").foregroundStyle(.secondary) }
                ForEach(matching) { site in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(site.id).font(.headline).textSelection(.enabled)
                        if let service = site.service { Text(service).font(.caption).foregroundStyle(.secondary) }
                        outcome("Safari & browser", site.before.browserBlocked, site.after.browserBlocked)
                        outcome("Desktop", site.before.desktopBlocked, site.after.desktopBlocked)
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find a site or service")
        .navigationTitle("Site changes")
    }

    private func outcome(_ name: String, _ old: Bool, _ new: Bool) -> some View {
        let value = old == new ? (old ? "Still blocked" : "Still allowed") :
            (new ? "Allow → Block" : "Block → Allow")
        return LabeledContent(name) {
            Text(value)
                .foregroundStyle(old == new ? Color.secondary : Color.aegis)
                .fontWeight(old == new ? .regular : .semibold)
        }
        .font(.subheadline)
    }
}
