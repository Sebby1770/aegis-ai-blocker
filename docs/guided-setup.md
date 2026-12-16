# Set up Aegis without a terminal

## Open the offline planner

Download **aegis-check-evidence** from a successful GitHub Actions CI run,
extract it and open **Aegis-Planner.html** in a desktop browser. Everything
runs in that file. Use **Open policy** to review an existing JSON file or
start with an example. The draft stays in this tab's memory. Download your
policy before closing the tab. Reset clears the temporary draft and history.

## Compare both apps

1. Open **Planner** in the dashboard or use the offline file. Choose
   **Software development**, or enter one address per line in **Keep working**
   and **Keep blocked**. Select **Compare policies**.
2. Choose **Fewest new exceptions** or **Most catalog names blocked**.
   Compatible presets come first. The planner tests the entire proposed
   change in both apps. It keeps existing exceptions. If your requirements
   need a manual decision, change the conflicting sites before saving.
3. Select another preset to compare it. Expand any site for the rule behind
   each prediction. Expand the catalog breakdown and the browser and desktop
   change lists to see the wider effect. Unlisted subdomains can also change.
4. **Download report without site names** saves counts and preset IDs.
   **Approve and save draft** lets you download the private policy or share
   it through a supported system share sheet. It includes exceptions and site
   checks. Only send it to a trusted recipient.

If the dashboard reports that a different tab changed your draft, save your
edits with **Exports → Download settings**. **Reload saved draft** discards
the current tab's edits after confirmation. You can restore a downloaded
backup later. Make a backup before closing if browser storage is unavailable.

## Build a policy

1. Open **Guided setup** from the home page or **Setup** in the dashboard.
   Choose **Browser** for Chrome, Edge or Brave, or **Desktop** for Mac or
   Windows. Pick a starting preset. Your existing exceptions and checks stay
   in the draft.
2. Choose **Continue**. Under **Keep working** and **Keep blocked**, paste
   one website per line. Only the hostname is saved. Aegis performs a local
   rule comparison without visiting the sites.
3. Select **Review policy**. Expand **Changes from your draft** to inspect
   individual names. If Aegis can resolve the conflicts, **Preview fixes**
   shows the proposed rules before you approve them. If you disagree, remove
   the proposals or go back. Use **Impact** to change existing checks.
4. Save your draft and select **Download policy**. The private JSON file
   includes the checks and exceptions. Saving in the dashboard leaves your
   installed rules unchanged.

Try **Focus** with **Add developer example**. The browser inherits a block
on `api.openai.com` from `openai.com`. Review the proposed API exception
while keeping `chatgpt.com` blocked. Desktop uses exact entries, so the
same example can pass without an exception.

## Apply and compare

- **Browser** — [Install the extension](../extension/README.md). End active focus sessions and turn off
  the weekly schedule before importing. Open **Import a policy or view proof**,
  select the JSON file, review the change and apply it. Select **Save local
  receipt**. Existing local checks also apply.
- **Desktop** — [Install Aegis](../desktop/README.md). Select **Import policy
  JSON**, review the draft and resolve any conflicts. Apply changes and approve
  the operating system prompt. Open **Recovery → Save receipt**.

- **iPhone and iPad** — The [native companion preview](../ios/README.md)
  can review and share the same policy file. It does not install blocking
  rules or produce installation receipts.

In the last setup step choose or drop the receipt. For a later check, open
**Overview → Check installed rules** and pick the app. Aegis compares the
fingerprint with the current draft locally. Only the extension receipt
contains a separate catalog fingerprint. Both receipts contain a pack version.
A receipt is an unsigned snapshot, and its fingerprint may identify a policy.
Keep it private. A matching receipt cannot establish current connectivity,
device identity or protection in another app.

If the check differs, review the selected app, catalog version, exceptions,
active schedule, focus session and pause state. Reopen the extension or request a new desktop
receipt after applying changes. Aegis flags future timestamps and receipts
that are at least ten minutes old. Test important sites separately.

## Work offline and undo edits

Use **Install web app** or **Install options** on the installation page or
dashboard. Wait for **Ready offline** before disconnecting. Setup, Impact,
local drafts and file checks work offline. Account access, payments and cloud
copies require a connection. Save your work and close all Aegis tabs before
opening an available update.

**Undo** and **Redo** retain up to 20 edits in the current dashboard tab.
Resetting or reloading clears that history. The setup flow has its own
**Undo draft save** control. To undo an installation, use the extension
controls or desktop **Recovery**.

## Verify an exported file

Select the same format in **Exports** and open **Check a downloaded file**.
Choose the original file. Aegis checks the exact byte length and SHA-256
locally. A change in line endings or a single edited character can cause
a mismatch. A policy JSON file and a receipt serve different purposes from
an exported filter list.
