# Changelog

All notable changes to the product and the rule pack.

## 3.1.0 preview — 2027-01-01

### Time finder
- Find uninterrupted time across a week of changing browser policies. Check up to 20 website goals, adjust a start by the minute and download a private calendar event.
- Compare the draft and examples, a Space file or up to six saved copies. Account comparisons read all selected revisions together and reject a stale selection without returning partial results.
- Try confirmed schedules in the Chromium extension, optional fixed desktop entries on Mac and Windows, and Space previews on iPhone and iPad.
- Open the offline edition directly from **Start here.html**. No terminal, calendar access or account is needed.

### Performance and verification
- Reuse policy lookups and delay expansion of desktop aliases until needed. Manually edited presets no longer hide a different scheduled policy with a stale ID.
- Test overnight windows, daylight saving changes, calendar privacy, saved copy comparisons, packaged app transfers and simulator workflows.
- Deploy the comparison migration in staging before enabling the new account operation. Existing local planners work independently.

## 3.0.0 preview — 2026-12-27

### Spaces
- Compare a saved policy and week with your draft. See new blocks, new access and where each website changes during the week.
- Take a single file across the offline edition, web app, Chromium, desktop and iOS. Review the whole switch before use and keep local site requirements.
- Save six spaces per library. Optional account copies use revision checks to prevent stale replacements and leave site checks on the device.
- Open the browser review in a full tab. Approve the policy and schedule together and review or save the previous setup.
- Preview any scheduled preset on desktop, iPhone or iPad and copy it into a draft. Only the browser extension automatically switches presets.

### Distribution
- Open **Start here.html** in the Aegis-offline CI artifact to try the planner, sample and test report without installing any software.

## 2.9.0 preview — 2026-12-25

### Week planner and quick navigation
- Try a day on the homepage, then plan a full week on the web or in the standalone offline app. Compare a site across all windows, check for conflicts and undo up to 20 changes.
- Transfer days, local times and presets between the planner and the Chromium extension. Review a week before activation. Optional account copies detect changes from other devices.
- Find tools, services and website predictions with ⌘K or Ctrl+K. Use the compact phone menu to reach every dashboard page.

### Everyday controls
- Save up to eight focus routines in the browser extension. Review each session before starting and see the remaining time at a glance.
- Compare presets, saved policies and recent edits from the desktop Protection screen. Review fixes, history and removal before applying changes.
- Compare up to 500 sites at once on iPhone and iPad. Preview fixes and undo a batch in one step. Safari activation still requires a signed build.

## 2.8.0 preview — 2026-12-21

### Policy lab
- Compare up to 500 sites across browser, desktop, Safari, hosts, AdGuard, dnsmasq and plain lists. Get predictions without visiting sites.
- Preview presets, preserve existing checks and review affected names before approving draft changes. Save a reusable private CSV or a counts-only summary.
- Use the same tools in the single-file offline planner. Verify up to twelve rule files at once in Device center. Licensed clients can request the five-format inventory for a saved account policy.

### Browser, desktop and iOS
- Schedule up to eight weekly policy windows. Review upcoming changes, overnight periods and per-site outcomes across the week. Existing schedules carry over after verification.
- Check up to 100 sites on desktop against the draft, installed rules and other hosts entries. Review fixes and export a summary without hostnames.
- Save, rename, compare, restore, export or remove up to ten local iPhone and iPad policies. Keep private checks and review Safari changes separately.

## 2.7.0 preview — 2026-12-17

### Device center
- Open Devices in the dashboard or download the standalone planner from the install page. Both can compare private policy files and check receipts locally.
- Review changes by site, service and risk for browser and desktop. Keep existing site checks when replacing the draft. Installation still needs separate approval.
- Compare up to 12 browser and desktop receipts with the current draft. Save a summary without site names, timestamps or fingerprints. Receipts are unsigned snapshots.

### Browser, desktop and Safari
- Allow one exact hostname in Chromium for 5, 15 or 30 minutes. End a pass early or check its status after waking the computer.
- Use guided setup on Mac and Windows to check up to 100 sites, preview fixes and review installation. Undo and redo up to 20 draft edits.
- Apply or clear Safari rules in the signed iPhone and iPad developer preview. Enable the extension in Settings and check reload status on the device. Other apps are unaffected.
- Match Safari rules against complete hostnames and their subdomains. Check generated lists with WebKit.

### Rule exports
- Licensed users can bundle compatible formats in one ZIP with a manifest and SHA-256 checksums. The dashboard verifies account archives against the reviewed copy before saving.

## 2.6.0 preview — 2026-12-16

### One policy for two apps
- Compare the current draft and every preset against the same site checks in the browser and on desktop. Rank working options by new exceptions or by catalog coverage.
- Review rule changes and individual results, then download a report without hostnames or share a private settings file.
- Open the standalone planner from a single HTML file. Import a policy, compare alternatives and save the result offline.
- See both predictions on Overview. A warning appears if another tab changed your saved draft or the browser cannot save your work.

### Browser, desktop and mobile
- Start a 25, 50 or 90 minute focus session with a preset and up to 20 extra sites. Add 15 minutes or finish early. The weekly schedule continues underneath.
- Check desktop rules against the last confirmed installation. Inspect up to 100 sites and review a repair before approving it.
- Follow phone and tablet setup from the install page. Import, review, edit and share private policies in the iOS companion preview. It does not filter iOS traffic.

### Account copies
- Verify the exact bytes of a reviewed export. A changed file stops the download and prompts a fresh review.
- Recheck private requirements when an account copy is open. A changed name or shared setting requires matching approval before retrying an upload.

## 2.5.0 preview — 2026-12-15

### Setup and everyday use
- Guided setup checks a batch of sites, previews proposed exceptions and shows which names would change before you save.
- Compare a browser or desktop receipt with your draft on this device. The dashboard flags stale receipts and differences in rules or catalogs.
- Undo and redo up to 20 workspace edits while the tab stays open. Filter the catalog by breakage risk or strict mode.
- Install the web app and open previously unvisited dashboard pages offline after the first successful download. A new build waits for existing tabs to close.

### Browser and desktop
- Schedule a browser preset by weekday and local time, including overnight hours. A manual pause takes priority.
- Customize categories, save ten named desktop drafts, compare changes, undo an edit and export settings. Recovery can save a receipt from a fresh system check.

### Exports
- Compare a downloaded rules file with the selected format locally.
- Licensed API clients can request file metadata, verify SHA-256 digests and skip unchanged downloads after authorization.

## 2.4.0 preview — 2026-12-06

### Apps
- Mac and Windows desktop app with policy presets, exceptions, installed-rule
  checks, and native administrator prompts. No end-user terminal commands.
- Bounded native helper manages an isolated system hosts section, preserves
  unrelated entries, and refuses malformed sections or conflicting edits.
- Mac DMG/ZIP, Windows setup executable, and browser-extension ZIP packaging.
  Desktop previews are unsigned; public release requires signing and validation.
- Platform installation page and app-first onboarding; imports move to Advanced.

### Policies and experience
- Redesigned landing page, interactive real-rule preview, and dashboard overview.
- Searchable service coverage, category-aware explanations, and batch checks.
- Validated policy backups with a review step before restore and reset controls.
- Allow exceptions now survive every download path and override child blocks.
- Lazy-loaded pages and a recoverable page-loading error screen.

### Browser extension
- Timed pauses (5/15/60 minutes), automatic resume, and explicit custom-block scope.
- Serialized updates and confirmed applied/error states with retry.
- A newer bundled pack supersedes an older cached pack; slow refreshes do not
  delay protection controls.

### Verification and dependencies
- Regression coverage for every policy's catalog domains and subdomains, native
  helper file safety, extension lifecycle, IPC validation, and installer tooling.
- Refreshed application dependencies and patched the packaging archive library.

## 2.3.3 — 2026-07-15

### Security
Pre-launch hardening from the security/legal audit (the launch-blocking legal
fixes shipped separately on 2026-07-15):
- **Zero-amount payments can no longer mint licenses.** The Stripe webhook now
  refuses to fulfill a checkout session whose `amount_total` is missing, zero,
  or negative — a 100%-off promotion code (or a future price misconfiguration)
  reports `payment_status: 'paid'` but must not grant a free lifetime license
  silently. Rejected sessions are logged and written to the audit trail. The
  decision logic is a pure, unit-tested helper (`api/_lib/stripe-events.ts`).
- **Rate limiting no longer keys on a spoofable header.** The client identity
  now comes from the platform-set `x-real-ip`, falling back to the *rightmost*
  `X-Forwarded-For` entry (appended by the nearest trusted proxy) instead of
  the caller-controlled leftmost one, so an attacker can't dodge limits by
  rotating a forged header. Unit-tested (`resolveClientIp`).
- **The extension requests no host permissions at all.** Dropped
  `host_permissions: ["<all_urls>"]` from the Enforcer manifest — block/allow
  `declarativeNetRequest` rules need none. Smaller install warning, better
  Chrome Web Store review posture, and an honest README claim to match.
- **Profile updates are column-scoped in Postgres.** Authenticated users can
  now update only `email` and `display_name` on their own profile row; the
  server-managed `stripe_customer_id` billing linkage is service-role-only
  (migration `20260715090000`, applied to production and verified via
  `information_schema.column_privileges`).

### Legal
- **EU/UK statutory withdrawal disclosure.** The refund policy now explains the
  14-day distance-selling withdrawal right, the immediate-performance consent
  (requested at checkout via a new pricing-card notice) under which it ends on
  download, and that the voluntary 14-day refund still applies regardless.

## 2.3.2 — 2026-07-11

### Added
- **Live backend.** The app now runs against a real production Supabase project
  (`aegis-ai-blocker`, ap-southeast-2): magic-link email sign-in works, all
  schema migrations are applied (profiles, lifetime licenses, payment events,
  devices, rule snapshots, audit logs, durable rate limiting — RLS throughout),
  and the security advisors were reviewed (one `search_path` hardening fix
  applied live and mirrored into `supabase/migrations/`).
- **Full-stack local dev.** A new dev-only Vite plugin
  (`scripts/vite-api-dev.ts`) mounts the Vercel serverless functions from
  `api/` directly on the dev server via the Environment API module runner —
  `npm run dev` now serves the SPA *and* `/api/health`, `/api/entitlement`,
  `/api/create-checkout-session`, `/api/stripe-webhook`, and `/api/export`,
  with env loaded from `.env.local` and hot re-transform when API files
  change. Production builds and deployed functions are untouched
  (`apply: 'serve'`).
- Launch checklist gains a **Local development** section (webhook testing via
  `stripe listen`, test card flow) and tracks Supabase setup progress.
- **One-command buy-flow verification** (`npm run verify:buy-flow`): creates a
  throwaway user via the Supabase admin API, exercises checkout-session
  creation, delivers a correctly HMAC-signed synthetic
  `checkout.session.completed`, asserts the license grant and the
  `/api/entitlement` flip, replays the event to prove idempotency, and cleans
  up after itself. Fails fast with a precise message when a required key is
  missing from `.env.local`.

## 2.3.1 — 2026-07-07

### Changed
- **A second, deeper layer of marketing motion** — same rules as 2.3.0 (no new
  dependencies; reduced-motion / touch / fine-pointer gated; no feature change):
  - **3D tilt** — spotlight cards now lean toward the cursor (a subtle ≤2.5°
    perspective tilt) on top of the radial glow, folded into the same single
    delegated pointer listener and reset the instant the pointer leaves.
  - **Magnetic CTA** — the hero "Get lifetime access" button is gently pulled
    toward the cursor and eases back on exit.
  - **Scroll-progress bar** — a thin teal→cyan bar across the top of the
    viewport fills as you scroll (transform-based, so it's cheap).
  - **Ambient section aurora** — the light content sections carry a faint,
    slowly-breathing teal glow so the white space has depth instead of sitting
    flat.

## 2.3.0 — 2026-07-07

### Changed
- **A ReactBits-inspired motion pass across the marketing site — no new
  dependencies.** Every effect is hand-built, GPU-cheap, and gated on
  `prefers-reduced-motion` / touch / IntersectionObserver support so content is
  never hidden behind an animation that can't run, and no existing feature
  changed:
  - **SplitText headlines** — hero and page-hero headings rise in word-by-word
    with a staggered entrance, keeping the teal→cyan gradient on the accent word.
  - **CountUp stats** — the hero and catalog coverage numbers animate up from
    zero the first time they scroll into view.
  - **Spotlight cards** — step, feature, coverage, catalog, pricing, and CTA
    cards now carry a soft radial glow that follows the cursor (one delegated
    listener; disabled on touch).
  - **Scroll reveal** — marketing sections fade and rise as they enter the
    viewport; this also activates the previously-inert `data-reveal` markers.
  - **ShinyText + button sheen** — a light glint travels across the "Every rule,
    in the open" CTA heading, and primary buttons get a subtle sheen sweep on
    hover.
  - A staggered cascade brings the hero eyebrow, copy, actions, mode pills,
    tester, and stats in on load.
- New reusable motion primitives live under `src/components/motion/`
  (`useInView`, `useScrollReveal`, `CountUp`, `SplitText`, `ShinyText`).

## 2.2.0 — 2026-07-06

### Added
- **Self-updating rule pack in the Aegis Enforcer extension.** The service
  worker now refreshes `rules/pack.json` from this repository (GitHub raw,
  `main` branch) on a 6-hour `chrome.alarms` schedule, so newly catalogued AI
  domains start getting blocked without waiting for a store update. Every
  remote — and every stored — pack passes through a new validation gate
  (`extension/pack-validate.js`) before it can touch enforcement: malformed
  entries are dropped, domains are canonicalized (protocol/`www.`/port/path
  stripped, strict hostname grammar), and hard caps bound the ruleset
  (≤20 policies, ≤500 services, ≤50 domains per service, ≤2000 total domains)
  so a corrupted or hostile download can never balloon the rules or crash the
  worker. Anything that fails validation is discarded and the bundled pack
  keeps enforcing; network errors are swallowed the same way. 16 new unit tests
  (`pack-validate.test.ts`) cover canonicalization, garbage rejection, caps
  under an oversized hostile pack, never-throws on adversarial shapes, the
  size-cap streaming reader, the version-downgrade guard, and the end-to-end
  validated fetch — the suite is now 109 tests.
- **Per-domain exceptions in the extension popup.** The same *always allow* /
  *also block* overrides the dashboard has, now editable right where
  enforcement happens. Domains render as removable chips, input is validated
  with the shared `toValidDomain`, allow wins on conflict, and adding a domain
  to one list removes it from the other. Enforcement re-compiles instantly.
- **Pack status + manual refresh in the popup.** A footer readout shows the
  active pack version and freshness ("bundled", "refreshed 2h ago"), plus a ↻
  button to fetch the latest pack on demand — failures keep the current pack
  and say so ("offline — kept current pack").
- **Real extension icons.** `extension/icons/icon-{16,48,128}.png` — the Aegis
  shield on a teal→cyan gradient — generated deterministically by a
  dependency-free PNG encoder (`scripts/generate-extension-icons.mjs`, ~160
  lines: hand-rolled IHDR/IDAT/IEND chunks, CRC32, zlib deflate, supersampled
  SDF drawing). Wired into `manifest.json` (`icons` + `action.default_icon`),
  clearing the last blocker for Chrome Web Store submission.

### Hardened
Following an adversarial review of the self-update path, the remote-pack
pipeline was tightened against a compromised or misbehaving source:
- **Size cap on remote fetches.** Pack downloads are refused if they exceed
  1 MB (the bundled pack is ~15 KB). The body is streamed and abandoned the
  moment the byte count crosses the cap, so a lying `Content-Length` or a
  multi-gigabyte payload can no longer be buffered into the worker's memory.
  Applies to both the 6-hour background refresh and the popup's manual refresh.
- **Downgrade protection.** A fetched pack is stored only when its version is
  newer than (or equal to) the one already in force, so a rolled-back or
  hostile older pack can't quietly shrink your coverage. Versions are compared
  as their date-stamped strings.
- **Fail-safe rule compilation.** `declarativeNetRequest.updateDynamicRules`
  is now wrapped in try/catch; a transient API or limit error is logged and the
  previous rules are left intact instead of the apply failing silently.
- **Race-free popup edits.** Adding an exception or removing a chip disables its
  control until the storage write lands, closing a read-modify-write window
  where two fast clicks could clobber each other's changes.

### Changed
- Extension manifest gains the `alarms` permission (for the refresh schedule)
  and is now versioned in lockstep with the product (2.2.0).

## 2.1.0 — 2026-06-23

### Added
- **Live browser enforcement — the Aegis Enforcer extension (`extension/`).**
  Aegis no longer only *exports* blocklists you import elsewhere; it can now
  *enforce* your policy itself. A Manifest V3 browser extension compiles your
  chosen policy + exceptions into Chrome `declarativeNetRequest` rules and blocks
  AI services live, updating the instant you switch modes or pause. Its rule pack
  (`extension/rules/pack.json`) is generated from the same `ai-services.json` as
  the website and exports, so web, exports, iOS and the extension can never
  drift. The enforcement engine (`extension/enforce.js`) is pure and unit-tested
  (8 tests): strict-no-AI blocks everything, Focus leaves coding tools reachable,
  allow-exceptions override blocks, pause enforces nothing, and the compiled DNR
  rules carry unique ids with allow-over-block priority.

### Changed
- **Redesigned the marketing site around an interactive "containment field"
  hero.** A hand-rolled canvas (no libraries) drifts real AI domains through
  dark space; they are deflected at a glowing boundary ring around your
  headline and flash red as they are blocked — a literal picture of "decide
  where AI is allowed." It reacts to the cursor, pauses when the tab is hidden,
  and renders a single settled frame under `prefers-reduced-motion`. Paired with
  a monospaced instrument-readout eyebrow, a frosted sticky nav, gradient CTAs,
  glassmorphic panels, gradient-accented belief cards, card hover lifts, and a
  dark-gradient CTA band. The canvas is purely decorative and takes no pointer
  events, so content is never hidden or blocked behind it.
- **"Mission control" art direction across the marketing site.** A fixed HUD
  perimeter bezel with corner brackets and a live readout
  (`AEGIS · PERIMETER ACTIVE · N DOMAINS CONTAINED`); a scrolling marquee ticker
  of AI domains being blocked under the hero; an additive reticle cursor that
  locks onto interactive elements (desktop only — the native cursor is never
  hidden); oversized outlined `01 / 02 / 03` editorial numerals; `// label`
  code-comment section eyebrows; an animated teal→cyan gradient headline accent;
  and a faint film-grain overlay. All marketing-only (the dashboard stays clean),
  pointer-events-free, and disabled on touch / `prefers-reduced-motion`.

### Added
- **Domain exceptions.** Override any policy per domain. *Always allow* keeps a
  domain reachable even when its category (or strict mode) would block it — e.g.
  "block all AI except GitHub Copilot for work." *Also block* adds your own
  domains on top of the pack. Allow wins on conflict; both lists persist with
  your other settings and are validated and normalized on the way in.
- Exceptions flow into **every export**: AdGuard (`@@||domain^`), dnsmasq
  (`server=/domain/#`) and Safari (`ignore-previous-rules`) get real allow rules
  that override a broader parent-domain block; hosts and plain lists annotate
  any exception they can't express, rather than dropping it silently.
- The live domain checker now reflects your exceptions — an allowed domain reads
  *Allowed by your exceptions*, a custom-blocked one reads *blocked by a custom
  rule*.
- `toValidDomain` validation so only plausible hostnames enter the exception
  lists; 21 new unit tests covering the engine, exports, checker, and storage.

### Honesty note
- Allow exceptions are exact/parent-domain DNS rules — they're as honest as the
  rest of the pack. Where a format can't express an allow rule (hosts, plain),
  the export says so instead of pretending.

## 2.0.0 — 2026-06-13

Aegis is now a policy engine for intentional digital boundaries, not just a blocker.

### Added
- **Policy modes.** Choose a value — Strict no-AI, Focus, Child-safe, School exam,
  Workplace compliance, Creative tools allowed, Research allowed/chat blocked — and
  Aegis sets the rules. Manual tuning shows as a "Custom" policy. Your choice persists.
- **Explainability.** Every domain check now answers *why*: which service, which
  category, exact vs. parent-domain match, and strict-only status.
- **Trust metadata.** Every service carries a breakage-risk label (low/medium/high),
  a last-verified date, and side-effect notes for domains that overlap non-AI tools.
- **Public Catalog page** (`/catalog`) — searchable, every rule in the open, with
  stewardship stats. The "maintained garden", not a black box.
- **Philosophy page** (`/philosophy`) — the reframe, and an honest line on what is
  enforced today (block) versus the roadmap (warn, delay, schedule, rituals — these
  need an always-on agent).

### Changed
- New claim: "Decide where AI is allowed in your life." Home reframed around values.
- The Protection page leads with policy modes; the rule tester is now an explainer.

### Honesty note
- Warn/Delay/Schedule friction levels and notification-driven rituals are intentionally
  **not** shipped as toggles, because a static blocklist cannot enforce them. They are
  on the roadmap behind the active agent (e.g. the iOS Network Extension).

## 1.4.0 — 2026-06-13

### Changed
- The dashboard is now four focused pages with working sidebar navigation:
  Setup (guided three-step onboarding with inline sign-in), Protection
  (category toggles with expandable service lists and the rule tester),
  Blocklists (export formats with per-format guidance), and Account.
- Each dashboard page fits a single screen; the marketing footer no longer
  renders inside the app.
- Your category, strict mode, and format choices now persist across visits.

### Removed
- The illustrative "example activity" panel — real controls only.

## 1.3.0 — 2026-06-12

### Added
- Support, Changelog, and Security are now pages on the site itself instead of
  GitHub links; the changelog page renders this file directly.
- Wider desktop layout so the site fills modern screens.

## 1.2.0 — 2026-06-12

### Added
- Installable PWA: web app manifest plus an offline service worker, so the
  dashboard installs to a home screen and loads without a connection.
- `GET /api/export` — authenticated, audit-logged rule downloads for licensed
  accounts, built for automation (curl, router cron jobs, Shortcuts).
- The marketing site is now multi-page: a compact home plus dedicated
  /features, /pricing, and /faq pages with per-route titles and descriptions.

### Changed
- Domain matching now uses a suffix trie (O(labels) per lookup instead of a
  linear rule scan), keeping the tester and exports instant at any pack size.

## 1.1.0 — 2026-06-11

### Added
- iOS rule data is now generated from the shared rule pack (`RulePackData.generated.swift`),
  so web and iOS can never drift apart.
- Live domain checker on the landing page — runs entirely in the browser.
- `/.well-known/security.txt` (RFC 9116) and this changelog.

## 1.0.0 — 2026-06-11

### Rule pack 2026.06.11
- Expanded from 45 to 73 services (118 default domains, 126 strict): added DeepSeek, Qwen, Kimi,
  Pi, Manus, Janitor AI, QuillBot, Grammarly (strict), Genspark, Andi, iAsk, Komo, Lovable, Bolt,
  v0, Devin, Tabnine, Augment, Sourcegraph (strict), Sora, Luma, Pika, Kling, Hailuo, HeyGen,
  Black Forest Labs, Krea, Recraft, Civitai, Adobe Firefly, Google Labs, NotebookLM, Azure OpenAI,
  xAI API, Cohere, Groq, Together, Fireworks, Cerebras, OpenRouter, Vertex AI (strict),
  Ollama (strict), LM Studio (strict).

### Added
- Marketing landing page with pricing, FAQ, and live coverage stats.
- Privacy Policy, Terms of Service, and Refund Policy pages.
- Checkout return flow that polls entitlement until the Stripe webhook lands.
- Automatic license revocation on Stripe refunds and disputes.
- Durable cross-instance rate limiting backed by Postgres.
- Server-only audit log of license activations, refunds, and revocations.
- Structured JSON API logging with secret/PII redaction and request IDs.
- `/api/health` liveness endpoint for uptime monitoring.
- Content-Security-Policy and HSTS headers on all responses.
- Vitest test suite (39 tests) and GitHub Actions CI with npm audit and gitleaks.
- Dependabot updates for npm and GitHub Actions.
- SEO metadata, robots.txt, SPA routing, immutable CDN caching for assets.
- Source-available LICENSE.

### Security
- Webhook idempotency hardened against duplicate-delivery races.
- Payment intents recorded on licenses so refunds map without trusting client input.
