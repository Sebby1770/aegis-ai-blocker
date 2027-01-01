# Aegis AI Blocker

[![CI](https://github.com/Sebby1770/aegis-ai-blocker/actions/workflows/ci.yml/badge.svg)](https://github.com/Sebby1770/aegis-ai-blocker/actions/workflows/ci.yml)

Aegis helps people block AI services while keeping the tools they need available.
Choose a policy, list the sites that must work or stay blocked, and see which
rules affect them before changing a browser or computer.

**[Start with guided setup](docs/guided-setup.md)** · [See the test results](docs/impact-review.md) · [Install desktop apps](desktop/README.md) · [Browser extension](extension/README.md) · [Backend setup](docs/backend-pilot.md)

## Try Aegis 3.1 without a terminal

Download **Aegis-offline** from a successful [CI run](https://github.com/Sebby1770/aegis-ai-blocker/actions/workflows/ci.yml).
Extract it and open **Start here.html**. Choose **Find a time**. The planner
runs on your device without signing in or changing installed rules.

### Find an uninterrupted hour

1. Keep the **Code** example. It looks for an hour when Cursor is available and ChatGPT stays blocked.
2. Pick a day and adjust the start. **Why this works** shows which rules apply, even if a session spans multiple policies.
3. Try **Compare saved Spaces** to see which of your own setups fits. **Save to calendar** creates a private `.ics` event called *Focus time*. It contains no site names. Open the file in your calendar to confirm it.

[Time finder](docs/guided-setup.md#find-a-time) checks your chosen browser schedule. It does not read your calendar or visit the sites. The Chromium extension can use its confirmed schedule. Mac and Windows can also include the last checked Aegis desktop entries. The iPhone and iPad preview works from a Space.

### Preview a Space

Open **Spaces**, choose **Studio** and compare `cursor.com`. In a fresh preview, the browser
would allow 76 hours a week instead of 46. The timeline shows 33 newly allowed
hours and three newly blocked hours. Select a different site or inspect the
first change for any affected catalog domain.

- **[Spaces](docs/guided-setup.md#switch-spaces)** · Save a policy and week together. Try three examples, open a file or use your draft. Review the switch and undo it in one step.
- **[Browser](extension/README.md)** · Apply a Space after checking every period. Compare rules and schedules in a full tab and keep a copy of your previous setup.
- **[Mac and Windows](desktop/README.md)** · Compare the browser schedule with installed desktop entries and copy one window to your draft. Installation still requires approval.
- **[iPhone and iPad](ios/README.md)** · Inspect a week, see the next change for a site and review one policy before saving. Safari activation requires a signed build.

### More ways to plan

- **Quick Find** · Press ⌘K or Ctrl+K in the dashboard to jump to a tool, search the catalog or preview a website.
- **Week planner** · Try three templates, review overnight windows and compare site checks across the week. Keep the file offline or [save a copy to an account](docs/backend-pilot.md#week-plans).
- [Policy lab](docs/guided-setup.md#check-a-list-of-sites) · Paste or import up to 500 sites and compare three apps and four rule files. Export counts without private site names.
- [Browser extension](extension/README.md#weekly-schedule) · Review a week file before activating it. Save up to eight focus routines and watch the session countdown.
- [Mac and Windows](desktop/README.md) · Review installed entries, switch drafts and inspect up to 20 recent edits. Preview fixes before approving installation.
- [iPhone and iPad](ios/README.md) · Import up to 500 sites in Policy Lab, compare presets and review proposed exceptions before saving. Applying rules to Safari requires a signed developer build.
- [File verification](docs/policy-history.md#verify-multiple-files) · Identify matching files even after renaming. Compare account checksums while keeping file contents local.

The Focus example shows why checking matters. A Chromium rule for `openai.com`
also matches `api.openai.com`. A desktop hosts file needs a separate entry for
that name. Aegis shows the source of the block, previews an exception's scope
and lets you undo a change. Each service lists its breakage risk and review date.

## What's in the repository

- a Manifest V3 extension that applies and verifies Chromium browser rules
- Mac and Windows apps that manage exact hosts entries with administrator approval
- a React/Vite marketing site + web dashboard (home, philosophy, catalog, features, pricing, FAQ,
  legal pages, and a policy dashboard with a saved policy library)
- an installable PWA: offline-capable dashboard via a web app manifest and service worker
- Vercel serverless API routes for Stripe Checkout, signed webhooks, entitlements, authenticated
  rule exports, optional account backups, and health checks
- a Supabase Postgres schema with row-level security, audit logs, and durable rate limiting
- generated DNS/blocklist exports (AdGuard/uBlock, hosts, dnsmasq, plain, Safari content blocker)
- per-domain exceptions: *always allow* a domain through a blocking policy (e.g. keep Copilot for
  work) or *also block* your own — rendered as real allow rules where the format supports them
- a SwiftUI policy editor and optional Safari content blocker for iPhone and iPad

Honesty is part of the product: no static app can block "all AI" forever. Aegis blocks the curated
services in its rule pack and updates that pack as new AI services appear.

## Install and use the app

Aegis now includes dedicated **Mac and Windows desktop apps** and a browser
extension. Choose a policy and turn protection on through buttons and standard
OS permission prompts — no terminal setup for end users. Desktop installers and
an extension ZIP are produced as preview artifacts; see [desktop/README.md](desktop/README.md)
for installation, coverage limits, and the remaining signing/release steps.

The web `/install` page guides users by platform. Manual imports remain available
under Advanced. The dashboard also includes searchable service coverage, single
and batch domain checks, and JSON policy backup/restore with an import preview.

**Library** keeps the last ten named policies in this browser. Selecting **Account**
and saving explicitly stores a separate copy, including domain exceptions, in
Supabase. Review changes before restoring or delete a saved copy at any time.
Before deploying the new API, validate the December history, payment, optional schedule, Spaces and pilot
migrations in staging. Follow the [deployment order](docs/backend-pilot.md).
The optional single-account browser pilot is disabled by default.

Licensed clients can pass a saved account policy UUID to
`GET /api/export?policyId=<uuid>` with a bearer token. The server applies its
categories, strict mode, exceptions and preferred format against the current rule
pack. Supply `format` to override the file type. Supplying `strict` with a saved
policy is rejected. Unknown and other accounts’ policy IDs both return 404.

Add `metadata=1` to the query to receive the schema version, format, pack
version, UTF-8 byte length, SHA-256 hex digest and emitted block and allow
counts. The metadata omits hostnames and account identifiers. Hosts files emit
two block lines per hostname. Plain and hosts files have no allow directives.
Each response has its own quoted SHA-256 `ETag`. Send that value in
`If-None-Match` on the same authorized request to skip an unchanged body.
Use a strong `If-Match` with the file's quoted digest to require the bytes
you reviewed. A mismatch returns HTTP 412 after authorization and ownership
checks. A metadata ETag applies only to the metadata JSON. The dashboard
also verifies the returned file, pack version and ETag before saving.
A successful download includes a `Content-Digest` header. Checksums describe
the bytes delivered and cannot establish who produced the policy.

For a ZIP, use `GET /api/export?policyId=<uuid>&kit=hosts,safari`. See
[licensed exports](docs/policy-history.md#licensed-exports) for valid combinations.

## Architecture

```text
Browser (React SPA)                 Vercel serverless API            Third parties
┌───────────────────────┐          ┌──────────────────────────┐     ┌──────────────┐
│ /        home         │  bearer  │ POST /api/create-        │────▶│ Stripe       │
│ /features /pricing    │  token   │       checkout-session   │     │ Checkout     │
│ /faq     marketing    │─────────▶│ GET  /api/entitlement    │     └──────┬───────┘
│ /app     dashboard    │          │ GET  /api/export         │            │ signed
│ /privacy /terms       │          │ GET  /api/health         │            │
│ /refunds legal        │          │ POST /api/stripe-webhook │◀───────────┘ webhook
└──────────┬────────────┘          └────────────┬─────────────┘
           │ magic link                         │ service role (server-only)
           ▼                                    │
┌───────────────────────┐                       ▼
│ Supabase Auth         │          ┌──────────────────────────┐
└───────────────────────┘          │ Postgres + RLS           │
                                   │ profiles, licenses,      │
                                   │ payment_events,          │
                                   │ audit_logs, rate_limits  │
                                   └──────────────────────────┘
```

Trust boundaries:

- The browser can sign in, start Checkout, and read its own entitlement. Nothing else.
- Licenses are written only by the webhook handler after Stripe signature verification.
- Refunds and disputes revoke licenses automatically through the same signed webhook.
- The Supabase service-role key, Stripe secret key, and webhook secret are server-only and never
  carry a `VITE_` prefix.

Full details: [docs/architecture.md](docs/architecture.md).

## Development

```bash
npm install
npm run dev
```

Full verification (rules, lint, typecheck, tests, build):

```bash
npm run verify
```

Other scripts:

| Script | Purpose |
| --- | --- |
| `npm test` | Run the Vitest suite |
| `npm run generate:rules` | Regenerate `rules/generated/` from the rule pack |
| `npm run typecheck:api` | Typecheck the serverless API |
| `npm run audit:deps` | Fail on high-severity dependency vulnerabilities |

CI runs all of the above plus a gitleaks secret scan on every push and pull request, and Dependabot
keeps dependencies current.

## Production setup

Follow [docs/launch-checklist.md](docs/launch-checklist.md). Summary:

1. Create a Supabase project and apply `supabase/schema.sql` (or `supabase db push` with the
   migrations in `supabase/migrations/`).
2. Create a one-time Stripe Price for lifetime access.
3. Set the variables from `.env.example` in Vercel — server secrets must not use `VITE_`.
4. Point a Stripe webhook at `/api/stripe-webhook` listening for:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `charge.refunded`
   - `charge.dispute.created`
5. Test the full purchase → entitlement → refund → revocation loop with Stripe test cards before
   going live.

The app never trusts frontend payment state. The browser starts Checkout, Stripe redirects the
customer, and only the signed webhook writes or revokes `lifetime_licenses` rows using the
server-only Supabase secret key.

## Security

Controls implemented in this repository:

- Stripe webhook signature verification with idempotent event processing
- Server-side entitlement checks; exports gate on the server, not the client
- Supabase RLS on every table; `payment_events`, `audit_logs`, and `rate_limits` are service-role-only
- Durable cross-instance rate limiting (Postgres-backed, hashed keys, in-memory fallback)
- Zod input validation, bounded request bodies, and generic error responses with request IDs
- Structured JSON logs with secret/PII redaction — tokens and emails never reach logs
- CSP, HSTS, nosniff, frame denial, referrer and permissions policies on every response
- No source maps in production, no secrets in git history, gitleaks in CI

Vulnerability reporting and the full 50-risk checklist mapping:
[SECURITY.md](SECURITY.md) · [docs/security-checklist.md](docs/security-checklist.md)

## Monitoring & operations

- `GET /api/health` — liveness endpoint for UptimeRobot/Pingdom/Vercel checks
- Vercel function logs are structured JSON with request IDs (`x-request-id` is returned to clients)
- `audit_logs` records every license activation, refund, and dispute revocation
- Recommended: Vercel log drains + alerts, Supabase advisors, and Stripe Radar (see
  [docs/architecture.md](docs/architecture.md#13-monitoring--alerts))

## iOS app

The iOS project is generated with XcodeGen:

```bash
xcodegen generate --spec ios/project.yml
open ios/AegisAIBlocker.xcodeproj
```

The [iOS developer preview](ios/README.md) targets iOS and iPadOS 17 or later.
The optional Safari extension needs a signed build with a shared App Group.
Users enable the blocker in Settings and apply a reviewed policy in Aegis.

## Repository layout

```text
src/                   Web app: pages, router, SaaS context, rule pack data
api/                   Vercel serverless functions + shared _lib (guards, logging, Stripe, Supabase)
supabase/              schema.sql, migrations, config
rules/generated/       Generated blocklists (kept in sync by CI)
scripts/               Blocklist generator
ios/                   SwiftUI iOS project + XcodeGen spec
docs/                  Architecture, launch checklist, security checklist
.github/               CI workflow, Dependabot config
```

## License

Source-available, all rights reserved — see [LICENSE](LICENSE). The rule pack is part of the
commercial product and may not be redistributed.
