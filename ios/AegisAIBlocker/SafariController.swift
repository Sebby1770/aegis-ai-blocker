import Foundation
import Observation
#if os(iOS)
import SafariServices
#endif

extension SafariRules {
    init(impact: PolicyImpact) {
        // Only exceptions that lift an inherited block belong in the App Group.
        let needed = impact.allowed.filter { RuleStore.suffix($0, in: impact.blocked) != nil }
        self.init(blocks: impact.blocked.sorted(), allows: needed.sorted())
    }
}

struct SafariReview: Identifiable {
    let id = UUID()
    let draft: Policy
    let baseline: SafariSnapshot?
    let proposed: SafariRules
    let added: [String]
    let removed: [String]
    let addedExceptions: [String]
    let removedExceptions: [String]

    init(workspaceDraft: Policy, baseline: SafariSnapshot?) throws {
        let impact = PolicyImpact(workspaceDraft)
        guard impact.browserConflicts == 0 else { throw SafariFailure.conflict }
        guard !impact.blocked.isEmpty else { throw SafariFailure.empty }
        let previous = baseline?.rules ?? .off
        let next = SafariRules(impact: impact)
        self.draft = workspaceDraft
        self.baseline = baseline
        proposed = next
        added = Set(next.blocks).subtracting(previous.blocks).sorted()
        removed = Set(previous.blocks).subtracting(next.blocks).sorted()
        addedExceptions = Set(next.allows).subtracting(previous.allows).sorted()
        removedExceptions = Set(previous.allows).subtracting(next.allows).sorted()
    }
}

@MainActor @Observable
final class SafariController {
    private let store: SafariStore
    private let isEnabled: () async throws -> Bool
    private let reload: () async throws -> Void

    private(set) var enabled: Bool?
    private(set) var snapshot: SafariSnapshot?
    private(set) var busy = false
    private(set) var failure: SafariFailure?
    var configured: Bool { store.directory != nil }

    init(store: SafariStore, isEnabled: @escaping () async throws -> Bool,
         reload: @escaping () async throws -> Void) {
        self.store = store
        self.isEnabled = isEnabled
        self.reload = reload
    }

    #if os(iOS)
    // Older SDKs do not mark SFContentBlockerState as Sendable. Read it
    // outside the main actor and pass only the Boolean back to the UI.
    private nonisolated static func blockerEnabled(_ identifier: String) async throws -> Bool {
        let state = try await SFContentBlockerManager.stateOfContentBlocker(withIdentifier: identifier)
        return state.isEnabled
    }

    convenience init() {
        let identifier = (Bundle.main.bundleIdentifier ?? "") + ".Safari"
        self.init(store: .shared()) {
            try await SafariController.blockerEnabled(identifier)
        } reload: {
            try await SFContentBlockerManager.reloadContentBlocker(withIdentifier: identifier)
        }
    }
    #endif

    var status: String {
        if !configured { return "Safari unavailable in this build" }
        if busy { return "Checking Safari…" }
        if failure == .storage { return "Shared rules unavailable" }
        if snapshot?.pending == true { return "Reload unconfirmed" }
        if enabled == nil { return "Status unavailable" }
        if enabled == false { return "Extension disabled" }
        guard let snapshot else { return "Ready for setup" }
        return snapshot.rules.blocks.isEmpty ? "Rules cleared" : "Extension enabled"
    }

    func refresh() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        await inspect()
    }

    private func inspect() async {
        failure = nil
        enabled = nil
        snapshot = nil
        do {
            snapshot = try store.read()
            enabled = try await isEnabled()
        } catch let issue as SafariFailure { failure = issue }
        catch { failure = .unknown }
    }

    func apply(_ review: SafariReview, to workspace: PolicyWorkspace) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        await inspect()
        guard failure == nil else { return }
        guard enabled == true else { failure = .disabled; return }
        guard !workspace.needsReset, workspace.policy == review.draft,
              workspace.impact.browserConflicts == 0, snapshot == review.baseline
        else { failure = .stale; return }
        await publish(review.proposed)
    }

    func clear() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        // Clearing remains possible with a damaged draft, unavailable catalog
        // or disabled extension. Never put old entries back after a clear.
        await publish(.off)
    }

    private func publish(_ rules: SafariRules) async {
        let pending = SafariSnapshot(rules: rules, confirmedAt: nil)
        do {
            // Mark the approved change pending *before* Safari can see it.
            // If the app exits or the API fails, no old success can describe
            // these new rules. Safari can still request them on re-enable.
            try store.save(pending)
            snapshot = pending
            failure = nil
            do { try await reload() }
            catch { throw SafariFailure.reload }
            guard try store.read() == pending else { throw SafariFailure.stale }
            try store.save(SafariSnapshot(rules: rules, confirmedAt: Date()))
            await inspect()
        } catch {
            await inspect()
            failure = error as? SafariFailure ?? .storage
        }
    }
}
