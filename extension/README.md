# Aegis Enforcer for Chromium

## Install and use

Download the preview ZIP from the repository's installer workflow, extract it, open the browser's Extensions page, enable Developer mode and use **Load unpacked** on the folder containing `manifest.json`. Pin Aegis. The public store listing still requires review.

The first policy is Strict no-AI. Select **Policy** in the quick links to jump to the preset list. **Check a site**, **Find time**, **Schedule** and **Proof** open the corresponding tools. Pick a preset, or import a v1 Aegis JSON backup under **Import a policy or view proof**. Review additions and removals first. Import resumes the policy and preserves existing local requirements. A different catalog version, unknown categories, conflicting requirements, malformed or overlapping entries or a list over 500 hosts prevents import. Custom policies use the category selection and strict setting in the backup.

**Check a site** evaluates a hostname locally without visiting it. A parent block also covers its subdomains. A higher-priority allow exception applies to its named host and descendants. The editor shows the actual scope before you add one. For compatibility, an exception starting with `www.` uses the base domain. Requirements preserve the exact hostname. A browser exception cannot override an operating-system or network filter.

Choose **Must keep working** or **Must stay blocked** to check the candidate policy and future updates. These are tests only. A failed check keeps the previous browser rules and lets you review exceptions or discard pending edits. A pause keeps explicit custom blocks in place. Timed pauses recover on browser startup. An assertion that would fail during a pause or after resuming prevents that change.

## Time finder

Choose **Find time** at the top of the popup to plan a period when every site meets your goals. To leave the planner open, choose **Open fresh tab** before entering sites. The new tab starts empty.

1. Enter one hostname or web address per line under **Keep available** or **Keep blocked**. You can leave either list empty. Enter up to 20 distinct sites in total. **Use saved checks** appears when your existing requirements fit. You can also start from a result under **Check a site**.
2. Set a duration from 1 to 1,440 minutes. Choose any time, daytime, overnight or custom local hours. A range like 21:00–02:00 extends into the next day. Aegis checks the remaining time today and the next six local dates. Every minute must satisfy all the goals, even if your scheduled preset changes during that time.
3. Choose a day, then a period if several fit. Adjust the start with the slider or arrow keys. Expand **Why this time works** to inspect the rules for each part of the interval. If no period fits, review any conflicts or try a shorter duration or wider hours when offered.
4. Choose **Download calendar file** and open `focus-time.ics` to review the event in your calendar. It contains a private “Focus time” event with absolute start and end times. Check your calendar’s sharing settings before saving. The file omits site names and policy details. It schedules no browser changes.

Search uses the confirmed personal browser policy, enabled weekly schedule and exceptions. It checks installed rules again before exporting. Pauses, focus sessions, temporary passes, pilot pairing, unconfirmed changes and unsaved schedule edits prevent a search. Close the dialog to clear your inputs. No sites are visited, uploaded or added to your saved checks. A matching time predicts only Aegis browser rules. A sleeping computer, other filters, or later edits can change actual access. Refresh the search after a change.

## Spaces

Move a normal policy and its weekly schedule together. Choose **Spaces** in the popup. To keep the review open while switching apps, choose **Open Spaces in a tab** before selecting the file.

1. Open **Save current space** to make a private copy of your current setup. Name it, review the included exceptions and choose whether to include private site checks. **Download space** creates an `aegis-space.json` file. It contains the normal policy, exceptions and enabled hours. Temporary passes, pauses, sessions, saved routines, disabled hours, receipts and edits in progress stay out.
2. Select **Open space** and choose a space from another profile or the Aegis planner. Opening the file only previews it. Compare new and removed block and allow rules under **Changes right now** and **Normal hours**. Expand **Weekly schedule** to compare each day and inspect the proposed windows. **Try a site before applying** predicts what happens now and in each period without contacting that site.
3. Your local checks carry over. A failing check in normal hours or any window prevents approval. Review conflicts, update the policy or file, then reopen it. Opening a space requires a confirmed policy, no active pass or focus session and no unsaved schedule edits.
4. **Apply space** resumes protection and replaces your normal policy, exceptions and weekly schedule together. A schedule in the file replaces saved hours. A file with no schedule turns scheduling off and keeps previous hours as an inactive template. The extension reads the rules back before saving the new settings. An old review cannot replace a newer edit. Reload affected tabs after approval.
5. **Review previous setup** lets you bring back the previous normal policy and schedule while the popup stays open and the revision is current. Approve after checking the differences. This keeps current site checks, including those added by the import. For later recovery choose **Save current setup before switching** during review. That backup includes private site checks. Setups over 256 KiB cannot use the file backup or previous setup shortcut.

Only use files from people you trust. A space can change which sites are blocked or allowed, including subdomains. Keep files private since names, hours and exceptions can reveal your activity. A space must match the installed rule pack and fit the 256 KiB limit. For a standalone week without personal site data, use [Transfer a week](#transfer-a-week).

## One-site passes

1. Choose **Allow one site temporarily**. Paste a blocked URL under **Check a site**. Aegis shows the exact hostname and any parent block without visiting the site.
2. Choose **5**, **15** or **30 min** and review the scope. For example, a pass for `www.example.com` allows HTTP and HTTPS requests to that hostname on any port, from any tab. It leaves `example.com`, `api.example.com` and `news.www.example.com` unchanged. A site can still need other blocked hosts to work.
3. Select **Allow for … min** and reload the page. The toolbar shows **1×**. Open Aegis to check the countdown or **End pass** early. Reload affected tabs after the pass ends. Already loaded content can remain visible.

A pass needs a verified, running policy. Aegis refuses passes for **Must stay blocked** names and their descendants, during a focus session, while pairing or connected to a pilot, or across a weekly schedule change. End the current pass before starting another, editing your rules, importing, using undo or starting a session.

The original blocking rules stay installed. Aegis adds one [Chromium session rule](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) and keeps the hostname in browser-session storage. Closing the popup leaves the timer running. Quitting the browser ends the pass. Only the deadline and an updated rule receipt are written to local settings. No URL paths or queries are saved. The receipt fingerprint includes the temporary rule, so compare again after the pass ends.

Chromium can [delay alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms), particularly during sleep. Open the popup after waking to recheck access. Aegis attempts to remove an overdue, unverified or conflicting pass and checks the browser rules again. If removal is unconfirmed, use **Retry applying rules** or quit and reopen the browser.

## Focus sessions

1. Open **Focus session**. Choose 25, 50 or 90 minutes. Select a preset to add to the current policy, or choose **Only my extra sites**.
2. Optionally paste up to 20 extra sites, one per line. Aegis keeps hostnames only. Each one covers its subdomains, so `www.example.com` covers `news.www.example.com` and leaves `example.com` alone. Saved allow exceptions keep priority. A site already covered by an exception cannot become a temporary block.
3. Expand the preview to inspect added domain rules. A session can only add blocks to the policy currently in effect. If your existing rules already cover every site, the timer still works. Your normal and scheduled rules must each pass your site checks independently, so adding a temporary block cannot satisfy a permanent requirement.
4. Select **Start session**. The timer keeps running when the popup closes. Use **+15 min** to extend the session up to four hours total or **End session** to finish early. Weekly windows continue to switch underneath the session. At the end, Aegis removes the extra rules and checks the normal or scheduled policy due at that time.
5. Resume a paused policy before starting. End a session before pausing, switching the normal preset, changing the weekly schedule, importing a policy, using undo or approving a pilot assignment.

Session sites and the deadline stay in browser-local storage until the session ends successfully. The receipt includes a fingerprint of the effective rules. A dashboard comparison can differ while a session is active. Recheck after it ends and reload affected tabs. Sleeping devices can delay alarms. Aegis recalculates on startup and when the popup opens, and retries a failed expiry. If the status says changes were not applied, inspect the error and retry before relying on the result.

## Saved focus routines

1. In **Focus session**, set the length, optional extra preset and any extra sites. Select **Save routine**, enter a unique name up to 36 characters, then confirm. This saves a reusable setup in this browser profile. The timer and installed rules stay unchanged.
2. Choose any of the eight saved routines to load it into the editor. Review the extra blocks and current site checks. A changed preset, new exception or conflicting requirement can prevent a previously valid session from starting. Choose **Start session** to apply it. The dial shows the time remaining. Starting a session with unsaved edits uses them once.
3. To rename or update a routine, select it, make any changes and choose **Edit routine → Save changes**. Use **Edit routine → Delete** to remove it after confirmation. **New session** clears the editor. If another popup changes the library, select the routine again before saving.
4. A routine contains only its name, length, preset and canonical extra hostnames. Hostnames retain an explicit www prefix. Paths and query strings from the site field are discarded. A saved routine stays local after the session ends until you delete it or remove the extension. Avoid sensitive routine names. Routines are absent from receipts, week files and pilot reports.

## Weekly schedule

1. Choose your normal policy for hours outside the schedule. Open **Weekly schedule**. To explore a four-window example, choose **Try a sample** in an empty planner. Nothing changes until you save.
2. Select a numbered window, choose a preset and edit its starting days and local times. Use **+ Add window** for another period, up to eight. New windows start in a free gap. The chart shows all seven days and stripes the selected hours.
3. Check the next switch and **Upcoming changes**. Expand the selected window’s rule changes to compare it with normal hours. Scheduled presets replace the normal policy. A narrower preset can remove blocks.
4. Choose **Turn on schedule** or **Save schedule**. Under **Check a site**, enter a hostname and expand the weekly comparison. It predicts the result and matching rule for normal hours and every saved window. A temporary pass, focus session or pause can affect the current result.
5. **Turn off** restores the normal selection, subject to any pause. The planner keeps your last saved hours in this profile for reuse. Choose **Forget saved hours** to delete them. Closing the popup drops unsaved edits.

Friday from 22:00 to 02:00 ends on Saturday morning. A second window may start at 02:00. An earlier start on Saturday conflicts, even if both periods use the same preset. Aegis refuses overlapping windows and identifies the weekday and time. An existing 2.7 schedule carries over as one window after a successful rule check.

Exceptions and site checks apply throughout the week. The normal policy and every scheduled preset must pass before Aegis accepts an edit or catalog update. **Pause policy** takes priority and resuming selects the preset due at that time. End a session or pass before editing the schedule. Turn scheduling off before importing, approving a pilot assignment or using policy undo. If an edit fails, check the warning and use **Retry** or **Discard edits**.

The schedule follows the computer's local clock. Skipped local minutes do not occur and repeated ones can run twice. Chromium can defer alarms while asleep. Aegis recalculates on startup, popup open, boundary alarms and a half-hour timing check while scheduling is on. After travel or sleep, open the popup to confirm the active preset and rule readback. Existing pages can require reloading.

### Transfer a week

Choose **Save week file** to download the displayed editor hours as `aegis-week.json`, including valid unsaved changes. Open it in the Aegis week planner or another Aegis extension with the same catalog version. Week files describe start days, local times and preset IDs. They omit your normal policy, exceptions, site checks and routines. Hours can reveal your work schedule, so share them carefully.

Select **Open week** to review a week file locally. Aegis checks the file format, size (8 KiB maximum), catalog version and window overlap. Choose whether to replace any unsaved hours. Check the upcoming switches and each window’s changes against your normal policy. The extension applies local exceptions and checks. **Turn on schedule** or **Save schedule** is a separate step. Until then, installed rules and saved hours stay unchanged.

## Check and recover

After a change Aegis reads Chromium's dynamic and session rules back and compares every semantic field against the candidate. The popup provides an exportable local receipt containing the revision, check time, kind, pack version, pack fingerprint and installed rule fingerprint. Protect these fingerprints as potentially identifying information. Readback establishes the installed rules for this extension profile. Use a separate controlled request to confirm an actual connection. Existing tabs may need reloading.

**Undo last change** recompiles the previous snapshot for the same pack, checks the expected fingerprint and records a new revision after readback. Expired pauses cannot be restored. On failed readback or a status write error, Aegis attempts to restore and recheck the earlier browser rules. If it cannot verify them the popup reports uncertainty. **Retry** reconciles the selected policy with the browser.

Removing the extension removes its browser rules and local settings. Desktop hosts-file entries need separate removal in Aegis Desktop.

## Privacy and permissions

Aegis requests declarative network rules, local storage and alarms. It needs no host, tab or history permissions. The popup does not transmit pasted URLs, local requirements or browsing history. The optional pilot page requires explicit pairing with an operator-chosen dashboard. It exchanges a public key, pairing data and assignments, and reports the revision, status, adapter version, timestamp and artifact digest on a decision. Disconnect and revoke the profile on the dashboard to end pairing. This leaves the installed rules unchanged.

Support and issue reporting are available at [GitHub Issues](https://github.com/Sebby1770/aegis-ai-blocker/issues). Remove private names, keys and receipts from public reports.

## Signed catalog operations

This preview trusts the bundled catalog. The offline trust map in `config.js` is empty, so unsigned downloads and legacy cached packs cannot replace it. An operator can enable the signed channel as follows.

1. Generate an Ed25519 private key offline. Keep it outside the checkout. Run the catalog review and regenerate the bundled pack. On an isolated signing machine run `node scripts/sign-extension-pack.mjs <offline-key.pem> <key-id> <counter> <ISO-expiry> <minimum-client-version> <new-output.json>`. This creates a new envelope and prints only public key material.
2. Verify the public key independently. Pin the raw base64 key by ID in `RELEASE_KEYS` in a reviewed extension build and distribute that build through a trusted channel. Publish the envelope at the fixed HTTPS URL in `config.js`. Retain the signed envelope and exact pack by SHA-256 for recovery.
3. With a key pinned, a six-hour alarm or manual check fetches a bounded envelope without credentials. The worker verifies its Ed25519 signature, payload SHA-256, schema, client minimum, expiry, increasing sequence, catalog version, limits, required hosts and Chromium readback before promotion. An installed signed pack can continue offline after its distribution expiry. A newer bundled version takes priority.
4. For key rotation, ship both trusted public keys, switch to the new signer and then retire the old key in a further trusted extension update. For revocation, remove the compromised key and ship an independently trusted bundled pack. To restore earlier rule content, publish the reviewed known-good rules under a newer catalog version and a higher signed counter.

## Maintainer checks

Run `npm run generate:rules`, `npx vitest run extension`, `node scripts/test-chromium.mjs`, `node scripts/test-extension-popup.mjs` and `npm run package:extension`. The browser tests use fresh Chromium profiles. The archive uses an explicit file allowlist, fixed file timestamps and a SHA-256 sidecar. Compare repeat builds on the same platform. PowerShell and Unix ZIP tools can encode archives differently.
