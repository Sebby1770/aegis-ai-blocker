# Saved policies

The dashboard saves policies in browser storage by default. A signed-in user can
choose account storage to open a copy on another device. Apply the
[policy history migration](../supabase/migrations/20261206083358_policy_history.sql)
to the target Supabase project before enabling the account library. It uses the
existing server-side Supabase credentials. Fresh installations can also use the
complete [schema](../supabase/schema.sql).

For the current app, also apply both later December migrations in order.
The dashboard uses [history v2](backend-pilot.md#history-v2) to list metadata and
fetch selected copies. Local checks stay on the device and in explicitly exported
settings files. Account storage excludes those checks.

## Account API v1

Send a Supabase access token in the `Authorization: Bearer <token>` header.
The server derives the owner from the verified token. All responses have
`Cache-Control: no-store`.

| Request | Body | Result |
| --- | --- | --- |
| `GET /api/policy-history` | None | List the ten most recent saves, newest first |
| `POST /api/policy-history` | `{ "action": "save", "requestId": "<uuid>", "name": "Focus", "backup": <policy object> }` | Save a copy and return the updated list |
| `POST /api/policy-history` | `{ "action": "delete", "id": "<uuid>" }` | Remove a copy belonging to the caller and return the updated list |

Each successful request returns `{ "entries": [...] }`. Each entry contains
`id`, `name`, the server timestamp `createdAt`, and a `backup` object in
the same versioned format as the dashboard settings file. Send POST requests
as JSON. Names are trimmed and limited to 80 characters. The server accepts a
backup up to 256 KiB plus 1 KiB for the request envelope. Older packs or settings
that require cleanup must be reviewed in the dashboard before saving.

Use a new UUID for each intentional save. Reuse the same UUID when retrying it.
The first successful payload wins. An eleventh save replaces the oldest copy.
Deleting a missing or inaccessible ID returns the caller's current list.
Writes run in a transaction under a per-account lock. Removal clears the name
and settings immediately. Up to 100 removed request IDs and timestamps per
account prevent retries from restoring those copies. Deleting the auth account
also removes all backups and receipts.

The table has row-level security enabled. Only the server role has permission
to read the table or execute its history function. The server stores the selected
categories, strict mode, preset, export format, and allow and block exceptions.
It strips unrelated fields and omits names and exceptions from error logs.

Errors include a request ID. Invalid input returns 400, invalid or missing
credentials return 401, disallowed origins return 403, and oversized input
returns 413. The endpoint allows 30 requests per minute per IP and returns 429
with `Retry-After` once the limit is reached. Storage failures return 503.

## Licensed exports

Use `GET /api/export?policyId=<uuid>` with the same bearer token to generate a
file with the saved preferences and current rule pack. A valid export license
is required. An optional `format` overrides the saved file format. The saved
strict-mode choice applies automatically, so combining `policyId` with
`strict` returns 400. Missing or inaccessible copies return 404.

For a ZIP, use `GET /api/export?policyId=<uuid>&kit=hosts,safari`. Choose
one or more distinct values from `adguard`, `hosts`, `dnsmasq`, `plain`
and `safari`, separated by commas without spaces. Combining `kit` with
`format` or `metadata` returns 400. The archive uses a fixed file order and
includes `manifest.json` and `SHA256SUMS.txt`. Its ETag identifies the
entire ZIP. A strong `If-Match` for different bytes returns 412.
The dashboard checks each format against local site requirements before
requesting a kit. Direct API callers must check suitability independently.

## Verify multiple files

Open **Device center → Check multiple rule files** and select up to 12 files.
Aegis identifies individual files by their bytes and compares a full ZIP to
the five-format kit without opening it. For a smaller ZIP, use the check
under **Download multiple formats** in Exports or an account policy review.
Match the original format selection. A recompressed ZIP or changed line ending
can give a different result. Use **File summary** to save counts and format
names without file names or digests. A match cannot confirm installation.

Licensed clients can request `GET /api/export?inventory=1&policyId=<uuid>`
with the same credentials as a download. Omit the policy ID for default rules,
optionally with `strict=1`. Omit `format`, `kit` and `metadata`. The JSON
matches the five-format ZIP's manifest, with schema version, catalog version,
fixed filenames, formats, byte counts and SHA-256 digests. It contains no
hostnames, private checks or account IDs. Treat the digests as private.
The service validates the license and policy owner before evaluating HTTP
validators. A stale `If-Match` returns 412. A matching `If-None-Match` returns
304. The dashboard verifies the account inventory against the reviewed policy
before comparing files locally. No selected file or filename is sent.
