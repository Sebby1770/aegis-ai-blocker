import SwiftUI

struct SiteLabPolicies: View {
    let policy: Policy
    let catalog: Catalog
    let sites: SiteList
    @Binding var selection: Catalog.Preset?
    @State private var options = [SiteListComparison]()
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if options.isEmpty {
                    ProgressView("Comparing policies…")
                } else {
                    Section {
                        if let current = options.first { option(current) }
                    } header: {
                        Text("Your draft")
                    } footer: {
                        Text("Choose a policy to preview it against the same list. Your current exceptions and saved checks carry over.")
                    }
                    Section {
                        ForEach(options.dropFirst()) { option($0) }
                    } header: {
                        Text("Other presets")
                    } footer: {
                        Text("Scores count goals met in both previews before fixes. A goal can still oppose a saved check. Only approval changes the draft.")
                    }
                }
            }
            .navigationTitle("Compare policies")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
            .task {
                let original = policy
                let source = sites
                let pack = catalog
                let scores = await Task.detached(priority: .userInitiated) {
                    SiteListComparison.options(policy: original, catalog: pack, sites: source)
                }.value
                if !Task.isCancelled { options = scores }
            }
        }
        .tint(.aegis)
    }

    private func option(_ item: SiteListComparison) -> some View {
        let selected = selection?.id == item.preset?.id
        return Button {
            selection = item.preset
            dismiss()
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(item.preset?.name ?? policy.label(in: catalog)).font(.headline)
                    Spacer(minLength: 4)
                    if selected {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.aegis)
                    }
                }
                if sites.goals != 0 {
                    Text("\(item.achieved) of \(sites.goals) goals met")
                        .foregroundStyle(Color.aegis)
                        .font(.subheadline.weight(.medium))
                    ProgressView(value: Double(item.achieved), total: Double(sites.goals))
                        .tint(.aegis)
                        .accessibilityHidden(true)
                }
                Text("Blocked · Safari & browser \(item.browserBlocks) · Desktop \(item.desktopBlocks)")
                    .font(.footnote).foregroundStyle(.secondary)
                if item.differences != 0 {
                    Text(item.differences == 1 ? "Apps differ on 1 site" : "Apps differ on \(item.differences) sites")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if item.savedConflicts > 0 {
                    Label("Saved checks in conflict · \(item.savedConflicts)", systemImage: "exclamationmark.triangle")
                        .font(.footnote.weight(.semibold))
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.vertical, 5)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("preview-" + item.id)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
