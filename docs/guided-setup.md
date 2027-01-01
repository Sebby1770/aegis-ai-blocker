# Set up Aegis without a terminal

## Open the offline planner

On the install page of a 3.1 preview build, select **Download offline planner**.
You can also extract **Aegis-Planner.html** from a successful GitHub Actions
**Aegis-offline** artifact. Open **Start here.html** in a desktop browser.
**Time finder**, **Spaces**, **Planner**, **Week**, **Policy lab** and **Device center** run locally without sign-in. Use **Open
policy** to review a JSON file or start with an example. Download your policy
before closing the tab. The draft and edit history stay in memory.

## Find a time

1. Open **Time finder** in the dashboard or offline planner. You can also choose **Find time** from the Space you are previewing. **Open file** reads an Aegis Space JSON file on this device.
2. Choose **Code**, **Design** or **Study**. Edit **Keep available** and **Keep blocked**, one site per line. You can check up to 20 distinct sites at once. Pasted URLs become hostnames. A search does not create exceptions or permanent site checks.
3. Choose how many uninterrupted minutes you need. Search 08:00–20:00, all hours or custom hours. A range like 22:00–02:00 includes the early hours of the following morning.
4. The green bands show when the goal for every site is met. The yellow marker is your selected period. Choose a date to see the first start that fits. If the day has multiple openings, choose a period above the slider. Use the arrow keys on the slider to move by one minute. **Why this works** explains which policies cover the whole session.
5. **Compare Spaces** shows the first match in each example and your draft. **Compare saved Spaces** lets you add up to six named copies from this tab, this browser or a signed-in account. Select the copies and confirm. The list is a snapshot. Refresh if a copy changes. An account comparison sends only slot numbers and revisions. Site goals stay local.
6. Select **Save to calendar**. Open **Focus-time.ics** in your calendar and check for other appointments before confirming. The event uses UTC start and end times, is marked private and has the generic title *Focus time*. Only the appointment is exported. A calendar invitation cannot change your Aegis settings.

Time finder starts at the next whole minute and finishes at the end of the seventh local date including today. It counts elapsed minutes through daylight saving changes and keeps adjacent periods together when every site still matches. When an hour repeats, use the UTC offset beside each start time to tell the two occurrences apart. If a session is too long, try the suggested shorter duration or compare another Space. No forecast reads your calendar, contacts a site, or verifies live access. System rules and other filters may still block a site.

## Switch spaces

1. Choose **Spaces**. Select Studio, Study or After hours to preview a starter with your current exceptions and checks. Select **Your draft** to use the current policy and Week planner hours. A file from another device can be opened with **Open space**.
2. Type a site in **Compare a website**. Select a day and choose a time. The two verdicts explain the current and proposed rules. Weekly totals count every local minute once, including overnight windows. Inspect the list of affected catalog domains to find changes even when the total hours stay the same.
3. Choose **Review switch**. Inspect changes to blocks, exceptions, checks and hours. **Switch draft** changes the draft without touching installed rules. **Undo switch** restores both parts while this screen remains open and the draft is unchanged. Browser drafts persist locally unless in guest mode. A week stays in memory until saved.
4. **Saved spaces** offers six places for named copies, with explicit replacement and deletion. The offline app and guest mode use temporary copies. The regular dashboard can keep browser copies. Signed-in users can separately choose **Account**. Account copies include exception sites and hours, never private site checks. Refresh the list before replacing an out-of-date copy.
5. Select **Download space** to take the preview to another device. The file includes your normal policy and exceptions. Adding site checks is optional. It may reveal sensitive sites or routines, so keep it private. Downloading applies nothing.
6. In the browser extension, open **Spaces** and inspect the file. Confirm the policy and schedule together only after reviewing the current and upcoming rules. An empty week turns scheduling off. In the desktop or iOS app, choose one policy and review it as a draft. Desktop and Safari rules remain fixed until separately changed. A desktop block can still prevent an allowed browser request.

Use the same catalog version on each device. A v1 space contains a name, a v1 policy and an optional v1 week. Each site list is limited to 500 distinct hosts. The complete file can be up to 256 KiB.

## Plan your week

1. Open **Week** in the offline app or dashboard. The Work week example is a preview. Choose the menu above the weekly total for Study time, Evenings or an empty week.
2. Choose **Add window** or select an existing window. Pick a preset, starting days and times. For Friday 21:00–07:00, select Friday only. The end falls on Saturday. Windows may touch at their edges. Aegis identifies overlaps before you save.
3. Click the chart or choose a day and time under **Try a site**. Type one hostname. **Compare all windows** shows the matching rule. Predictions use your dashboard draft for normal hours, keep its exceptions throughout the week, and check all its site goals. The extension can have different settings.
4. **Undo week edit** restores up to 20 changes in this tab. Use **Export week → Download week file** before reloading. Open the file with **Open week**, review it and choose **Use this week**. The file includes times, days, preset IDs and catalog version. Keep it private if your routine is sensitive.
5. In Aegis for Chrome, Edge or Brave, select **Weekly schedule → Open week**. Review the draft with the browser's own site checks. Choose **Turn on schedule** or **Save schedule** to apply. Transfer your normal policy separately if needed. To bring an existing week back, use **Save week file** in the extension.
6. Signed in on the web, choose **Account copy → Check account** to review, save or delete one timetable. Changes from another device require a fresh review. Deleting an account copy leaves local files and active schedules intact.

The planner models local clock hours. A daylight saving change can shorten or extend a period. Browser sleep can delay a scheduled switch. Reopen the extension to check the current rules. Only the browser extension follows the weekly schedule.

## Check a list of sites

1. Open **Policy lab** in the dashboard or offline app. Try **Developer**, **Classroom** or **Design studio**, or select **Add sites**. **Use full catalog** loads the bundled list. **Use saved checks** appears when the draft contains goals.
2. Paste sites or open a UTF-8 text, CSV or TSV file of up to 256 KB and 500 distinct sites. Use one address per line. Optionally add a second column with `allow`, `block` or `check`. Quote URLs containing commas. For example,

   ```csv
   site,goal
   api.openai.com,allow
   chatgpt.com,block
   docs.openai.com,check
   ```

3. Choose **Check sites**. Aegis keeps normalized hostnames and goals in memory. Repeated addresses combine. Opposing goals require a decision. The lab does not contact the sites.
4. Select **Preview** to try a preset without changing the draft. Expand a site to inspect direct and inherited matches. **Apps** shows browser, desktop and Safari. **Rule files** compares the four other formats. Unknown means that the format cannot predict a result reliably.
5. **Compare fixes** tests existing checks and new goals against each policy. Review any exceptions and affected names. **Approve draft** updates your draft. It leaves installation for a separate decision. Check-only rows stay out of the draft.
6. **Summary** downloads counts only. **Private CSV** saves all hostnames and goals, including filtered rows, for reuse. Download it before leaving the lab. Keep private files on trusted devices.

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

## Compare a policy before importing

Open **Devices → Compare policies** in the dashboard or **Device center →
Compare policies** in the standalone planner. Try a sample or choose an Aegis
policy JSON file up to 256 KB.

1. Review category, strict mode, format, exception and site check changes.
   Search by hostname or service and filter for **High risk**, **Newly
   blocked** or **Newly allowed**. Compare the browser and desktop columns.
   Browser rules can affect additional subdomains beyond those shown.
2. Existing checks carry over. Resolve conflicts and transfer limits for
   both apps before selecting **Approve replacement**. If the draft changed
   while you reviewed it, select **Refresh comparison** and check again.
3. Approval changes only the draft. Use **Undo** to restore it or open
   **Set up & verify** to review transfer steps for each app.

## Apply and compare

Under **Devices → Set up & verify**, expand **Transfer steps** or **Review
issues** for your app. Send the private policy file only to a trusted device.

- **Browser** — [Install the extension](../extension/README.md). End any
  temporary pass or focus session and turn off the weekly schedule. Open
  **Import a policy or view proof**, select the JSON, review and apply.
  Select **Save local receipt**.
- **Mac and Windows** — [Open the desktop app](../desktop/README.md).
  Select **Import policy JSON** or start in **Guided setup** to check up
  to 100 sites and preview fixes. Saving a draft leaves installation for a
  separate review. Apply changes, approve the system prompt and select
  **Recovery → Save receipt**.
- **iPhone and iPad** — In the [signed developer preview](../ios/README.md),
  import via **Transfer** and resolve browser conflicts in **Checks**.
  Enable Aegis in **Settings → Safari → Extensions** (look under **Apps**
  if needed). In Aegis choose **Safari → Refresh status → Review changes →
  Apply to Safari**. Check reload status and test pages on the device.
  This covers HTTP and HTTPS requests in Safari only. Safari has no receipt.
  **Clear Safari rules** requests a separate reload. If it is unconfirmed,
  disable Aegis in Safari settings.

### Check receipts

Choose or drop up to 12 browser and desktop JSON receipts (4 KB each) in
**Set up & verify**. Aegis compares them locally with the current draft,
ignores duplicates and flags future timestamps and checks at least ten
minutes old. If rules differ, review catalog versions, exceptions, pauses,
passes, schedules and focus sessions. Apply changes and save fresh receipts.

Keep receipts private. Fingerprints may identify a policy. A receipt is an
unsigned snapshot, so matches cannot prove current access or count unique
devices. Test important sites separately. **Save summary** leaves out site
names, filenames, timestamps and fingerprints. Clear the receipts or close
the tab to remove them from memory.

### Allow one site temporarily

In Chromium, open **Allow one site temporarily**, check the blocked URL
and review a 5, 15 or 30 minute pass. It covers that exact hostname across
tabs. Reload after starting or ending the pass. Check the timer after sleep
because browser alarms can run late. See [pass limits](../extension/README.md#one-site-passes)
for protected sites, active sessions and schedules.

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

## Download several formats

With an export license, open **Exports → Download multiple formats**.
Choose compatible formats and select **Download ZIP**. Aegis excludes
formats with conflicting or unverifiable checks. For a reviewed account
copy in **Library**, **Verify and download ZIP** compares the server's bytes
with the expected archive before saving. Review the copy again if it changed.

Extract `aegis-rules.zip` to find the rule files, `manifest.json` and
`SHA256SUMS.txt`. Rules can reveal exceptions. Site checks stay out of the
ZIP. Use the matching file in a compatible tool. To transfer settings between
Aegis apps, use the private policy JSON.

## Verify an exported file

Select the same format in **Exports** and open **Check a downloaded file**.
Choose the original file. Aegis checks the exact byte length and SHA-256
locally. A change in line endings or a single edited character can cause
a mismatch. A policy JSON file and a receipt serve different purposes from
an exported filter list.
