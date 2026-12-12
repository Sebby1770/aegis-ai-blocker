# Reviewing the Aegis service catalog

Run `npm run review:catalog` from a checkout. The command compares every preset in the source catalog with the frozen 11 June 2026 browser and desktop decisions in `rules/baseline-2026-06-11.json`. It runs locally, without querying user devices or visiting providers. The report in `output/proof/catalog-review.json` records additions, removals, preset changes, changed browser sources and exact desktop verdicts, new parent matches, evidence and review deadlines. Link a reviewed copy to the release.

## Release checklist

1. In `src/data/ai-services.json`, use canonical lowercase ASCII hostnames. Keep an explicit `www` entry when needed. The gate rejects duplicates, malformed names, unsafe inputs, invalid review dates and catalog sizes beyond the extension limits.
2. Inspect every new parent. Check consumer, developer, login and unrelated shared-service fixtures. Identify the affected presets and compare browser inheritance with exact desktop aliases. Confirm the requested boundary with the service owner. A successful DNS lookup alone is insufficient.
3. Record a real reviewer or team in `owner`, an HTTPS evidence link in `source`, a scope explanation in `note` and the actual UTC review date in `verified`. These fields are required for changed high-risk or strict-only classifications, new parent matches and widened blocks. Unreviewed changes in these categories fail the command. Code review must establish the quality of the evidence.
4. Schedule review every 14 days for high-risk services and cross-category parents, and every 90 days for the remainder. The due date itself counts as overdue. Existing overdue entries are reported separately so maintainers can fix debt incrementally. Hold a widened rule until evidence is current.
5. Run the rule generator, inspect its outputs and run the pinned corpus tests. For an intentional change, record the affected hostname, owner, reason and expected adapter differences alongside the new fixture. Preserve the original dated evidence.

## Existing exceptions

The June baseline has 22 different predictions across six API and developer hostnames. Chromium applies the parent blocks for OpenAI, Anthropic, DeepSeek and xAI. Hosts files match listed entries and explicit aliases. The catalog maintainer should review these cases on every pack change. The June baseline carries no per-service reviewer credentials. The command never advances verification dates or invents evidence.
