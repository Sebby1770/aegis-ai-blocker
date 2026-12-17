import SwiftUI

/// Settings controls the extension. Aegis only sends an approved list to Safari.
/// Neither an enabled extension nor a successful reload is a network test.
struct SafariView: View {
    let controller: SafariController
    let workspace: PolicyWorkspace?
    var showChecks: (() -> Void)?

    @State private var review: SafariReview?
    @State private var confirmClear = false

    private var saved: SafariRules { controller.snapshot?.rules ?? .off }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                status
                if let workspace, !workspace.needsReset {
                    draft(workspace)
                }
                instructions
                if controller.configured {
                    clearRules
                }
            }
            .padding(18)
            .controlSize(.large)
        }
        .refreshable { await controller.refresh() }
        .sheet(item: $review) { current in
            SafariReviewSheet(review: current, canApply: controller.enabled == true && !controller.busy) {
                review = nil
                if let workspace { Task { await controller.apply(current, to: workspace) } }
            }
        }
        .confirmationDialog("Clear all Aegis rules for Safari?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Clear Safari rules", role: .destructive) {
                Task { await controller.clear() }
            }
        } message: {
            Text("The extension will have no sites to block. Your draft and exported files stay unchanged.")
        }
    }

    private var status: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Safari content blocker", systemImage: "safari").font(.headline)
                Spacer()
                if controller.busy { ProgressView() }
            }
            Text(controller.status)
                .font(.system(.title2, design: .serif, weight: .medium))
            LabeledContent("In Settings", value: controller.enabled.map { $0 ? "Enabled" : "Disabled" } ?? "Unknown")
            if let snapshot = controller.snapshot {
                LabeledContent("Shared blocks", value: saved.blocks.count.formatted())
                LabeledContent("Shared exceptions", value: saved.allows.count.formatted())
                if let date = snapshot.confirmedAt {
                    LabeledContent("Reload accepted", value: date.formatted(date: .abbreviated, time: .shortened))
                } else {
                    Text("Safari may still use earlier rules. It can load the shared list when enabled. Retry or clear the list.")
                        .font(.subheadline)
                }
                if !saved.blocks.isEmpty {
                    NavigationLink("Inspect shared rules") {
                        List {
                            section("Block", saved.blocks)
                            section("Allow", saved.allows)
                        }
                        .navigationTitle("Shared with Safari")
                        .navigationBarTitleDisplayMode(.inline)
                    }
                }
            }
            if let error = controller.failure, error != .disabled {
                Label(error.localizedDescription, systemImage: "exclamationmark.triangle")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            if controller.configured {
                Button {
                    Task { await controller.refresh() }
                } label: {
                    Label("Refresh status", systemImage: "arrow.clockwise")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .disabled(controller.busy)
            }
            Text("Safari reports the switch and reload result. It doesn’t reveal which sites you visit or whether a specific request was blocked.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .panel()
    }

    @ViewBuilder
    private func section(_ title: String, _ names: [String]) -> some View {
        if !names.isEmpty {
            Section(title) {
                ForEach(names, id: \.self) { Text($0) }
            }
        }
    }

    private func draft(_ workspace: PolicyWorkspace) -> some View {
        let impact = workspace.impact
        let matches = SafariRules(impact: impact) == saved
        return VStack(alignment: .leading, spacing: 12) {
            Label("Current draft", systemImage: "doc.text.magnifyingglass").font(.headline)
            Text(workspace.policy.label(in: workspace.catalog))
                .font(.title3.bold())
            if impact.browserConflicts > 0 {
                Text("\(impact.browserConflicts) browser conflicts. Resolve them before applying.")
                if let showChecks {
                    Button("Review site checks", action: showChecks)
                        .buttonStyle(.bordered)
                }
            } else if impact.blocked.isEmpty {
                Text("This draft has no blocks. Choose categories on Policy or clear the shared list below if you have one.")
            } else {
                Text(matches ? "Matches the shared list." : "\(impact.blocked.count) proposed block rules. Changes wait for your approval.")
                    .font(.subheadline).foregroundStyle(.secondary)
                Button {
                    do {
                        review = try SafariReview(workspaceDraft: workspace.policy, baseline: controller.snapshot)
                    } catch { workspace.message = error.localizedDescription }
                } label: {
                    Label("Review changes", systemImage: "list.bullet.rectangle")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(controller.busy || controller.failure == .storage)
            }
        }
        .panel()
    }

    private var instructions: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("Use Aegis in Safari", systemImage: "slider.horizontal.3").font(.headline)
            Text("1. In Settings, find Safari, open Extensions and enable Aegis.")
            Text("2. Return here, refresh the status and review the proposed rules.")
            Text("3. After applying, reload a page in Safari to test it. Ensure content blockers are allowed for that site.")
            Divider()
            Text("Covers HTTP and HTTPS requests in Safari. Other apps and browsers are unaffected. You can disable Aegis in Safari settings at any time.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .font(.subheadline)
        .panel()
    }

    private var clearRules: some View {
        Button(role: .destructive) { confirmClear = true } label: {
            Label("Clear Safari rules", systemImage: "trash").frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        .disabled(controller.busy)
    }
}

private struct SafariReviewSheet: View {
    let review: SafariReview
    let canApply: Bool
    let apply: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("\(review.proposed.blocks.count) blocks · \(review.proposed.allows.count) exceptions")
                        .font(.headline)
                    Text("Each rule covers the site and its subdomains. Allow exceptions override Aegis blocks. Other content blockers can still block those sites.")
                    Text("Only effective rules go to the extension. Your private checks stay in the app.")
                }
                Section("Changes from the shared list") {
                    if review.baseline?.pending == true {
                        Text("The previous reload is unconfirmed. Safari may still be using an older list.")
                    }
                    changes("Added blocks", review.added)
                    changes("Removed blocks", review.removed)
                    changes("New allow exceptions", review.addedExceptions)
                    changes("Removed allow exceptions", review.removedExceptions)
                }
                Section("Complete list") {
                    changes("Block", review.proposed.blocks)
                    changes("Allow", review.proposed.allows)
                }
                Section("Local checks") {
                    changes("Keep working", review.draft.mustWork)
                    changes("Keep blocked", review.draft.mustBlock)
                    Text("Predictions for this draft. Verify important sites in Safari after applying.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    if canApply {
                        Button("Apply to Safari", action: apply)
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                    } else {
                        Text("Applying requires a provisioned build and an enabled Safari extension. Refresh the status before trying again.")
                    }
                }
            }
            .navigationTitle("Review Safari rules")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }

    @ViewBuilder
    private func changes(_ title: String, _ names: [String]) -> some View {
        if names.isEmpty {
            LabeledContent(title, value: "None")
        } else {
            DisclosureGroup(title + " · \(names.count)") {
                ForEach(names, id: \.self) { Text($0).font(.subheadline) }
            }
        }
    }
}
