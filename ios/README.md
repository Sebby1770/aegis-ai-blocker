# Aegis for iPhone and iPad

This companion lets you edit a policy and check how the browser extension and
desktop app would treat sites. It requires iOS or iPadOS 17 or later. It
cannot filter device traffic, verify that another app is active or install a
DNS profile. The project builds a developer preview for testing.

## Try a policy

1. Select the current policy name on **Policy** to choose a preset. Switching
   presets keeps personal exceptions and site checks. Use the category switches
   and strict mode to customize a draft.
2. Try **Focus**, then open **Checks** and enter `api.openai.com`. The browser
   inherits the block from `openai.com`. Desktop needs an exact entry. Select
   **Keep working** and add the check to make that conflict visible.
3. To allow the API, choose the **Allow** list and add the same site. Then
   switch to **Keep blocked** and add `chatgpt.com`. Both previews should
   match the checks. Verify important websites separately after applying.
4. Select a site on any list to inspect it. Remove an entry with the minus
   button or use the toolbar to undo and redo up to ten edits.

Checks preserve the exact name, including `www`. Allow and block exceptions
require you to enter the parent name explicitly if a `www` alias is involved.
Browser rules cover subdomains. Desktop blocks exact entries and adds explicit
`www` aliases. Allow exceptions override blocks on matching names and their
descendants. The preview assumes the selected policy is active. Schedules,
pauses, other blockers and network settings may change the observed result.

## Move a policy between apps

- In **Transfer**, select **Import policy** and choose a dashboard or desktop
  JSON file in Files. Review categories, rules that would be added or removed,
  exceptions and site checks. Select **Replace draft** to accept, or cancel to
  keep the current draft. Existing checks are retained. Resolve conflicting
  requirements on the same name before combining drafts.
- Select **Save policy to Files** to save a v1 Aegis policy JSON file.
  Use Files to share it with your other device. The file includes exceptions
  and site checks. Keep it private. Review the draft and apply it separately
  in the [browser extension](../extension/README.md) or
  [desktop app](../desktop/README.md).
- Imports require the same rule pack and a file of at most 256 KiB. The
  companion accepts up to 2,000 entries per list. The extension accepts
  500 per list and desktop can install 2,000 exact entries including aliases.
  A larger draft can still be reviewed or transferred to the dashboard.
- For a compatible DNS blocker, copy or share the AdGuard rules. This list
  includes allow exceptions and excludes private site checks. Resolve browser
  conflicts first. Clipboard copies stay local and expire in five minutes.

Aegis saves the current draft in protected application storage excluded from
backup. Undo history stays in memory. The tester keeps full addresses in memory
and saves only hostnames when you add a site. No account or network request is
required for previews. Choose **Draft options → Erase draft** to clear the draft
and history. Exported copies and installed rules are separate.

## Development and tests

Open the checked-in Xcode project to build the app. The project also includes
an XcodeGen specification. The name and category list for each preset come from
the bundled [catalog](../src/data/ai-services.json). Generated service entries
come from the same file via `npm run generate:rules`.

Run these checks from the repository root on a Mac with Xcode and Swift 6.

```sh
mkdir -p output
swiftc ios/AegisAIBlocker/RuleStore.swift ios/AegisAIBlocker/RulePackData.generated.swift ios/Tests/main.swift -o output/check-ios
output/check-ios
swiftc -swift-version 6 ios/AegisAIBlocker/RuleStore.swift ios/AegisAIBlocker/RulePackData.generated.swift ios/AegisAIBlocker/PolicyWorkspace.swift ios/Tests/WorkspaceChecks.swift -o output/check-workspace
output/check-workspace
xcodebuild -project ios/AegisAIBlocker.xcodeproj -scheme AegisAIBlocker -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

The fixtures cover both adapters for every pinned preset and hostname, plus
import review, validation, exception precedence, AdGuard parity, persistence,
recovery and undo. A signed distribution build requires Apple provisioning.
