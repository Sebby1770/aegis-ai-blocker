# Show how Aegis handles a policy change

Use a fresh browser profile. The web review predicts outcomes from a local rule
pack. It never needs to contact the service you type. The Chromium demonstration
uses an isolated extension and a local test server. Hosted services and payment
credentials are unnecessary.

## A two-minute walkthrough

1. On the home page select **Review this policy** for the Focus example. In
   **Website to review**, keep `api.openai.com` and **Must keep working**.
   Choose **Add check**. The browser inherits the block from `openai.com`.
   Adding the requirement creates a conflict and disables the policy download.
2. Choose **Desktop**. The same draft has no exact entry for the API. A hosts
   file needs an explicit hostname. Switch back to **Browser**.
3. Choose **Review allow exception**. Inspect the scope and affected names.
   An exception covers this hostname and its subdomains in Chromium. It leaves
   sibling names blocked. Choose **Approve change**, then **Undo edit**.
   The conflict returns. The web review only edits a draft.
4. Approve the change again and compare the two downloads. **Download report**
   contains numbered outcomes without hostnames. **Download policy** carries
   settings, exceptions and checks. Treat that file as private. Import it in
   the extension or desktop app, check any local conflicts, and review the
   proposed change before applying.
5. Open the offline evidence packet and inspect the controlled requests. The
   expected result after applying is a reachable control and API alongside a
   blocked chat page. A rejected edit leaves that result intact. Undo restores
   the initial digest and the chat page. When the server stops, the control
   becomes inconclusive. Never count that outage as successful enforcement.

## Produce an offline copy

Download the **aegis-check-evidence** artifact from a completed CI run, extract
it and open `index.html` in a browser. The packet embeds the screenshots and
results. Keep the original JSON files alongside it to inspect each observation.
The pilot screenshot uses a synthetic account. No customer results are implied.

To regenerate locally, use a clean checkout with no production environment
variables. Install dependencies and the three browser engines before disconnecting. The remaining
checks use local build output, disposable browser profiles and loopback traffic.

```sh
npm ci
npx playwright install chromium firefox webkit
npm run verify
npm run test:workspace
npm run test:guided
npm run test:planner
npm run test:devices
npm run test:lab
npm run test:week
npm run test:week -- firefox
npm run test:week -- webkit
npm run test:spaces
npm run test:spaces -- firefox
npm run test:spaces -- webkit
npm run test:time
npm run test:time -- firefox
npm run test:time -- webkit
npm run test:portable
npm run test:library
npm run test:access
npm run test:offline
npm run test:chromium
npm run test:pilot-ui
npm run review:catalog
npm run benchmark:impact
npm run evidence:packet
npm run package:extension
node scripts/test-packaged-spaces.mjs
```

The last check extracts both ZIPs in a temporary directory, opens the offline entry page and downloads Studio. A disposable Chromium profile previews the file, applies it, checks the saved schedule and restores the original browser rules.

Open `output/offline/Start here.html` for the offline edition, `output/proof/index.html` for results or `output/proof/Aegis-Planner.html`
to compare policies directly. To repeat the interactive walkthrough locally
run `npm run preview` and open the address it prints. The browser evidence
uses `.test` fixtures. Its elapsed time includes readback and a new network
check. Benchmark timings measure policy compilation and requirement checks on
the reported machine. Neither metric measures customer onboarding.

For a Mac or Windows rehearsal, run `npm run test:desktop`, `npm run desktop:build`
and `npm run test:desktop:demo`. That demo simulates privileged changes. Reserve
real administrator prompts, upgrade, removal and recovery for clean test
machines using [the desktop checklist](../desktop/README.md). See
[backend verification](backend-pilot.md#local-verification) for the local
PostgreSQL and Chromium enrollment exercise.

On a Mac with Xcode, run `bash ios/Tests/verify-safari.sh "$(mktemp -d)"`
to compile the lists with WebKit and check the embedded extension in an
unsigned build. Follow the [iOS checklist](../ios/README.md) separately
on a signed test device.

## Decide whether to expand

Copy [the empty input](pilot-input.json) into a private location outside Git.
Run `npm run pilot:scorecard -- /path/to/observations.json`. With no data,
the result is **Hold for evidence**. Enter only anonymous observations.
The [schema and calculations](../scripts/pilot-scorecard.mjs) reject extra fields.

- Record every approved change in `attempts` with all target outcomes, control
  result, elapsed milliseconds or null, and whether Aegis falsely claimed success.
  Keep rejections and unsupported requests in their own counts. Offline, pending
  and unknown outcomes stay unconfirmed.
- Use `setup` for unaided completion, time and whether the participant could
  explain the result. Include missing recoveries as null in `recoveriesMs`.
- Record paired time and missed requirements in `comparisons`, buying decisions
  in `teams` and optional AU dollar costs in `costs`. Keep separate cohorts for
  distinct target mixes. Do not include addresses, site names or identities.
- Pause expansion for false success, unexpected disclosure, unexplained
  failure of a required tool or loss of recovery. A passing score requires
  manual review. The scorecard never changes device settings or turns on a pilot.

Before a public release, complete [catalog review](catalog-review.md), signing,
store review, hosted migration checks and sandbox purchases. The optional
[browser pilot](backend-pilot.md#opt-in-browser-pilot) requires explicit setup
and approval in each profile.
