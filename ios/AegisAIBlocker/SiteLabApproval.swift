import SwiftUI

struct SiteLabApproval: View {
    let review: SiteListReview
    let workspace: PolicyWorkspace
    let saved: () -> Void
    @State private var useFixes = false
    @State private var confirm = false
    @State private var error: String?

    private var selection: ImportReview {
        useFixes ? (review.withFixes ?? review.checks) : review.checks
    }
    private var conflicts: [PolicyImpact.Check] {
        selection.impact.checks.filter { $0.browserConflict || $0.desktopConflict }
    }
    private var switched: Bool { selection.original.activePolicyId != selection.proposed.activePolicyId }
    private var saveLabel: String {
        if switched { return useFixes ? "Save policy and fixes" : "Save selected policy" }
        return useFixes ? "Save checks and fixes" : "Save checks only"
    }
    private var changed: Bool { selection.original != selection.proposed }
    private var stale: Bool { selection.original != workspace.policy || workspace.needsReset }

    var body: some View {
        List {
            Section {
                Label(review.newChecks.count == 1 ? "1 new site check" : "\(review.newChecks.count) new site checks",
                      systemImage: "checklist")
                    .font(.headline).foregroundStyle(Color.aegis)
                Text("Your saved checks and exceptions stay in place. Check-only entries are left out.")
                    .font(.subheadline)
                if !review.newChecks.isEmpty {
                    DisclosureGroup("Review new checks") {
                        ForEach(review.newChecks) { check in
                            LabeledContent(check.kind.rawValue, value: check.id).font(.subheadline)
                        }
                    }
                }
            }
            if switched {
                Section {
                    Text(selection.original.label(in: workspace.catalog) + " → " + selection.proposed.label(in: workspace.catalog))
                        .font(.system(.title3, design: .serif, weight: .medium))
                    DisclosureGroup("Review categories") {
                        ForEach(RuleStore.categories) { category in
                            LabeledContent(category.name, value: selection.proposed.enabled.contains(category.id) ? "On" : "Off")
                        }
                        LabeledContent("Strict mode", value: selection.proposed.strictMode ? "On" : "Off")
                    }
                    changes
                } header: {
                    Text("Switch preset")
                } footer: {
                    Text("Saving replaces categories and strict mode. Browser rules can also affect unlisted subdomains.")
                }
            }
            if review.withFixes != nil {
                Section {
                    Toggle(isOn: $useFixes) {
                        Text("Include suggested fixes").font(.headline)
                    }
                    additions(review.newAllows, label: "Allow", icon: "checkmark.circle")
                    additions(review.newBlocks, label: "Block", icon: "minus.circle")
                    if useFixes && !switched { changes }
                } header: {
                    Text("Optional exceptions")
                } footer: {
                    Text(useFixes
                         ? "These rules can affect unlisted subdomains in Safari and browser. Desktop uses exact entries and www aliases. Allowing a parent can lift blocks on its children."
                         : "Turn on fixes to preview the extra changes before saving.")
                }
            }
            Section {
                if conflicts.isEmpty {
                    Label("All saved goals match both previews.", systemImage: "checkmark.seal.fill")
                        .foregroundStyle(Color.aegis)
                } else {
                    DisclosureGroup("Unresolved checks (\(conflicts.count))") {
                        ForEach(conflicts) { check in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(check.id)
                                CheckSummary(check: check)
                            }
                        }
                    }
                    if let reason = review.reason { Text(reason).font(.footnote).foregroundStyle(.secondary) }
                }
                if selection.proposed.largestList > 500 || selection.impact.desktop.count > 2000 {
                    Readiness(policy: selection.proposed, impact: selection.impact)
                }
            } header: {
                Text("Result for the whole draft")
            } footer: {
                Text("Saving updates this draft only. Safari always needs a separate review and approval.")
            }
        }
        .contentMargins(.top, 12, for: .scrollContent)
        .navigationTitle("Review changes")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 9) {
                if stale {
                    Text("The draft changed. Return to the list and review again.")
                } else if !changed {
                    Text("No new changes selected.").foregroundStyle(.secondary)
                } else {
                    Button {
                        if conflicts.isEmpty { save() } else { confirm = true }
                    } label: {
                        Text(saveLabel)
                            .fontWeight(.semibold).frame(maxWidth: .infinity)
                    }
                    .accessibilityIdentifier("lab-save")
                    .buttonStyle(.borderedProminent).controlSize(.large)
                    Text("Undo restores the previous draft.").font(.footnote).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 20).padding(.vertical, 10)
            .background(.regularMaterial)
        }
        .confirmationDialog("Some checks would fail.", isPresented: $confirm, titleVisibility: .visible) {
            Button(saveLabel, action: save)
        } message: {
            Text("Review the conflicts in Checks before using this policy in the affected app.")
        }
        .alert("Couldn’t save this draft", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }

    @ViewBuilder private var changes: some View {
        if !selection.sites.isEmpty {
            NavigationLink {
                ChangedSites(sites: selection.sites)
            } label: {
                Label("Review \(selection.sites.count) changed sites", systemImage: "arrow.left.arrow.right")
            }
        } else {
            Text("No known sites change.").foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func additions(_ entries: [String], label: String, icon: String) -> some View {
        if entries.count > 4 {
            DisclosureGroup("\(label) · \(entries.count)") {
                ForEach(entries, id: \.self) { name in Text(name).font(.subheadline) }
            }
        } else {
            ForEach(entries, id: \.self) { name in
                Label("\(label) \(name)", systemImage: icon).font(.subheadline)
            }
        }
    }

    private func save() {
        guard workspace.replace(selection) else {
            error = workspace.message ?? "Review the latest draft and try again."
            workspace.message = nil
            return
        }
        saved()
    }
}
