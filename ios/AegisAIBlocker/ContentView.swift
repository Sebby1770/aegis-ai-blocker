import SwiftUI

private enum Tab { case policy, checks, safari, library, transfer }

struct ContentView: View {
    let workspace: PolicyWorkspace
    let safari: SafariController
    let library: PolicyLibrary
    @State private var tab: Tab = .policy
    @State private var showReset = false
    @State private var showRecovery = false

    var body: some View {
        Group {
            if workspace.needsReset {
                ContentUnavailableView {
                    Label("Draft unavailable", systemImage: "lock.doc")
                } description: {
                    Text("Your saved draft was left untouched. Unlock this device and reopen Aegis. If the problem persists, you can erase the draft.")
                } actions: {
                    Button("Manage Safari rules") { showRecovery = true }
                    Button("Erase draft", role: .destructive) { showReset = true }
                }
                .sheet(isPresented: $showRecovery) {
                    NavigationStack {
                        SafariView(controller: safari, workspace: nil)
                            .navigationTitle("Safari")
                            .toolbar { Button("Done") { showRecovery = false } }
                    }
                    .tint(.aegis)
                }
            } else {
                TabView(selection: $tab) {
                    page("Aegis") {
                        PolicyView(workspace: workspace, safari: safari,
                                   showChecks: { tab = .checks }, showSafari: { tab = .safari })
                    }
                        .tabItem { Label("Policy", systemImage: "shield") }.tag(Tab.policy)
                    page("Site checks") { SiteChecks(workspace: workspace) }
                        .tabItem { Label("Checks", systemImage: "checklist") }.tag(Tab.checks)
                    page("Safari") {
                        SafariView(controller: safari, workspace: workspace) { tab = .checks }
                    }
                    .tabItem { Label("Safari", systemImage: "safari") }.tag(Tab.safari)
                    page("Library") {
                        LibraryView(workspace: workspace, library: library) { tab = .policy }
                    }
                    .tabItem { Label("Library", systemImage: "books.vertical") }.tag(Tab.library)
                    page("Transfer") { TransferView(workspace: workspace) { tab = .policy } }
                        .tabItem { Label("Transfer", systemImage: "arrow.left.arrow.right") }.tag(Tab.transfer)
                }
                .tint(.aegis)
            }
        }
        .alert("Couldn’t finish that change", isPresented: Binding(
            get: { workspace.message != nil },
            set: { if !$0 { workspace.message = nil } }
        )) {
            Button("OK") { workspace.message = nil }
        } message: { Text(workspace.message ?? "") }
        .confirmationDialog("Erase this draft and its edit history?", isPresented: $showReset, titleVisibility: .visible) {
            Button("Erase draft", role: .destructive) { workspace.clear() }
        } message: {
            Text("Copies in Library, Safari rules and exported files stay in place. To remove the shared list, select Clear Safari rules on the Safari tab.")
        }
    }

    private func page<Contents: View>(_ title: String, @ViewBuilder content: () -> Contents) -> some View {
        NavigationStack {
            content()
                .frame(maxWidth: 740)
                .frame(maxWidth: .infinity)
                .background(Color(uiColor: .systemGroupedBackground))
                .navigationTitle(title)
                .toolbar {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button("Undo edit", systemImage: "arrow.uturn.backward") { workspace.undo() }
                            .disabled(workspace.undoStack.isEmpty)
                        Button("Redo edit", systemImage: "arrow.uturn.forward") { workspace.redo() }
                            .disabled(workspace.redoStack.isEmpty)
                        Menu {
                            Button("Saved policies", systemImage: "books.vertical") { tab = .library }
                            Button("Erase draft", systemImage: "trash", role: .destructive) { showReset = true }
                        } label: {
                            Label("Draft options", systemImage: "ellipsis")
                        }
                    }
                }
        }
    }
}

private struct PolicyView: View {
    let workspace: PolicyWorkspace
    let safari: SafariController
    let showChecks: () -> Void
    let showSafari: () -> Void
    @State private var lab = false
    @State private var savedPolicy: Policy?
    private var policy: Policy { workspace.policy }
    private var impact: PolicyImpact { workspace.impact }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                hero
                if savedPolicy == policy {
                    Label("Draft saved. Safari rules are unchanged.", systemImage: "checkmark.circle.fill")
                        .font(.subheadline).foregroundStyle(Color.aegis)
                }
                SpacesLink(workspace: workspace) { savedPolicy = workspace.policy }
                Button(action: showSafari) {
                    HStack(spacing: 14) {
                        Image(systemName: "safari").font(.title2).foregroundStyle(Color.aegis)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Safari protection").font(.headline)
                            Text(safari.status).font(.subheadline).foregroundStyle(.secondary)
                            if let saved = safari.snapshot, !saved.pending, saved.rules != SafariRules(impact: impact) {
                                Text("Your draft differs from the shared list.").font(.footnote)
                            }
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(.secondary).font(.caption.bold())
                    }
                    .multilineTextAlignment(.leading)
                    .panel()
                }
                .buttonStyle(.plain)
                Button(action: showChecks) {
                    HStack(spacing: 14) {
                        let conflicts = impact.checks.filter { $0.browserConflict || $0.desktopConflict }.count
                        Image(systemName: conflicts > 0 ? "exclamationmark.triangle.fill" : "magnifyingglass")
                            .font(.title3).foregroundStyle(conflicts > 0 ? Color.orange : .aegis)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(conflicts > 0 ? "Review site conflicts" : "Compare a website").font(.headline)
                            Text(conflicts > 0 ? "\(conflicts) of \(impact.checks.count) checks need review." : "See what would happen in each app.")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(.secondary).font(.caption.bold())
                    }
                    .multilineTextAlignment(.leading)
                    .panel()
                }
                .buttonStyle(.plain)
                categories
                Text("Rule pack \(RuleStore.version)  ·  Saved on this device")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
        }
        .onChange(of: policy) {
            if savedPolicy != policy { savedPolicy = nil }
        }
        .sheet(isPresented: $lab) {
            SiteLabSheet(workspace: workspace) { savedPolicy = workspace.policy }
        }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("CURRENT DRAFT", systemImage: "shield.lefthalf.filled")
                .font(.caption.weight(.bold)).tracking(1.4).foregroundStyle(Color.mintLeaf)
            Menu {
                ForEach(workspace.catalog.policies) { preset in
                    Button { workspace.edit { $0.choose(preset) } } label: {
                        if preset.id == policy.activePolicyId {
                            Label(preset.name, systemImage: "checkmark")
                        } else {
                            Text(preset.name)
                        }
                    }
                }
                Button("All categories") {
                    workspace.edit {
                        $0.enabledCategories = Policy().enabledCategories
                        $0.activePolicyId = "custom"
                        $0.strictMode = false
                    }
                }
            } label: {
                HStack {
                    Text(policy.label(in: workspace.catalog))
                        .font(.system(.largeTitle, design: .serif, weight: .medium))
                        .multilineTextAlignment(.leading)
                    Spacer()
                    Image(systemName: "chevron.down.circle.fill")
                        .font(.title2).foregroundStyle(Color.mintLeaf)
                }
                .contentShape(Rectangle())
            }
            .accessibilityHint("Choose a preset and keep your exceptions and site checks")
            Text("Tap the policy name to change presets. Check your sites before applying rules in Safari.")
                .font(.subheadline)
            Divider().overlay(.white.opacity(0.3))
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 18) { metrics }.fixedSize(horizontal: true, vertical: false)
                VStack(alignment: .leading, spacing: 12) { metrics }
            }
            Button {
                lab = true
            } label: {
                HStack {
                    Label("Check a list in Policy Lab", systemImage: "list.bullet.rectangle")
                    Spacer()
                    Image(systemName: "arrow.right")
                }
                .font(.subheadline.bold())
                .foregroundStyle(Color(hex: 0x113a29))
                .padding(14)
                .background(Color.mintLeaf, in: RoundedRectangle(cornerRadius: 13))
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("open-policy-lab")
            .accessibilityHint("Paste sites, open a file or try a sample without changing the draft")
        }
        .foregroundStyle(.white)
        .padding(22)
        .background {
            ZStack(alignment: .topTrailing) {
                LinearGradient(colors: [Color(hex: 0x12352f), Color(hex: 0x2d6448)], startPoint: .topLeading, endPoint: .bottomTrailing)
                ForEach(0..<8) { i in
                    Circle().stroke(Color.mintLeaf.opacity(0.09), lineWidth: 1)
                        .frame(width: CGFloat(120 + i * 22)).offset(x: CGFloat(35 + i * 11), y: CGFloat(-38 - i * 11))
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
    }

    @ViewBuilder private var metrics: some View {
        metric("Browser rules", impact.blocked.count)
        metric("Desktop entries", impact.desktop.count)
        metric("Checks", impact.checks.count)
    }

    private func metric(_ label: String, _ count: Int) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(count.formatted()).font(.title2.weight(.semibold)).monospacedDigit()
                .foregroundStyle(Color.mintLeaf)
            Text(label).font(.caption)
        }
        .accessibilityElement(children: .combine)
    }

    private var categories: some View {
        VStack(alignment: .leading, spacing: 15) {
            Text("Blocked categories").font(.headline)
            ForEach(RuleStore.categories) { category in
                Toggle(isOn: Binding(
                    get: { policy.enabledCategories[category.id] == true },
                    set: { value in workspace.edit {
                        $0.enabledCategories[category.id] = value
                        $0.activePolicyId = "custom"
                    }}
                )) {
                    HStack(spacing: 10) {
                        Image(systemName: category.symbol).foregroundStyle(Color(hex: category.colorHex))
                            .frame(width: 30, height: 30)
                            .background(Color(hex: category.colorHex).opacity(0.12), in: RoundedRectangle(cornerRadius: 9))
                        Text(category.name)
                    }
                }
            }
            Divider()
            Toggle("Include strict-only services", isOn: Binding(
                get: { policy.strictMode },
                set: { value in workspace.edit {
                    $0.strictMode = value
                    $0.activePolicyId = "custom"
                }}
            ))
            Text("Strict mode also includes shared tools in the selected categories. Check work sites before applying.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .panel()
    }
}

extension Policy {
    func label(in catalog: Catalog) -> String {
        catalog.preset(activePolicyId)?.name ?? (enabled == Self.categoryIDs && !strictMode ? "All categories" : "Custom policy")
    }
}

extension View {
    func panel() -> some View {
        padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }
}

extension Color {
    static let aegis = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.61, green: 0.91, blue: 0.68, alpha: 1)
            : UIColor(red: 0.1, green: 0.36, blue: 0.26, alpha: 1)
    })
    static let mintLeaf = Color(hex: 0xd3f5b9)

    init(hex: UInt) {
        self.init(red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }
}
