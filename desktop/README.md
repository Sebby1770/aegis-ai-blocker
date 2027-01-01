# Aegis for Mac and Windows

Aegis Desktop is a local app: choose a policy, click **Turn protection on**, and
approve your computer's administrator prompt. No terminal commands are needed
for installation or everyday use.

## Install a preview

- **Mac:** open the `.dmg`, drag Aegis AI Blocker to Applications, and open it.
- **Windows:** open the `-setup.exe` installer, then open Aegis from Start.
- **Browser:** unzip `Aegis-Browser-Extension.zip`, open your browser's Extensions
  page, enable Developer mode, choose Load unpacked, and select the extracted
  folder containing `manifest.json`. No terminal or build tools are needed.

These are **unsigned preview builds**, not store releases. Public distribution
still needs Apple Developer signing/notarization, Windows signing, and browser
store review. Do not instruct users to disable platform security protections.
The website's installer/store buttons accept published HTTPS URLs through
`.env.example`; unset URLs display preview availability honestly.

## Time finder

Choose **Time finder** to compare browser schedules, or select **Find time** inside an open Space. The desktop draft is a fixed policy. Select an example or open a Space file to try a weekly schedule. Set up to 20 sites across **Keep available** and **Keep blocked**, choose a duration and select a day. Move the slider to change the suggested start.

**Include desktop entries** adds the last checked Aegis desktop list to the forecast. An exact desktop entry can still block a site the browser would allow. Choose **Check status** to refresh. This leaves your policy and hosts file untouched and excludes other filters. **Save to calendar** creates a private event without site names. Check your appointments before importing it.

## Spaces on desktop

Choose **Spaces** and **Try Studio** to explore the example, or choose
**Open Space** and select an Aegis Space JSON file. You can also drop a file
onto this screen. The file carries a normal policy and, optionally, up to
eight weekly windows. To import an older policy backup, use **Library**.

1. In Studio, try `cursor.com` on Monday and Saturday at 10:00. Select a
   weekday label to keep the same time, click a time on the chart, or use the
   time field and slider. **Now** samples the computer’s local time.
2. Compare the installed entries, your desktop draft and the selected Space
   policy. Try `api.openai.com` during Focus to see how desktop exact entries
   differ from browser rules that include subdomains. **Browser week** totals
   a standard seven-day week, including overnight windows. It can show extra
   hours a fixed desktop entry would block. Local clock changes can alter
   actual durations. These predictions do not account for other filters,
   temporary passes or sessions. Aegis never visits the previewed site.
3. Choose the normal policy or a numbered window. Expand **View policy and
   site checks** to inspect its exceptions, checks and exact hostnames. Choose
   **Review draft changes** to compare the proposed draft with your current
   draft and installed entries. Cancel to leave everything unchanged.
4. **Copy to draft** copies one policy with its exceptions. The Space's
   exceptions replace the draft’s exceptions. Current and incoming site
   checks are combined, including opposing checks. Fix any conflicts in
   **Policy checks** before installation. **Undo draft edit** restores the
   previous draft in this window.

Desktop does not schedule system changes. The desktop rules stay fixed until
you approve a separate installation or removal. Use the Chromium extension
for scheduled browser switching.

The open Space stays in memory while you navigate. Closing or replacing it,
reloading or quitting clears that preview. A copied policy remains in the
local draft. **Export draft as Space** writes the current desktop draft and
its exceptions. Site checks and the open schedule are separate opt-ins.
Treat the file as private. Exporting and opening require matching catalogs,
one UTF-8 JSON file up to 256 KiB and at most 500 names per list. Installed
entries, receipts and history stay out of the file.

## Protection home

Protection shows when Aegis last read its entries and offers a next step.
Select **Installed entries** to open Diagnostics, **Draft entries** to
compare the exact names against the installation, or **Draft checks** to
review your expectations. A successful check compares rules locally. It
cannot prove a site is reachable. Preview mode uses simulated entries.

If an installed list differs from the last confirmed copy, **Review repair**
shows the exact changes before asking for approval. If the repair would
break a saved check, inspect the differences in Diagnostics. For draft
conflicts, **Preview fixes** appears only when a set of exceptions would
satisfy every desktop check. Review the effects on subdomains before
saving the draft. Installation is always separate.

- Under **Switch draft**, select a preset or a saved copy. Compare additions,
  removals, changed categories, exceptions, checks and any conflicts before
  selecting **Use as draft**. Presets keep your exceptions. Saved copies
  restore their own exceptions and merge their checks with yours.
- **History** shows up to 20 draft edits in the current window. Choose an
  undo or redo destination to review the entire draft at that point.
  **Restore this draft** restores its checks and exceptions too. Jumping back
  keeps later versions available until you make a new edit. Clear edit
  history or close the window to discard the in-memory versions. The current
  draft, saved copies and Recovery snapshot remain on this computer.
- **Current draft** counts blocked catalog names in each category. Added
  hostnames and generated aliases outside the catalog appear in the full
  entry count. Select a category to load its names into Site inspector.
  Review the list before choosing **Inspect sites**.
- **Check a website** compares a single name against installed entries, the
  desktop draft and predicted browser rules. The browser result uses the
  same draft and cannot see actual extension settings. Press Enter to send
  just the hostname to Site inspector.

## Guided setup

1. Choose **Set up step by step** or open **Guided setup** at any time.
   Select a policy to see its categories, strict mode and exact entry count.
   Setup keeps your existing exceptions and site checks.
2. Select **Choose sites**. Search for a service to add its listed hostnames,
   or paste one address per line under **Keep working** or **Keep blocked**.
   These optional checks describe what you expect. Aegis never visits the sites.
   The guide accepts up to 100 checks including saved ones. Leaving setup
   clears unsaved entries. To revisit this step directly, use **Policy checks →
   Add sites in bulk**.
3. Select **Review draft**. Expand a site to see its predicted rule. Compare
   exact changes against your draft and the installed list. **Preview fixes**
   shows proposed exceptions when they can resolve all conflicts together.
   Check affected subdomains and shared services before accepting them.
   If the draft or installed file changes, go back and review again.

**Save draft** saves the policy and checks locally. **Save and review
installation** also opens the separate confirmation screen when changes are
available. You still need to approve the installation and the system prompt.
Cancelling that screen leaves your saved draft intact.

## Everyday use

1. Choose a preset such as Focus or Strict no-AI.
2. Open **Policy checks** and enter a hostname that must work or must be blocked.
   These local assertions never grant exceptions. A conflict prevents Apply.
3. Review exact hostnames and any differences from the browser extension.
   Use **Exceptions** to change a rule, then inspect the new list.
4. Click **Turn protection on** or **Apply changes**, review the changes and
   approve the OS prompt. Reopen sites already in use.
5. **Recovery** lets you review and restore the previous confirmed list.
   Undo affects installed rules only. The current settings draft stays intact.
   **Forget snapshot** clears the local undo copy and comparison list.
6. Use **Recovery → Remove protection** and confirm
   **Remove installed rules** before uninstalling. Closing Aegis or
   dragging the Mac app to Trash leaves its rules in place. Windows uninstallation
   also attempts cleanup and stops on failure. Upgrades retain the rules.
7. If you already deleted Aegis, run the signed Aegis Recovery release for
   your OS and architecture when available. The standalone utility asks before
   removing the managed section, checks the result, and refuses damaged markers.
   If unavailable, reinstall the desktop app and use its Recovery screen.

The desktop app blocks **exact listed hostnames**, plus explicit `www` aliases,
using the system hosts file. It cannot express wildcard subdomains. VPNs,
proxies, independent DNS resolvers and existing connections can bypass these
rules. The browser extension covers subdomains within the installed browser.
Neither is a tamper-proof parental-control or exam-enforcement system.

Settings stay on the device. Desktop and extension settings are independent
from the web dashboard. The desktop preview bundles its rule pack; install a
new build for updated rules. There is no background service or automatic updater.
Desktop previews, like the extension, do not implement the web export license
check; resolve distribution/licensing before a commercial desktop launch.

## Inspect a site without opening it

1. Open **Site inspector** or choose **Inspect sites** under **Check a website**
   on the Protection screen. Paste up to 100 URLs or hostnames, one per line.
   You can also start with the **Try example** button, your saved checks, or
   **Diagnostics → Inspect other entries**.
2. Choose **Inspect sites**. Aegis keeps exact names, including `www`, and
   discards paths, queries, ports and fragments. Expand a result to see why
   an installed rule or draft blocks that name. The **Browser** column
   predicts how the extension would treat this draft. It cannot inspect
   your current browser settings.
3. Use **Other entries** to identify additional hosts file mappings. **Local**
   means a loopback or unspecified address, **Custom IP** indicates a different
   address, and **Mixed** means both kinds are present. Those entries remain
   outside Aegis control. A mapping alone cannot determine which address the
   resolver will use or whether a site will load.
4. Select the sites whose draft outcome should change. Choose **Preview edits**
   and inspect the full list of affected desktop entries, including aliases
   and subdomains. Aegis refuses fixes that would conflict with saved checks,
   overwrite existing exceptions or broaden an alias to its parent.
5. **Save draft edits** changes the draft only. **Undo** reverses the edit.
   **Review installation** opens a separate approval step. **Review repair**
   is available when the installed list differs from the last confirmed one.
   If the file changes, refresh status and check again before continuing.

The read-only helper receives only the submitted hostnames through standard
input. It returns a classification per name and the file revision, without
IP addresses or other entries. It never requests administrator approval,
contacts the sites or writes a temporary request file. **Save counts** exports
aggregate results, including a simulation flag, without any names, IP addresses,
timestamps or fingerprints. **Clear list** or navigation away from the inspector
discards the temporary comparison. Draft edits you saved remain on this device.

## Save and compare drafts

Use **Customize** to change categories or strict mode. In **Library**, give
the draft a name and select **Save copy**. Each computer can keep ten named
copies. Review the exact entries, exceptions and checks before loading one.
A load updates the draft and preserves your existing local checks. Review any
conflicts before selecting **Apply changes**. **Undo** and **Redo** move through
up to 20 draft edits in memory. Closing the app clears this history. Restoring
installed entries is a separate action in Recovery.

Treat exported JSON as private because it includes your exceptions and checks.
To compare installed entries with the dashboard, choose **Recovery → Save
receipt** after applying. Aegis requests a fresh status from the native helper
and hashes the sorted, unique hostnames in the managed section. The option
requires a successful readback and is unavailable in the demo. See the
[dashboard walkthrough](../docs/guided-setup.md) for comparison instructions.

## Check installed protection

**Diagnostics** compares the exact entries currently managed by Aegis with
the last list this app confirmed. While the window is visible Aegis checks
about once a minute. It also checks when you return to the app, or on the
next timer tick after a long sleep. **Check status** requests an immediate
read. Closing the window stops these checks and leaves installed rules in place.

- A draft can differ from installed entries simply because you edited a
  preset. Review **Draft** against **Installed** before applying changes.
- An amber **Installed rules changed** banner means the managed list differs
  from the last confirmed one. **Review repair** shows exactly what would be
  added and removed to restore the confirmed list. It leaves your draft
  untouched and requires your approval. Current check conflicts prevent repair.
- A change elsewhere in the hosts file pauses undo without reporting missing
  rules. An older 2.5 snapshot lacks the comparison list, so after a file
  change Aegis asks you to review your current draft instead.
- Successful changes keep the last confirmed list and one previous list locally.
  Use **Recovery → Forget snapshot** to clear both. A changed revision during
  review closes the dialog or stops the update.

The comparison table shows saved checks and optional temporary websites.
Paste up to 100 unique addresses, one per line. Aegis strips paths and
compares exact hostnames without contacting them. Leaving Diagnostics or
selecting **Clear temporary list** drops the temporary comparison. **No entry**
means this section contains no block for that name. Other software or
network rules can still intervene.

**Save summary** exports counts, comparison status, simulation flag and
the latest read time. It omits hostnames, fingerprints, system details and
file revisions. This summary describes one local observation. Use
**Recovery → Save receipt** for the separate dashboard comparison.

## Architecture and safeguards

- React renderer with a dedicated offline entry point and no cloud credentials.
- Sandboxed Electron window, context isolation, no Node access in the renderer,
  local-only protocol, restricted navigation, CSP, denied web permissions.
- Three narrow IPC calls: read status, apply validated domains, disable.
  Only the app's top-level frame can invoke them; there is no arbitrary command,
  file path, URL, or shell interface exposed to the page.
- A small Go helper implements status, apply, and disable.
  Its target is fixed to the system hosts file. The helper validates a bounded
  request and writes only its marked section; surrounding content is preserved.
- The helper refuses malformed/duplicate rule sections, symlink targets, and
  concurrent edits. It prepares a replacement in the same directory and checks
  the original before replacing it. Unix ownership/mode and Windows replacement
  security semantics are preserved. Advisory locking coordinates Aegis writers;
  unrelated editors can still race after the final check.
- Administrator elevation uses macOS's native AppleScript permission dialog or
  Windows UAC. No password is stored. Cancellation returns a fresh status check.
- The app reads installed rules after applying them; selected preferences alone
  never imply that protection is active.

## Developer builds

Requires Node 22.12+ (24 recommended), Go 1.23+, and macOS or Windows.

```sh
npm ci
npm run test:desktop
npm run desktop:build
node scripts/test-desktop-demo.mjs
node scripts/build-desktop-recovery.mjs
npm run desktop:dev
npm run desktop:package
npm run package:extension
node scripts/checksum-desktop.mjs
```

`desktop:dev` starts the real application; changing protection prompts for admin
permission. For UI-only tests, set `AEGIS_DESKTOP_DEMO=1` when launching Electron.
The app prominently labels this simulation, and packaged apps ignore that flag.
Never exercise real elevation during automated tests.

GitHub Actions builds Mac Apple silicon, Mac Intel, and Windows x64 preview
artifacts. `release/`, `dist-desktop/`, `desktop/app/`, and `desktop/bin/` are
ignored generated outputs. The staged app contains no npm runtime dependencies.
Packaging fails if the native helper for the requested platform and architecture
is missing. Build each target's helper before packaging; architecture flags apply
to every platform in an electron-builder invocation.

Packaging uses a patched `tar` 8 override for electron-builder's file-based
create/extract calls, covered by a compatibility test. Native npm rebuilding is
disabled (`npmRebuild: false`): the application has no native npm modules. If
adding one, re-evaluate node-gyp's streaming tar API compatibility first. Remaining
moderate packaging-only glob/minimatch advisories are not included in the app;
keep tracking their upstream fixes. The normal high-severity audit gate remains.

Before a public release, perform elevated on/off testing on disposable Mac and
Windows machines, inspect the installed hostname behavior in target browsers,
and complete signing/notarization. Automated helper tests modify temporary files
only; they do not prove a successful OS permission prompt on every target system.

## Local change integrity

The app sends the digest of the reviewed hosts file to the helper and pins
the exact policy request bytes through a second digest. A change between review
and approval returns fresh status and requires another review. The helper checks
the written file before returning success. The renderer keeps one local previous
hostname list and a receipt scoped to the confirmed revision. The receipt contains
the prior rules, a file digest, pack version, timestamp and hostname count.
It never leaves the local desktop app. Clearing preferences does not edit the
system file. Readback confirms entries only. A separate browser or DNS check is
needed to confirm network behaviour.

Preview packages pin the helper SHA-256 inside the Electron archive. Signed builds
pin the expected Mac team or Windows certificate thumbprint and check the native
signature before using the helper. The Mac elevation step checks a private copy
again after the prompt. Windows now installs for all users under Program Files.
The NSIS uninstaller embeds a cleanup helper and skips cleanup on updates.
A separate ACL, elevation, replacement-race and publisher review on each OS
remains a release gate. A local administrator can change the system configuration.

## Preparing signed release candidates

The desktop workflow builds unsigned previews on pull requests. It generates
versioned app and recovery artifacts, a browser ZIP, and platform-specific
SHA-256 lists. To verify, use the matching checksum list from inside the release
directory. Automated tests only use temporary files and a demo Electron profile.

The optional signed workflow runs on manual dispatch from main after the preview
jobs pass. Configure the protected **desktop-signing** environment to require
release approval. Restrict signing runners to this workflow and trusted commits.
Use ephemeral machines with Node 24, Go 1.23 or later, and the native signing
toolchain already installed. Keep signing keys on the signing host.

- **aegis-mac-signer** needs a Developer ID Application identity in the unlocked
  keychain and the Xcode command-line tools. Set MAC_SIGNING_NAME to the identity
  name without its Developer ID Application prefix and APPLE_TEAM_ID to its team.
  Provide APPLE_ID and APPLE_APP_SPECIFIC_PASSWORD as environment secrets.
- **aegis-windows-signer** needs a trusted code-signing certificate with its private
  key available through the current user's certificate store, the Windows SDK and
  PowerShell 7. Set WINDOWS_SIGNING_THUMBPRINT to its 40-character thumbprint.
- The signing job verifies signatures, timestamps where applicable, Mac
  notarization and stapling, then attests the checksum lists. It does not publish
  a public GitHub release or change website links.

Before promotion, verify the attestation with GitHub CLI, recompute every hash,
and run install, decline, apply, restore, interrupted upgrade, uninstall and
standalone recovery on disposable machines. Check two Mac architectures and
Windows standard and administrator accounts. During each drill, compare
unrelated file bytes and permissions, exercise malformed markers and confirm
that DNS lookups and an unrelated control behave as expected. Preserve the last
working release until a rollback drill succeeds. Keep failures and device details
in the release notes without user hostnames.

Set the site's HTTPS download variables only after verifying the published links
from a fresh browser. VITE_MAC_DOWNLOAD_URL and VITE_MAC_RECOVERY_URL identify
Apple silicon bundles. Separate Intel builds use VITE_MAC_INTEL_DOWNLOAD_URL and
VITE_MAC_INTEL_RECOVERY_URL. Windows uses VITE_WINDOWS_DOWNLOAD_URL and
VITE_WINDOWS_RECOVERY_URL. The site links to preview availability when URLs
are unset. No release should ask users to bypass system security.
