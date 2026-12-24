import SwiftUI

struct SiteChecks: View {
    @Bindable var workspace: PolicyWorkspace
    @State private var selected: EntryKind = .mustWork
    @FocusState private var typing: Bool
    @State private var lab = false
    @State private var saved = false

    private var host: String { RuleStore.normalizedDomain(workspace.query) }
    private var entries: [String] { workspace.policy[keyPath: selected.key] }

    var body: some View {
        ScrollViewReader { scrolling in
            content(scrolling)
        }
        .onChange(of: workspace.policy) { saved = false }
        .sheet(isPresented: $lab) {
            SiteLabSheet(workspace: workspace) { saved = true }
        }
    }

    private func inspect(_ site: String, _ scrolling: ScrollViewProxy) {
        typing = false
        workspace.query = site
        scrolling.scrollTo("tester", anchor: .top)
    }

    private func content(_ scrolling: ScrollViewProxy) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 14) {
                    Label("Test a website", systemImage: "magnifyingglass").font(.headline)
                    HStack {
                        TextField("Website or URL", text: $workspace.query)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($typing)
                            .submitLabel(.done)
                        if !workspace.query.isEmpty {
                            Button("Clear", systemImage: "xmark.circle.fill") { workspace.query = "" }
                                .labelStyle(.iconOnly).foregroundStyle(.secondary)
                        }
                    }
                    .padding(12)
                    .background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12))
                    if !host.isEmpty {
                        let result = workspace.impact.preview(host)
                        verdict("Browser & Safari", blocked: result.browserBlocked, detail: browserReason(result))
                        verdict("Desktop", blocked: result.desktopBlocked, detail: desktopReason(result))
                        if result.differs {
                            Label("Browser blocks extend to subdomains. Desktop uses exact entries and www aliases.", systemImage: "arrow.triangle.branch")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    } else {
                        Text(workspace.query.isEmpty ? "Enter a website to compare both apps." : "Enter a valid website without credentials.")
                            .foregroundStyle(.secondary)
                    }
                    Text("Local preview only. No site is contacted. Pauses, schedules and other filters can change the outcome.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .panel()
                .id("tester")
                Button {
                    typing = false
                    lab = true
                } label: {
                    Label("Check a list in Policy Lab", systemImage: "list.bullet.rectangle")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                if saved {
                    Label("Draft saved. Use Undo to restore it.", systemImage: "checkmark.circle")
                        .font(.subheadline).foregroundStyle(Color.aegis)
                }
                let conflicts = workspace.impact.checks.filter { $0.browserConflict || $0.desktopConflict }
                if !conflicts.isEmpty {
                    Menu {
                        ForEach(conflicts) { check in
                            Button(check.kind.rawValue + " · " + check.result.host) {
                                selected = check.kind
                                inspect(check.result.host, scrolling)
                            }
                        }
                    } label: {
                        Label("Review conflicts (\(conflicts.count))", systemImage: "exclamationmark.triangle")
                            .font(.subheadline.bold())
                            .frame(maxWidth: .infinity)
                            .padding(12)
                            .background(Color.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: 12))
                    }
                }
                VStack(alignment: .leading, spacing: 12) {
                    Text("Add to your draft").font(.headline)
                    Picker("List", selection: $selected) {
                        ForEach(EntryKind.allCases) { kind in
                            Text("\(kind.rawValue)  ·  \(workspace.policy[keyPath: kind.key].count)").tag(kind)
                        }
                    }
                    .pickerStyle(.menu)
                    .labelsHidden()
                    Text(selected.isCheck
                         ? "Checks record what you expect. They leave the rules unchanged."
                         : "Exceptions affect this name and browser subdomains. Allow wins over block. Desktop blocks also include www.")
                        .font(.footnote).foregroundStyle(.secondary)
                    if !selected.isCheck && host.hasPrefix("www.") {
                        Text("Enter the parent name without www to approve a broader exception.")
                            .font(.footnote).foregroundStyle(.orange)
                    }
                    Button {
                        typing = false
                        workspace.query = host
                        workspace.edit { try $0.add(selected, input: host) }
                    } label: {
                        Label(entries.contains(host) ? "Already listed" : "Add " + host, systemImage: entries.contains(host) ? "checkmark" : "plus")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(host.isEmpty || entries.contains(host) || (!selected.isCheck && host.hasPrefix("www.")))
                }
                .panel()
                Text("\(selected.rawValue) · \(entries.count)").font(.headline).padding(.top, 6)
                if entries.isEmpty {
                    Text("No sites on this list.").foregroundStyle(.secondary)
                }
                ForEach(entries, id: \.self) { site in
                    HStack {
                        Button {
                            inspect(site, scrolling)
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(site).font(.subheadline.bold())
                                if selected.isCheck {
                                    CheckSummary(check: .init(kind: selected, result: workspace.impact.preview(site)))
                                } else if selected == .block && workspace.impact.preview(site).exception != nil {
                                    Text("An allow exception overrides this block.").font(.footnote)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                        Spacer()
                        Button {
                            workspace.edit { $0[keyPath: selected.key].removeAll { $0 == site } }
                        } label: {
                            Image(systemName: "minus.circle").frame(width: 44, height: 44)
                        }
                        .accessibilityLabel("Remove \(site) from \(selected.rawValue)")
                    }
                    .panel()
                }
            }
            .padding(18)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private func verdict(_ app: String, blocked: Bool, detail: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Label(app + (blocked ? " would block" : " would allow"), systemImage: blocked ? "shield.fill" : "checkmark.circle")
                .font(.subheadline.bold()).foregroundStyle(blocked ? Color.aegis : .primary)
            Text(detail).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func browserReason(_ result: PolicyImpact.Verdict) -> String {
        if let exception = result.exception { return "Allowed by \(exception)" }
        if let match = result.inherited { return (result.host == match ? "Direct match · " : "Inherited from ") + match }
        return "No matching browser rule."
    }

    private func desktopReason(_ result: PolicyImpact.Verdict) -> String {
        if let exception = result.exception { return "Allowed by \(exception)" }
        if result.desktopBlocked {
            return workspace.impact.blocked.contains(result.host) ? "Exact entry for \(result.host)" : "Explicit www alias for \(result.host.dropFirst(4))"
        }
        return "No exact entry for \(result.host)"
    }
}

struct CheckSummary: View {
    let check: PolicyImpact.Check
    var body: some View {
        let issues = [check.browserConflict ? "Browser" : nil, check.desktopConflict ? "Desktop" : nil].compactMap { $0 }
        Label(issues.isEmpty ? "Both previews match" : "Conflict · " + issues.joined(separator: " and "),
              systemImage: issues.isEmpty ? "checkmark.circle" : "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(issues.isEmpty ? Color.aegis : .primary)
    }
}
