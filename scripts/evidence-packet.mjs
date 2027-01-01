// Bundle only the named test outputs. The finished page can travel offline.
import { readFile, writeFile } from 'node:fs/promises'

const folder = 'output/proof/'
const json = async (name) => JSON.parse(await readFile(folder + name + '.json', 'utf8'))
const image = async (name) => 'data:image/png;base64,' + (await readFile(folder + name + '.png', 'base64'))
const [run, bench, catalog, desktop, mobile, pilot, guide, confirmed, mobileGuide] = await Promise.all([
  json('chromium'), json('impact-benchmark'), json('catalog-review'),
  image('impact-desktop'), image('impact-mobile'), image('pilot-fixture'),
  image('setup-review'), image('setup-receipt'), image('setup-mobile'),
])
const lab= await image('policy-lab')
const weekly=await image('week-planner')
const spaces=await image('spaces-offline')
const timeFinder=await image('time-offline')
const timePopup='data:image/png;base64,'+(await readFile('output/playwright/extension-time-result.png','base64'))
const spaceReview='data:image/png;base64,'+(await readFile('output/playwright/extension-space-review.png','base64'))
const timer='data:image/png;base64,'+(await readFile('output/playwright/extension-timer.png','base64'))
const week= 'data:image/png;base64,' + (await readFile('output/playwright/extension-week.png','base64'))
const planner = await image('planner')
const devices = await image('devices')
const pass = 'data:image/png;base64,' + (await readFile('output/playwright/extension-pass.png', 'base64'))
const session = 'data:image/png;base64,' + (await readFile('output/playwright/extension-session.png', 'base64'))
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const ms = (n) => {
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid measurement')
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ms'
}
const [before, applied, restored] = run.receipts
if (run.pack !== catalog.version || run.receipts.length !== 3 ||
    run.receipts.some((r) => !/^[a-f0-9]{64}$/.test(r.digest) || r.packVersion !== run.pack)) {
  throw new Error('Missing or inconsistent browser and catalog evidence')
}
const match = before.digest === restored.digest && applied.digest !== before.digest && restored.kind === 'undo'
const priority = catalog.overdue.filter((s) => s.interval === 14)
const outcome = (value) => {
  const style = value === 'blocked' ? 'blocked' : value === 'reachable' ? 'reachable' : ''
  return `<td class="${style}">${escape(value ?? '—')}</td>`
}
const phases = run.evidence.map((row) => `<tr><th scope="row">${escape(row.phase)}</th>${
  row.result ? `<td colspan="3" class="warning">${escape(row.result)}</td>` :
    [row.control, row.api, row.chat].map(outcome).join('')
}</tr>`).join('')
const receipts = run.receipts.map((r) => `<li>Revision ${escape(r.revision)} · ${escape(r.kind)}
  <code>${escape(r.digest)}</code></li>`).join('')

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Aegis · Policy review and recovery</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f8f3;color:#18382d;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:1110px;margin:auto;padding:clamp(14px,4vw,48px)}
header,section{padding:clamp(18px,4vw,38px);border-radius:22px;border:1px solid #dce6dd;margin-bottom:20px;background:white}
header{background:linear-gradient(120deg,#102f26,#1b5345);color:#f2faef}
h1,h2,strong{font:500 clamp(29px,4vw,43px)/1.1 Georgia,serif;letter-spacing:-.025em;margin:10px 0}
h1{font-size:clamp(34px,6vw,65px)}h2{font-size:clamp(26px,4vw,36px)}
label,small,figcaption,footer{font-size:13px}small{font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#296555}
header small,strong{color:#d9efb9}p{max-width:78ch;margin:.8em 0 1.3em}
.stats,.screens{display:grid;gap:16px;grid-template-columns:repeat(3,minmax(0,1fr))}
.stats{border-top:1px solid #ffffff45;padding-top:12px;font-size:14px}strong{display:block}
.screens{grid-template-columns:3.5fr 1fr}figure{margin:0}img{width:100%;display:block;border:1px solid #dce6dd;border-radius:12px}
figcaption,footer{color:#486257;margin-top:8px}table{width:100%;border-collapse:collapse;font-size:15px}
td,th{padding:11px 8px;text-align:left;border-bottom:1px solid #dce6dd}th:first-letter,td:first-letter{text-transform:uppercase}
.reachable{color:#126042}.blocked{background:#edf1ff;color:#2f4276;font-weight:bold}.warning{color:#804600;background:#fff4dc}
aside{padding:14px 18px;border-radius:12px;margin:18px 0;background:#eaf5e3}
ol{padding-left:21px}li{margin:10px 0}code{display:block;font-size:13px;color:#40594c}
@media(max-width:660px){.stats,.screens{grid-template-columns:1fr}.stats{gap:2px}.screens figure:last-child{max-width:340px}
table{table-layout:fixed;font-size:clamp(11px,3vw,14px)}td,th{padding:8px 2px}td[colspan]{text-align:center}}
@media print{@page{margin:15mm}body,header{background:white;color:#18382d;font-size:11pt}
main,header,section{padding:0;border:0}header small,strong{color:#296555}h1{font-size:32pt}strong,h2{font-size:22pt}
section+section{break-before:page}.stats{grid-template-columns:repeat(3,1fr)}.screens{grid-template-columns:3.5fr 1fr}
figure,table,li{break-inside:avoid}img{max-height:105mm;object-fit:contain}code{font-size:9pt}}
</style></head><body><main>
<header><small>Aegis &nbsp; / &nbsp; Offline demonstration &nbsp; / &nbsp; ${escape(catalog.date)}</small>
<h1>Keep the API working.<br>Block the chat site.</h1>
<p>Follow one policy from a conflict in the dashboard to a controlled Chromium test and a verified undo. These are local test results and staged screens. No customer rollout was measured.</p>
<div class="stats"><div><strong>${ms(run.recoveryMs)}</strong>Undo and browser recheck</div>
<div><strong>${ms(bench.p95Ms)}</strong>Policy computation at p95</div>
<div><strong>${catalog.overdue.length} of ${catalog.services.length}</strong>Services due for review</div></div></header>
<section><small>Try it &nbsp; / &nbsp; Time finder</small>
<h2>When can I get an uninterrupted hour?</h2>
<p>Open Time finder. The Code example looks for a full hour with Cursor available and ChatGPT blocked. Select a day, adjust the start, then check the rules under Why this works. Your calendar file contains a private event called Focus time.</p>
<div class="screens"><figure><img src="${timeFinder}" alt="Time finder in the offline edition"><figcaption>Offline demo with a fixed clock in Melbourne. Matching times depend on the Space, time zone and site goals.</figcaption></figure>
<figure><img src="${timePopup}" alt="Matching periods in the browser extension"><figcaption>Chromium example using a separate disposable profile. The forecast does not check your personal calendar or other filters.</figcaption></figure></div>
</section>
<section><small>Try it &nbsp; / &nbsp; Spaces</small>
<h2>What would change if you switched?</h2>
<p>Open Spaces and select Studio in a fresh offline planner. For cursor.com, the sample changes allowed time from 46 to 76 hours per week. It opens 33 hours and closes another three. Select an affected catalog domain to see the first difference.</p>
<div class="screens"><figure><img src="${spaces}" alt="Studio compared with the original draft">
<figcaption>One file combines the normal policy with its schedule. Downloading it leaves installed settings unchanged.</figcaption></figure>
<figure><img src="${spaceReview}" alt="Extension review of a proposed Space">
<figcaption>Browser · Review a separate example and compare requirements before activating.</figcaption></figure></div>
<aside>Only the browser extension changes presets on a schedule. Desktop and Safari need separate approval of a fixed policy. Compare these layers before assuming a website will work.</aside>
</section>
<section><small>Try it &nbsp; / &nbsp; Week planner</small>
<h2>Will your tools work during focus time?</h2>
<p>Open Week in the offline planner. Try cursor.com at 10:00 on Monday and 10:00 on Saturday. Click the timetable to see when the preset changes. Download the week file and review it under Weekly schedule in the browser extension.</p>
<div class="screens"><figure><img src="${weekly}" alt="Week planner with four weekly windows">
<figcaption>Local forecast · The week file contains only starting days, times, presets and catalog metadata.</figcaption></figure>
<figure><img src="${timer}" alt="Focus session running in the Chromium extension">
<figcaption>Browser · An active focus session can add more blocks.</figcaption></figure></div>
<aside>Tested the planner at twelve widths, checked the exported file with the extension parser and tested imports in an isolated Chromium profile. Saving the file leaves the installed schedule untouched.</aside>
</section>
<section><small>Try it &nbsp; / &nbsp; Policy planner</small>
<h2>Compare the same four sites in both apps</h2>
<p>Open <b>Aegis-Planner.html</b> from this folder. Choose Software development and compare policies.
Focus keeps the developer API available with one new exception. Switch the priority to catalog coverage
to explore a stricter policy. The comparison runs entirely on your device.</p>
<div class="screens"><figure><img src="${planner}" alt="Proposed Focus policy with four passing checks for both browser and desktop">
<figcaption>Dashboard · Review the proposed exceptions and changes before saving</figcaption></figure>
<figure><img src="${session}" alt="Chromium extension showing its timed focus session controls">
<figcaption>Extension · Temporary blocks can expire or be ended early</figcaption></figure></div>
<aside>In a separate Chromium test a temporary rule blocked a test hostname during the session.
The hostname was reachable again after both manual completion and simulated expiry.</aside></section>
<section><small>Policy lab &nbsp; / &nbsp; Weekly schedules</small>
<h2>Check a workday before changing the rules</h2>
<p>Open Policy lab in Aegis-Planner.html. Try the developer example and preview Focus. Expand the OpenAI API row to compare a browser parent block with the exact entries used on desktop. Compare fixes to see how an exception affects the other goals.</p>
<div class="screens"><figure><img src="${lab}" alt="Policy lab with app predictions for the developer example">
<figcaption>Predictions only · The sites were not visited</figcaption></figure>
<figure><img src="${week}" alt="A multi-window week in the browser extension">
<figcaption>Browser extension · Each time window can have its own preset</figcaption></figure></div>
<aside>The browser checks all scheduled presets. Sleep can delay alarms. Reopen the extension to check which policy is active.</aside></section>
<section><small>Device center &nbsp; / &nbsp; Local review</small>
<h2>See what changed on each device</h2>
<p>Drop receipts from the browser extension and desktop app into Device center. Compare their rule fingerprints to the current draft. These example receipts are synthetic. Real receipts record a point in time and cannot prove ongoing protection.</p>
<div class="screens"><figure><img src="${devices}" alt="Device center with matching and outdated example receipts">
<figcaption>Device center · Review up to twelve receipts locally</figcaption></figure>
<figure><img src="${pass}" alt="Active temporary pass for one hostname in a test browser">
<figcaption>Extension · Access for one exact site can be revoked early</figcaption></figure></div>
<aside>Chromium can defer expiry alarms while the computer sleeps. Closing the browser ends a pass.</aside></section>
<section><small>01 &nbsp; / &nbsp; Dashboard prediction</small>
<h2>Find the rule behind the conflict</h2>
<p>Start at the inherited block. Focus covers openai.com and its subdomains in the browser.
The desktop hosts file lists exact names, so it misses api.openai.com. A required check flags the conflict.
Review the proposed exception for the API and its subdomains before approving it.</p>
<div class="screens"><figure><img src="${desktop}" alt="Aegis impact review showing the inherited API block and a conflicting requirement">
<figcaption>Desktop viewport · Browser prediction before the exception</figcaption></figure>
<figure><img src="${mobile}" alt="Mobile impact review after editing the policy">
<figcaption>Mobile viewport · Edited draft</figcaption></figure></div></section>
<section><small>02 &nbsp; / &nbsp; Guided setup</small>
<h2>Preview changes before applying</h2>
<p>One setup flow checks the sites that need to work and the ones that should stay blocked.
Three example checks pass after allowing the developer API. Only the approved draft goes into the settings file.</p>
<div class="screens"><figure><img src="${guide}" alt="Guided setup with three passing checks and a proposed API exception">
<figcaption>Desktop viewport · Proposed changes before saving</figcaption></figure>
<figure><img src="${mobileGuide}" alt="Guided setup review at phone width">
<figcaption>Phone viewport · Same policy and checks</figcaption></figure></div></section>
<section><small>03 &nbsp; / &nbsp; Extension readback</small>
<h2>Check the installed rules against the draft</h2>
<p>Chromium imported the downloaded settings in a disposable profile. The extension read the dynamic rules back and exported a receipt.
The dashboard compared the fingerprints locally and also rejected a changed fingerprint in a separate check.</p>
<figure><img src="${confirmed}" alt="Downloaded extension receipt matching the approved draft">
<figcaption>Unsigned receipt · This records a point in time. Device identity and continued protection require separate checks.</figcaption></figure></section>
<section><small>04 &nbsp; / &nbsp; Observed in Chromium ${escape(run.browser)}</small>
<h2>Check the requests, then undo</h2>
<p>Read down the chat column. A disposable browser profile contacted loopback fixtures using .test names.
An API fetch crossed origins. The chat navigation had to return Chromium’s client-block error.
The control checks whether the fixture server responds.</p>
<table aria-label="Observed fixture results"><thead><tr><th>Phase</th><th>Control</th><th>API</th><th>Chat</th></tr></thead><tbody>${phases}</tbody></table>
<p>A rejected edit leaves the block in place. Pausing the preset still permits a custom block.
When the control goes offline the result is inconclusive.</p>
<aside class="${match ? '' : 'warning'}"><b>${match ? 'Original rules restored' : 'Restoration unconfirmed'}</b> · ${ms(run.recoveryMs)} including fresh requests.
Compare the first and last rule digests below. A revision number can increase even when the original rules return.</aside>
<ol>${receipts}</ol>
<small>Pack ${escape(run.pack)} &nbsp; / &nbsp; Undo readback ${escape(restored.checkedAt)}</small>
<p>This run measures one local recovery. It cannot establish real provider availability or recovery time across a fleet.</p></section>
<section><small>05 &nbsp; / &nbsp; Simulated account</small>
<h2>Decide whether to expand</h2>
<p>Assign one browser first. Require manual approval and a fresh successful receipt before expanding.
Pause on failure, compare the previous revision and confirm recovery before resuming.</p>
<figure><img src="${pilot}" alt="Browser pilot dashboard with a simulated profile and revision review">
<figcaption>UI fixture with simulated account responses. No enrolled customer devices.</figcaption></figure>
<aside class="warning"><b>Catalog review</b> · ${catalog.overdue.length} overdue services, including ${priority.length} on a 14-day schedule.
${priority.length ? 'Prioritize ' + priority.map((s) => escape(s.name)).join(', ') + '.' : ''}
The fixture cannot confirm that live services still use the listed domains.</aside>
<p><b>Performance sample</b> · ${escape(bench.entries)} entries over ${escape(bench.runs)} runs.
Cold ${ms(bench.coldMs)}, median ${ms(bench.p50Ms)}, p95 ${ms(bench.p95Ms)}.
This measures compilation and checks for both targets. It excludes rendering, network requests and installation.</p>
<footer>${escape(bench.cpu)} · ${escape(bench.platform)} ${escape(bench.arch)} · Node ${escape(bench.node)}</footer></section>
</main></body></html>`
await writeFile(folder + 'index.html', html)
console.log('Offline demonstration saved to output/proof/index.html')
