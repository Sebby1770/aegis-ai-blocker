import SwiftUI
import UniformTypeIdentifiers

private struct NameRequest: Identifiable {
    let id = UUID()
    let policy: Policy
    let original: SavedPolicy?
    let imported: Bool
    let generation: UUID

    var title: String { original != nil ? "Rename copy" : imported ? "Save imported copy" : "Save current draft" }
}

private struct LibraryReview: Identifiable {
    var id: UUID { preview.id }
    let item: SavedPolicy
    let preview: ImportReview
}

struct LibraryView: View {
    let workspace: PolicyWorkspace
    let library: PolicyLibrary
    let onRestore: () -> Void
    @State private var query = ""
    @State private var naming: NameRequest?
    @State private var review: LibraryReview?
    @State private var deleting: SavedPolicy?
    @State private var clearing: UUID?
    @State private var importing = false
    @State private var exporting = false
    @State private var document: PolicyDocument?
    @State private var busy = false
    @State private var status = ""

    private var full: Bool { library.entries.count >= PolicyLibrary.capacity }
    private var matches: [SavedPolicy] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return library.entries.filter {
            term.isEmpty || $0.name.localizedCaseInsensitiveContains(term)
                || $0.policy.label(in: workspace.catalog).localizedCaseInsensitiveContains(term)
        }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                switch library.phase {
                case .initial, .loading:
                    ProgressView("Opening library…").frame(maxWidth: .infinity)
                case .unavailable:
                    recovery
                case .ready:
                    currentDraft
                    if busy { ProgressView("Reading policy…") }
                    if !status.isEmpty {
                        Label(status, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundStyle(Color.aegis)
                    }
                    copies
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .disabled(busy)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: workspace.policy) { status = "" }
        .task { await library.load(catalog: workspace.catalog) }
        .sheet(item: $naming) { request in
            NameSheet(request: request, library: library, workspace: workspace) { message in
                naming = nil
                status = message
                query = ""
            }
        }
        .sheet(item: $review) { selected in
            ImportSheet(review: selected.preview, catalog: workspace.catalog, sourceName: selected.item.name) {
                review = nil
                do {
                    if try library.restore(selected.item, review: selected.preview, into: workspace) { onRestore() }
                } catch { workspace.message = error.localizedDescription }
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            switch result {
            case .success(let url): importCopy(url)
            case .failure: workspace.message = "Could not open this policy file."
            }
        }
        .fileExporter(isPresented: $exporting, document: document, contentType: .json, defaultFilename: "aegis-policy") { result in
            document = nil
            switch result {
            case .success: status = "Private policy saved to Files."
            case .failure: workspace.message = "Could not export this policy. Check available space."
            }
        }
        .confirmationDialog("Delete this saved copy?", isPresented: Binding(
            get: { deleting != nil }, set: { if !$0 { deleting = nil } }
        ), titleVisibility: .visible, presenting: deleting) { item in
            Button("Delete \(item.name)", role: .destructive) {
                do {
                    try library.remove(item)
                    status = "Copy deleted."
                    query = ""
                } catch { workspace.message = error.localizedDescription }
            }
        } message: { _ in
            Text("The current draft, exported files and Safari rules stay in place. You can’t undo deletion.")
        }
        .confirmationDialog("Erase every saved copy?", isPresented: Binding(
            get: { clearing != nil }, set: { if !$0 { clearing = nil } }
        ), titleVisibility: .visible, presenting: clearing) { expected in
            Button("Erase library", role: .destructive) {
                do {
                    try library.erase(expected: expected)
                    status = "Library erased."
                    query = ""
                } catch { workspace.message = error.localizedDescription }
            }
        } message: { _ in
            Text("This deletes the entire library on this device. You can’t undo it. Drafts, history, exported files and Safari rules stay in place.")
        }
    }

    private var currentDraft: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("CURRENT DRAFT", systemImage: "doc.text")
                .font(.caption.bold()).tracking(1.2).foregroundStyle(Color.mintLeaf)
            Text(workspace.policy.label(in: workspace.catalog))
                .font(.system(.largeTitle, design: .serif, weight: .medium))
            Text("\(workspace.impact.blocked.count) blocks · \(workspace.impact.checks.count) site checks")
                .font(.subheadline)
            if full {
                Text("Your library is full. Delete one copy to make room.").font(.subheadline)
            } else {
                Button {
                    naming = request(workspace.policy)
                } label: {
                    Label("Save a copy", systemImage: "bookmark").font(.headline)
                        .foregroundStyle(Color(hex: 0x12352f))
                        .frame(maxWidth: .infinity).padding(13)
                        .background(Color.mintLeaf, in: RoundedRectangle(cornerRadius: 13))
                }
                Button {
                    status = ""
                    importing = true
                } label: {
                    Label("Add policy from Files", systemImage: "folder.badge.plus")
                        .font(.subheadline.bold()).frame(maxWidth: .infinity).frame(minHeight: 38)
                }
            }
        }
        .buttonStyle(.plain)
        .foregroundStyle(.white)
        .padding(22)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack(alignment: .topTrailing) {
                LinearGradient(colors: [Color(hex: 0x10332b), Color(hex: 0x265c44)], startPoint: .topLeading, endPoint: .bottomTrailing)
                Image(systemName: "books.vertical")
                    .font(.system(size: 120, weight: .thin)).rotationEffect(.degrees(-12))
                    .foregroundStyle(Color.mintLeaf.opacity(0.13)).offset(x: 16, y: -15)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
    }

    @ViewBuilder
    private var copies: some View {
        HStack {
            Text("On this device").font(.headline)
            Spacer()
            Text("\(library.entries.count) of \(PolicyLibrary.capacity)").foregroundStyle(.secondary).font(.subheadline)
        }
        if library.entries.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Label("Keep separate setups", systemImage: "square.stack")
                    .font(.headline).foregroundStyle(Color.aegis)
                Text("Save a study or work policy here. Review the sites that would change before switching drafts.")
                Text("Each copy keeps its exceptions and private checks. Saving never installs rules.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .panel()
        } else {
            if library.entries.count > 3 || !query.isEmpty {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("Search copies and presets", text: $query).autocorrectionDisabled()
                    if !query.isEmpty {
                        Button("Clear search", systemImage: "xmark.circle.fill") { query = "" }
                            .labelStyle(.iconOnly)
                    }
                }
                .padding(12).background(Color(uiColor: .tertiarySystemFill), in: RoundedRectangle(cornerRadius: 14))
            }
            if matches.isEmpty { Text("No matching copies.").foregroundStyle(.secondary) }
            ForEach(matches) { item in card(item) }
            Text("Exports include private checks and exceptions. Only share them with trusted devices. Erasing the draft leaves this library intact.")
                .font(.footnote).foregroundStyle(.secondary)
            erase
        }
    }

    private func card(_ item: SavedPolicy) -> some View {
        let policy = item.policy
        let identical = policy == workspace.policy
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: identical ? "checkmark.circle.fill" : "bookmark.fill")
                    .font(.title3).foregroundStyle(Color.aegis)
                    .frame(width: 40, height: 40).background(Color.aegis.opacity(0.11), in: RoundedRectangle(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.name).font(.headline)
                    Text(policy.label(in: workspace.catalog)).font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Menu {
                    Button("Save policy to Files", systemImage: "square.and.arrow.up") {
                        do {
                            status = ""
                            document = try PolicyDocument(policy)
                            exporting = true
                        } catch { workspace.message = error.localizedDescription }
                    }
                    Button("Rename", systemImage: "pencil") { naming = request(policy, original: item) }
                    Button("Delete", systemImage: "trash", role: .destructive) { deleting = item }
                } label: {
                    Image(systemName: "ellipsis").frame(width: 44, height: 44)
                }
                .accessibilityLabel("Options for \(item.name)")
            }
            Text("\(policy.allowDomains.count + policy.blockDomains.count) exceptions · \(policy.mustBlock.count + policy.mustWork.count) checks")
                .font(.subheadline)
            Text(item.date.formatted(date: .abbreviated, time: .shortened)).font(.footnote).foregroundStyle(.secondary)
            if identical {
                Label("Matches current draft", systemImage: "checkmark").font(.subheadline.bold()).foregroundStyle(Color.aegis)
            } else {
                Button { compare(item) } label: {
                    Label("Compare with draft", systemImage: "arrow.left.arrow.right")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered).controlSize(.large)
                .accessibilityHint("Review \(item.name) before replacing the draft")
            }
        }
        .panel()
    }

    private var recovery: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("Library unavailable", systemImage: "lock.doc").font(.headline)
            Text("The saved file may be locked, damaged or from another catalog. Unlock this device and try again. No copies have been changed.")
            Button("Try again") { Task { await library.load(catalog: workspace.catalog) } }
                .buttonStyle(.bordered)
            erase
        }
        .panel()
    }

    private var erase: some View {
        Button("Erase library", role: .destructive) { clearing = library.generation }
            .frame(minHeight: 44)
    }

    private func request(_ policy: Policy, original: SavedPolicy? = nil, imported: Bool = false) -> NameRequest {
        NameRequest(policy: policy, original: original, imported: imported, generation: library.generation)
    }

    private func importCopy(_ url: URL) {
        let catalog = workspace.catalog
        busy = true
        Task {
            defer { busy = false }
            do {
                let policy = try await Task.detached(priority: .userInitiated) {
                    try PolicyFile.selected(url, catalog: catalog)
                }.value
                naming = request(policy, imported: true)
            } catch let error as PolicyError {
                workspace.message = error.localizedDescription
            } catch {
                workspace.message = "Could not read this file. Save it locally in Files and try again."
            }
        }
    }

    private func compare(_ item: SavedPolicy) {
        let draft = workspace.policy
        status = ""
        busy = true
        Task {
            defer { busy = false }
            do {
                let preview = try await Task.detached(priority: .userInitiated) {
                    try item.compare(with: draft)
                }.value
                guard library.entries.contains(item), workspace.policy == draft else { throw LibraryError.stale }
                review = LibraryReview(item: item, preview: preview)
            } catch { workspace.message = error.localizedDescription }
        }
    }
}

private struct NameSheet: View {
    let request: NameRequest
    let library: PolicyLibrary
    let workspace: PolicyWorkspace
    let finish: (String) -> Void
    @State private var name = ""
    @State private var failure = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("Copy name") {
                    TextField("Work, study or home", text: $name)
                        .textInputAutocapitalization(.sentences).autocorrectionDisabled()
                    if !failure.isEmpty { Text(failure).foregroundStyle(.red).font(.footnote) }
                }
                Section("Private copy") {
                    Text(request.policy.label(in: workspace.catalog)).font(.headline)
                    ForEach(EntryKind.allCases) { kind in
                        let names = request.policy[keyPath: kind.key]
                        if names.isEmpty {
                            LabeledContent(kind.rawValue, value: "None")
                        } else {
                            DisclosureGroup("\(kind.rawValue) · \(names.count)") {
                                ForEach(names, id: \.self) { Text($0).font(.subheadline) }
                            }
                        }
                    }
                    Text("This copy stays on this device. Your draft and Safari rules stay unchanged.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle(request.title)
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { name = request.original?.name ?? "" }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private func save() {
        do {
            guard library.generation == request.generation else { throw LibraryError.stale }
            if let original = request.original {
                try library.rename(original, to: name)
                finish("Copy renamed.")
            } else {
                guard request.imported || workspace.policy == request.policy else {
                    failure = "The draft changed. Cancel and save the new draft instead."
                    return
                }
                try library.save(request.policy, named: name, catalog: workspace.catalog)
                finish("Copy saved on this device.")
            }
        } catch { failure = error.localizedDescription }
    }
}
