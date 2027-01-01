# Account, billing and browser pilot operations

## Deployment order

1. Back up the database and validate the migrations in staging. For an existing database, apply all pending migrations in timestamp order through `20270101015500_compare_spaces.sql`. If Spaces is already installed, add only the comparison function. Existing history clients keep the original RPC. New code needs the metadata and payment functions before deployment. Fresh projects can instead use the complete `supabase/schema.sql`.
2. Deploy the API and web build. Keep the three pilot configuration variables below unset for a personal-only installation. Public API handlers live directly under `api/`. Helpers and tests live in the excluded `api/_lib` directory.
3. In a Stripe sandbox, subscribe the signed endpoint to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded` and `charge.dispute.created`. Verify a delayed payment, refund, dispute, replay and interrupted delivery. The server key needs access to the existing checkout operations, Checkout Session lookup, PaymentIntent retrieval and charge retrieval. Use separate secrets per environment. Existing Aegis Checkout product and user metadata must be present.
4. Verify authenticated history, create a real sandbox purchase, check the active entitlement, refund it, and replay the original event. Inspect the event journal and audit rows. Reconcile historical payments separately before launch. Legacy journal entries lack intent and outcome data, so the migration cannot reconstruct a missing pre-migration refund from them.

The payment handler authenticates the original bytes with Stripe’s signing secret. It checks current charge state for live grants. Test-mode synthetic grants exercise the signed event path. A database transaction serializes transitions by payment intent, inserts a unique event receipt, applies any license transition and writes the audit entry. A database failure aborts the whole transaction and returns 503 for retry. Reversals take priority even if received before checkout. Any partial refund still revokes access under the existing refund policy. A successful dispute appeal requires explicit reconciliation. Never reactivate a purchase by replaying checkout.

## Week plans

Apply `20261224231000_week_plans.sql` before deploying `/api/week-plan`. Unconfigured builds and the offline file work without an account. This endpoint stores one optional schedule per verified user. It never applies a policy or contacts the browser extension.

- Send an authenticated GET for `revision`, `updatedAt` and `plan`. The first read returns zero and two nulls. A different catalog returns `incompatible: true` and a null plan so owners can replace or delete the stale copy.
- POST JSON with `action` set to `save`, the last read `base` revision, and `plan` containing the v1 week document. Use `delete` and omit `plan` to clear the schedule. The API never accepts an account ID from the caller. Requests have an 8 KiB limit and responses are marked no-store.
- The shared validator checks the catalog version, preset IDs, local times, day numbers and cross-midnight overlaps. Hostnames and exceptions have no fields in this format. Personal rules and checks remain independent.
- PostgreSQL serializes writes for an account. A replay of the most recent identical write returns the existing revision. A stale different write returns HTTP 409. Read the latest copy and review it before retrying. Deletion leaves the revision and timestamp until account deletion.
- Only the service role can execute the RPC. The table has row-level security and no client grants. Validate the migration and permissions with `supabase/tests/verify-pilot.mjs`. The test uses a temporary PostgreSQL cluster, twelve simultaneous writers, scoped reads and a local HTTP adapter.

## History v2

Use a signed-in bearer token and `GET /api/policy-history?v=2`. The response includes `entries` with only ID, name and creation timestamp plus a nullable `nextCursor`. Pass `limit` from 1 through 10 and return the opaque `cursor` unchanged. Ties use UUID ordering. A cursor represents a position within the authenticated account.

Fetch a body with `GET /api/policy-history?v=2&id=<uuid>`. Missing, deleted and foreign copies all return 404. The v2 POST endpoint uses the original save and delete shape and returns metadata. Omit the query entirely for the legacy contract. Policy names and domain exceptions are private account data. Omit the local-only `mustWork` and `mustBlock` fields entirely. The API rejects these fields on uploads.

## Opt-in browser pilot

This is a single-account, manually approved browser workflow. It has no automatic installation, tenant roles or OS privileges. Enable it only for a planned browser trial.

| Setting | Where | Value |
| --- | --- | --- |
| `VITE_AEGIS_PILOT_ENABLED` | Web build | `true` |
| `AEGIS_PILOT_ENABLED` | API runtime | `true` |
| `AEGIS_EXTENSION_ORIGIN` | API runtime | Exact `chrome-extension://` origin plus the 32-letter extension ID, without a trailing slash |

1. Open the extension’s optional pilot page. Enter the trusted HTTPS dashboard origin. Loopback HTTP is accepted for development. A non-exportable P-256 signing key stays in that browser profile’s IndexedDB. The public key and a signed timestamp reach the service. No extra extension permissions are required.
2. Copy the 32-character single-use code into the authenticated pilot dashboard. Enter the dashboard’s eight hexadecimal confirmation characters back into the same profile. The enrollment expires after five minutes. Revocation or forgetting the profile removes its credential. An expired enrollment is hidden immediately and purged on the next enrollment attempt.
3. Review the category choices and exceptions before publication. The server accepts up to 500 explicit entries in each list. Publish against the current base with a new operation UUID. A retry with the same payload and UUID leaves the revision unchanged. A conflicting write returns 409. Refresh, inspect the new revision and compare again. Restoring a prior copy creates a new revision.
4. Assign one browser first. On its pilot page, review the exact domains. Local requirements survive import. The extension rechecks the assignment at approval, applies through the existing controller and reports a signed rule readback. A pause prevents new deliveries. A change already in flight may still complete.
5. Refresh the dashboard. Expansion requires a successful report from every earlier recipient of this revision within ten minutes. No background polling runs. Recheck by reviewing and applying the same revision again. If the operator declines or application fails, expansion pauses. Review the issue, publish a corrected revision or restore an earlier one, resume and assign a single browser again.
6. To stop the trial, pause it, restore or remove browser rules locally, revoke the credentials and delete the pilot data from the dashboard. Deleting records leaves installed rules intact. Disabling the server flag prevents further pilot operations but preserves all records.

The device API accepts only the configured browser origin and verifies a signature over the exact request text. It rejects timestamps outside two minutes and sequence replays. Account access always uses server-validated Supabase identity. A report contains a revision, adapter version, check time, coarse outcome and optional rules digest. A digest can identify a common policy. A successful report records client readback at one instant. It does not attest the device, prove network reachability or detect later local edits. A pilot holds up to 100 revisions and 100 profiles. Only the latest receipt per profile is retained. Deleting an account or erasing the pilot removes its revisions, pairings and reports. Personal history is independent.

## Local verification

Run from the repository root after installing project dependencies. The optional test dependency stays in ignored output. It contains native PostgreSQL binaries, so run as an ordinary user on a supported architecture.

```sh
npm run typecheck:api
npx vitest run api
npx playwright install chromium
npm install --prefix output/pg-test --no-save --no-audit --no-fund embedded-postgres@17.12.0-beta.19 pg@8.23.1
node supabase/tests/verify-pilot.mjs
node supabase/tests/verify-pilot.mjs --schema
```

Each run starts a separate temporary PostgreSQL 17 instance on loopback port 57322. The first applies every migration in order. The second starts from the complete schema snapshot. Both run rollback-only SQL checks, race twelve writers for one Space slot, verify comparison snapshots during a concurrent edit, test simultaneous payment deliveries and revision conflicts, then drive the unpacked extension in a disposable Chromium profile against the Vite API on port 55905. It exercises pairing across reload, manual assignment, browser readback, acknowledgement and revocation. A loopback adapter substitutes for hosted authentication and PostgREST transport. No Stripe account, production Supabase project or customer profile is used. These tests do not replace hosted integration, purchase, security or user acceptance trials.

## Account Spaces

In staging, apply `20261227000500_spaces.sql` after the week migration, then `20270101015500_compare_spaces.sql`. Verify both database checks before deploying the API, then deploy the web app. The second migration only adds `compare_spaces`. Existing clients can keep using `manage_space` without any data conversion. Deploying the API first would leave account comparisons unavailable until the new function exists. The offline planner and browser library work independently.

- Authenticated GET lists at most six slots. Each result includes a slot number, revision, update time, name and catalog version. Exception lists and times are omitted.
- POST accepts `open`, `save` or `delete`, a slot from 1 to 6 and the last observed revision as `base`. Only a save includes a complete space document. Checks are excluded by the UI, rejected by the endpoint and disallowed in the database. Account copies still include exceptions. A different catalog version can be deleted or replaced.
- The server uses the verified account ID. The table is private and the service role can execute the scoped function. Each write locks its own account slot. Retrying the same write returns its original revision. A stale change gets HTTP 409. Deletion keeps the revision and date without the document. Deleting the account cascades to its slots.
- Time finder can compare one to six saved copies with one authenticated POST to `/api/spaces`. Send only the action and the selected slot and revision pairs, for example `{"action":"compare","refs":[{"slot":3,"base":2},{"slot":1,"base":5}]}`. Each slot must be distinct and each revision positive. Filter the listing to the current catalog and skip deleted copies before choosing slots. Site goals, hours to search, duration and Space names stay out of the request.
- The API takes the owner from the verified session. Only the service role can call `compare_spaces`. A single read returns `records` in request order with the same fields as `open`. These private responses include saved exceptions and schedules and use `Cache-Control: no-store`. Missing, changed or deleted slots cause HTTP 409 for the entire request. Refresh the listing and have the user review the selection again. Invalid or incompatible returned files fail the comparison without sending any partial data.
- Exercise these paths with the local PostgreSQL harness above. Review retention, backups and deployment permissions before enabling hosted accounts.
