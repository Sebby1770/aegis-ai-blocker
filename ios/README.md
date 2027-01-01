# Aegis for iPhone and iPad

Aegis 0.7 is a developer preview for iOS and iPadOS 17 or later. The app
includes an optional [Safari content blocker](https://developer.apple.com/documentation/safariservices/creating-a-content-blocker).
A provisioned build can send your approved rules to Safari. The blocker
covers HTTP and HTTPS requests in Safari only. It cannot filter other apps,
install DNS profiles or inspect your browsing history. Policy editing, site
checks and file transfers work without granting Safari access.

An unsigned build checks the app and its embedded extension. To use the
blocker you need an installed build with a shared App Group. Aegis reports
when this group is unavailable and lets you keep editing the draft.

## Preview a space

1. Tap **Spaces** on Policy or Transfer. The Studio example shows what would
   happen to `cursor.com` at 10:00 on Monday and Saturday. Tap a day, tap a
   point on the chart or drag the time slider. **Now** selects your current
   local day and time. The numbered bars match the list under **Compare policies**.
2. To preview your own setup, choose the folder icon and open the Space JSON file
   exported by the planner. A space contains a normal policy and optionally
   one to eight weekly windows. Each window uses the same exceptions and site
   checks. A standalone policy file opens under **Transfer → Import policy**.
3. Type a website to see browser, Safari and desktop predictions. The app
   checks the hostname locally. Tap the next change beside a weekly total to
   jump to the next time that site would actually switch between allowed and
   blocked. A preset can change without affecting the site. Times use the device’s
   clock and weekly totals assume seven 24-hour days.
4. Tap **Review** for the displayed time or choose a policy from the comparison
   list. Review the changes before tapping **Replace draft**. This copies one
   static policy including its exceptions, retaining existing site checks.
   Opposite goals for the same site prevent the copy. Use **Undo edit** to
   restore the previous draft.

The chart previews a schedule. The iOS companion never schedules changes in
Safari. Only a separate action on the Safari tab changes the shared rules.
Use Back to close the preview. Its schedule and site query are kept in memory.
A space can reveal private sites and work hours. Keep exported files private.
Use the same catalog on both devices, a v1 Space file of at most 256 KiB and
up to 500 hostnames per list.

## Find time for several sites

1. Open **Spaces → Time finder**. The example looks for an uninterrupted
   hour when the browser would allow `cursor.com` and block `chatgpt.com`.
   It uses the Space you have open, including its exceptions.
2. Tap a site to edit its name, change the required outcome or remove it.
   **Add site** accepts a hostname or URL. The finder checks only the
   normalized hostname, preserves `www`, and never visits the site. Add up to
   20 sites. **Use Space checks** replaces your search with the checks from
   an imported Space if they fit that limit. The search stays in memory
   until you leave Time finder.
3. Tap the duration and choose a preset or **Custom length** for an interval
   of 1 to 1,440 minutes. Choose **08–20** for 08:00–20:00, **Any time** for
   all hours or **Custom** to enter your own hours, including overnight.
   Aegis looks from the next whole minute through the end of the sixth day
   after today. Every requirement must hold for the full duration. Adjacent
   matching policies can span midnight. The clock can skip or repeat an
   hour during daylight saving changes. The requested duration always counts
   elapsed minutes.
4. Choose a date and **Start time** to see other matching starts. The menu
   includes the first and last possible start in each range and quarter-hour
   choices in between. **Show start in Spaces** jumps back to that time on
   the chart. If nothing fits, check which policies disagree or try a shorter
   duration.
5. **Share .ics** creates a one-time calendar file for the displayed interval.
   The event is called *Focus time* and marked private. It uses UTC timestamps
   and includes no website, Space or policy names. The recipient can see the
   times. Aegis never requests calendar access. Your calendar app decides how
   to handle the file and its private flag.

This is a forecast for the browser extension with the selected Space active.
It does not inspect temporary passes, live browser settings or other filters.
Choosing a time leaves the draft, the browser and Safari unchanged.

## Apply a policy in Safari

1. Choose a preset on **Policy** or import a policy on **Transfer**. Add sites
   in **Checks** and resolve any browser conflicts. The Safari preview uses
   the browser's hostname and subdomain rules.
2. In the device's **Settings**, find **Safari → Extensions** and enable
   **Aegis** under content blockers. On devices that group app settings,
   open **Apps → Safari**. [Apple's Safari extension guide](https://support.apple.com/guide/iphone/get-extensions-iphab0432bf6/ios)
   explains these controls.
3. In Aegis, select **Safari → Refresh status → Review changes**. Inspect the
   additions, removals, exceptions and complete list. Tap **Apply to Safari**.
   Edits, undo, imports and draft reset never update the extension by themselves.
4. Check the extension switch and **Reload accepted** date. This confirms
   Safari accepted the reload at that time. Verify important pages separately
   and check that content blockers are enabled for those sites. An exception
   can lift an Aegis block but cannot override a different blocker.
5. **Clear Safari rules** removes the shared hostnames and asks Safari to
   load a passive list. To disable the extension directly, switch off Aegis
   in Safari settings. Disabling the switch leaves the last shared list
   available if you re-enable it later.

If Safari cannot confirm an update, the approved list stays marked **Reload
unconfirmed**. Safari may still use a previous list or load the new one when
re-enabled. Retry after unlocking the device or disable Aegis in Settings.
Clearing a draft leaves the independent Safari list in place. If a draft
becomes unreadable, **Manage Safari rules** still allows clearing the list.

The App Group stores only effective block and allow hostnames and the reload
confirmation time. Site checks and unrelated exceptions stay out of this
file. The extension builds its own declarative rules from validated hostnames.
It sends Safari a passive list before the first approval. Learn about the
[WebKit rule format](https://webkit.org/blog/3476/content-blockers-first-look/).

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

## Compare a list in Policy Lab

1. On **Policy** or **Checks**, tap **Check a list in Policy Lab**. Try the
   developer example, paste sites or choose **Open CSV or text**. Aegis
   accepts UTF-8 CSV, TSV or TXT up to 256 KB with up to 500 distinct sites.
   You can use a **Private CSV** from the dashboard or offline planner.
2. Give each hostname or HTTP(S) address its own line. Use an optional
   second column with `allow`, `block` or `check`. A blank goal means
   **Check only**. Quote addresses containing commas. Duplicate names
   merge, opposing goals stop the import and credentials are rejected.
   Aegis drops URL paths and queries from the results.
3. Choose **Compare** to score other presets against the same list and
   see any saved checks they would break. Pick **Focus** and expand
   `api.openai.com` to inspect the browser parent rule and desktop result.
   A preview leaves your draft untouched. Adjust the goal under a site or
   choose **Check only** to leave it out of new checks.
4. Review all goals, including those hidden by search or filters. Choosing
   another preset will replace categories and strict mode when saved.
   Existing checks and exceptions carry over. Conflicting goals for a
   saved check must be resolved first. Suggested fixes are optional and
   appear only when the full draft can satisfy every check in both apps.
   Review affected sites, including known check-only names, before saving.
   Browser rules can also change outcomes on unlisted subdomains.
5. Save the draft as one undoable change. Saving never applies Safari
   rules. Closing the lab clears the temporary list. **Save private CSV**
   writes all hostnames and goals to a file you control, including
   check-only sites. Keep the file private.

Example input

```csv
site,goal
api.openai.com,allow
chatgpt.com,block
docs.openai.com,check
```

## Keep separate policies on your device

1. In **Library**, choose **Save a copy** to keep the current draft. Or use
   **Add policy from Files** to store a dashboard or desktop policy without
   changing the active draft. Expand the private lists and give the copy
   a unique name of up to 40 characters.
2. After editing your draft, select **Compare with draft** on a saved copy.
   Review changes in both the Safari and desktop predictions. Tap **Review
   changed sites** to see the before and after outcome for each known name.
   Search by site or service and filter for **New blocks**, **Blocks lifted**
   or **Apps differ**. The latter shows changed names where the two apps would
   give different answers after the switch.
3. Inspect categories, exceptions and combined checks. **Replace draft**
   preserves your current checks. Opposing checks on the same name prevent
   replacement. If the new draft would fail checks, confirm **Replace draft
   only** to edit the conflicts before use. Undo and redo work for switches
   and file imports. Applying Safari rules always takes separate approval.
4. Open a copy’s menu to rename, export or delete it. An export includes the
   saved checks and exceptions in that copy. Checks added to the draft since
   saving stay separate. The Library accepts ten copies. Saving an eleventh
   requires you to choose which copy to remove first.

The Library uses protected local storage excluded from backups. Saved copies
stay out of Safari’s App Group. **Erase library** permanently deletes all
copies on this device. It leaves the draft, undo history, shared Safari rules
and exported files in place. **Erase draft** leaves the Library in place.
If the library is unreadable, the app keeps the file intact until you erase
it. Export important policies before moving to a different catalog version.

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

### Configure a device build

Choose the same Apple development team for **AegisAIBlocker** and
**SafariBlocker**. Register both bundle IDs and enable the
[App Groups capability](https://developer.apple.com/documentation/xcode/configuring-app-groups)
for both targets with the same group. Both targets use `Aegis.entitlements`.
The project uses `com.sebby1770.AegisAIBlocker`, the extension adds `.Safari`
and the group is `group.com.sebby1770.AegisAIBlocker`. For another team, set
`AEGIS_APP_ID` to your registered base ID in the project and in
`project.yml`. The linked `AEGIS_GROUP` and extension ID follow it. Verify
the group is included in both provisioning profiles. Build and install the
app, then complete the Safari steps above.

### Check the preview

Run these checks from the repository root on a Mac with Xcode and Swift 6.

```sh
mkdir -p output
swiftc ios/AegisAIBlocker/RuleStore.swift ios/AegisAIBlocker/RulePackData.generated.swift ios/Tests/main.swift -o output/check-ios
output/check-ios
swiftc -swift-version 6 ios/AegisAIBlocker/RuleStore.swift ios/AegisAIBlocker/RulePackData.generated.swift ios/AegisAIBlocker/PolicyWorkspace.swift ios/Tests/WorkspaceChecks.swift -o output/check-workspace
output/check-workspace
swiftc -swift-version 6 ios/AegisAIBlocker/RuleStore.swift ios/AegisAIBlocker/RulePackData.generated.swift ios/AegisAIBlocker/PolicyWorkspace.swift ios/AegisAIBlocker/PolicyLibrary.swift ios/Tests/LibraryChecks.swift -o output/check-library
output/check-library
bash ios/Tests/verify-safari.sh "$PWD/output/ios-preview"
```

The fixtures cover both adapters for every pinned preset and hostname, plus
import review, validation, exception precedence, AdGuard parity, persistence,
recovery, library limits, name validation, stale selections and undo.
The Safari script also checks Space files, weekly totals, overnight boundaries,
site transitions and the reviewed copy to a draft. Time finder checks cover
10,080 candidate starts, overnight sessions, one-minute gaps, local clock
changes, goal limits, exceptions and calendar privacy. To compare a Studio file
exported from the planner with the companion sample, run
`output/ios-preview/check-spaces /path/to/studio.json` after the script.
Use the unmodified Studio template without custom sites.
The script also exercises Policy Lab imports, CSV round trips, private
data handling, preset comparisons, parent rules and combined fixes. It uses a temporary WebKit rule store to
compile lists, compares the dashboard export and Swift rules, checks 882
preset outcomes, simulates reload and permission failures, and verifies the
embedded extension in the unsigned build. It leaves Safari settings alone.

To exercise Spaces, Policy Lab and Library in the Xcode UI, choose an **unused simulator** in
the AegisAIBlocker scheme and run the LibraryTests target with Product → Test.
The Time finder test chooses an alternate day, adds a conflicting URL,
removes the conflict and jumps to the chosen time in Spaces.
The Spaces test compares a workday and weekend, cancels a review, then copies
a scheduled preset and undoes the change. The lab test compares presets, reviews proposed fixes, saves and undoes the edit.
The library test saves a copy, switches presets, inspects site changes, replaces the
draft and undoes the switch. It leaves the test copy in the simulator so you
can inspect it. Use a fresh simulator for each run. The UI test skips physical
devices.

Before distributing a build, test on signed devices. Start with the extension
disabled. Verify the initial passive state, apply an approved list, confirm
an allowed subdomain and a blocked sibling, change the draft without applying,
then clear rules and retest. Repeat after restarting Safari and after changing
the per-site content blocker setting. These checks exercise Safari itself,
which the automated compilation fixtures cannot establish.
