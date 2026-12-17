// End-to-end popup checks require a disposable Chromium profile with the
// unpacked MV3 extension. No live web services or personal profile are used.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import pack from '../extension/rules/pack.json' with { type: 'json' }

const ext = resolve('extension')
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, viewport: { width: 370, height: 600 },
  args: ['--no-proxy-server', '--host-resolver-rules=MAP *.test 127.0.0.1', '--disable-extensions-except=' + ext, '--load-extension=' + ext, '--disable-background-networking'],
})
const fixture = createServer((request, response) => {
  response.setHeader('cache-control', 'no-store')
  response.setHeader('content-type', 'text/plain; charset=utf-8')
  response.end('Local fixture · ' + request.headers.host)
})
try {
  fixture.listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 12000 })
  const popup = await context.newPage()
  popup.setDefaultTimeout(6000)
  const errors = []
  popup.on('pageerror', error => errors.push(error.message))
  popup.on('request', request => { if (request.url().startsWith('http')) errors.push('External network request') })
  await popup.goto('chrome-extension://' + new URL(worker.url()).host + '/popup.html')
  const click = selector => popup.locator(selector).click()
  const has = (selector, text) => popup.locator(selector).filter({ hasText: text }).waitFor()
  await has('#status', 'Browser protection active')
  await click('[data-policy-id="focus"]')
  await has('#verification', 'Revision 2')
  await has('#inherited-count', '6 sites')
  await click('#example')
  await has('#trace', 'via parent openai.com')
  await click('#require-work')
  await has('#error', 'must keep working')
  await has('#requirements', 'Conflict')
  await mkdir('output/playwright', { recursive: true })
  await popup.screenshot({ path: 'output/playwright/extension-conflict.png', fullPage: true })
  await click('#review-exception')
  assert.equal(await popup.inputValue('#allow-input'), 'api.openai.com')
  await popup.fill('#allow-input', 'https://API.OpenAI.com.:443/private')
  await has('#allow-scope', 'api.openai.com and all its subdomains')
  await click('#allow-form button')
  await has('#verification', 'Revision 3')
  await has('#requirements', 'Matches')
  await has('#trace', 'Allow exception')
  await click('details:has(#policy-file) summary')
  const focus = pack.policies.find(p => p.id === 'focus')
  const raw = JSON.stringify({
    kind: 'aegis-policy', version: 1, rulePackVersion: pack.version, createdAt: new Date().toISOString(),
    settings: {
      activePolicyId: focus.id, strictMode: focus.strict, exportFormat: 'hosts',
      enabledCategories: Object.fromEntries(pack.services.map(s => [s.category, focus.block.includes(s.category)])),
      allowDomains: ['api.openai.com'], blockDomains: ['chat.aegis.test'],
    },
  })
  await popup.setInputFiles('#policy-file', { name: 'policy.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  await has('#preview', 'chat.aegis.test')
  await click('#apply-import')
  await has('#verification', 'Revision 4')
  await has('#requirements', 'api.openai.com')
  await has('#block-list', 'chat.aegis.test')
  await click('#undo')
  await has('#verification', 'Revision 5')
  await has('#block-list', 'No exceptions')
  await has('#requirements', 'api.openai.com')
  const receipt = await popup.locator('#receipt').textContent()
  assert.equal(JSON.parse(receipt).kind, 'undo')
  assert.ok(!receipt.includes('openai') && !receipt.includes('/private'))
  // Exercise a window surrounding the current local time, including midnight.
  // Select every starting day so this test works in any CI timezone.
  await click('#weekly > summary')
  await popup.selectOption('#weekly-policy', 'strict-no-ai')
  await click('#weekly-days [data-day="6"]')
  await click('#weekly-days [data-day="0"]')
  await popup.fill('#weekly-end', '09:00')
  await has('#weekly-warning', 'different start and end')
  assert.ok(await popup.isDisabled('#weekly-save'))
  const [start, end] = await popup.evaluate(() => {
    const date = new Date()
    const time = hour => String((hour + 24) % 24).padStart(2, '0') + ':00'
    return [time(date.getHours() - 2), time(date.getHours() + 2)]
  })
  await popup.fill('#weekly-start', start)
  await popup.fill('#weekly-end', end)
  await has('#weekly-changes', 'blocks added')
  await click('#weekly-save')
  await has('#weekly-badge', 'Active')
  await has('#profile', 'Strict no-AI')
  await has('#verification', 'Revision 6')
  const scheduled = JSON.parse(await popup.locator('#receipt').textContent())
  assert.equal(scheduled.kind, 'schedule')
  assert.notEqual(scheduled.digest, JSON.parse(receipt).digest)
  assert.ok(await popup.isDisabled('#policy-file'))
  assert.ok(await popup.isHidden('#undo'))
  const runtime = () => popup.evaluate(async () => ({
    alarm: !!(await chrome.alarms.get('aegis-schedule')),
    base: (await chrome.storage.local.get('activePolicyId')).activePolicyId,
    codingBlocked: (await chrome.declarativeNetRequest.getDynamicRules()).some(rule => rule.condition.urlFilter === '||cursor.com^'),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }))
  assert.deepEqual(await runtime(), { alarm: true, base: 'focus', codingBlocked: true, overflow: false })
  await popup.locator('#weekly').evaluate(node => node.scrollIntoView({ block: 'start' }))
  await popup.screenshot({ path: 'output/playwright/extension-schedule.png' })
  await popup.reload()
  await has('#weekly-badge', 'Active')
  const recheck = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'aegis:reconcile' }))
  assert.equal(recheck.receipt.revision, scheduled.revision)
  await popup.selectOption('#pause-duration', '0')
  await click('#pause')
  await has('#status', 'Policy paused')
  await has('#weekly-badge', 'Paused')
  await click('#pause')
  await has('#weekly-badge', 'Active')
  await click('#weekly > summary')
  await click('#weekly-off')
  await has('#weekly-badge', 'Off')
  await has('#profile', 'Focus')
  assert.equal(JSON.parse(await popup.locator('#receipt').textContent()).digest, JSON.parse(receipt).digest)
  assert.deepEqual(await runtime(), { alarm: false, base: 'focus', codingBlocked: false, overflow: false })
  const checkNavigation = async (host, blocked) => {
    const page = await context.newPage()
    try {
      const url = 'http://' + host + ':' + fixture.address().port
      if (blocked) await assert.rejects(page.goto(url), /ERR_BLOCKED_BY_CLIENT/)
      else {
        await page.goto(url)
        assert.equal(await page.locator('body').innerText(), 'Local fixture · ' + host + ':' + fixture.address().port)
      }
    } finally {
      await page.close()
    }
  }
  await checkNavigation('www.session.test', false)
  await click('#weekly > summary')
  await click('#session > summary')
  await popup.fill('#session-sites', 'www.session.test\ninvalid')
  await has('#session-warning', 'line 2')
  assert.ok(await popup.isDisabled('#session-start'))
  await popup.fill('#session-sites', 'api.openai.com')
  await has('#session-warning', 'already allowed')
  await popup.fill('#session-sites', 'https://www.session.test/private?key=discard\nwww.session.test')
  await popup.locator('input[name=minutes][value="50"]').check()
  await has('#session-changes', 'none removed')
  await click('#session-start')
  await has('#session-summary', 'Strict no-AI')
  await has('#session-timer', ':')
  await has('#profile', '+ session')
  assert.ok(await popup.isDisabled('#policy-file'))
  assert.ok(await popup.isDisabled('#weekly-save'))
  assert.ok(await popup.isHidden('#pause'))
  assert.ok(await popup.isHidden('#undo'))
  const state = () => popup.evaluate(async () => {
    const { focusSession, receipt } = await chrome.storage.local.get(['focusSession', 'receipt'])
    const alarm = await chrome.alarms.get('aegis-focus-session')
    return { focusSession, receipt, alarm: alarm?.scheduledTime }
  })
  const running = await state()
  assert.equal(running.receipt.kind, 'session')
  assert.doesNotMatch(JSON.stringify(running), /private|discard/)
  assert.doesNotMatch(JSON.stringify(running.receipt), /session.test/)
  assert.deepEqual(running.focusSession.domains, ['www.session.test'])
  assert.equal(running.focusSession.endsAt - running.focusSession.startedAt, 50 * 60000)
  assert.equal(running.alarm, running.focusSession.endsAt)
  assert.deepEqual(await runtime(), { alarm: false, base: 'focus', codingBlocked: true, overflow: false })
  await checkNavigation('www.session.test', true)
  await checkNavigation('nested.www.session.test', true)
  await checkNavigation('session.test', false)
  await popup.reload()
  await has('#session-summary', 'Strict no-AI')
  await click('#session > summary')
  await click('#session-extend')
  await has('#verification', 'Revision ' + (running.receipt.revision + 1))
  const extended = await state()
  assert.equal(extended.alarm, running.focusSession.endsAt + 15 * 60000)
  assert.equal(extended.receipt.digest, running.receipt.digest)
  await popup.fill('#site', 'www.session.test')
  await has('#trace', 'Focus session')
  await popup.evaluate(() => window.scrollTo(0, 0))
  await popup.screenshot({ path: 'output/playwright/extension-session.png' })
  await click('#session-end')
  await has('#session-summary', 'Add temporary blocks')
  await has('#trace', 'has no Aegis browser block')
  assert.equal((await state()).receipt.digest, JSON.parse(receipt).digest)
  assert.ok(await popup.isEnabled('#policy-file'))
  assert.ok(await popup.isVisible('#pause'))
  assert.equal((await state()).alarm, undefined)
  await checkNavigation('www.session.test', false)

  // Move only this disposable profile's timer into the past and deliver an
  // actual Chrome alarm. The worker must remove the temporary rules itself.
  await popup.selectOption('#session-policy', '')
  await popup.fill('#session-sites', 'session.test')
  await click('#session-start')
  await has('#session-summary', 'Extra sites')
  await checkNavigation('session.test', true)
  await popup.evaluate(async () => {
    const { focusSession } = await chrome.storage.local.get('focusSession')
    const endsAt = Date.now() - 1000
    await chrome.storage.local.set({ focusSession: { ...focusSession, startedAt: endsAt - 25 * 60000, endsAt } })
    await chrome.alarms.create('aegis-focus-session', { when: Date.now() + 100 })
  })
  await has('#session-summary', 'Add temporary blocks')
  await checkNavigation('session.test', false)
  assert.equal((await state()).focusSession, null)
  assert.equal((await state()).receipt.digest, JSON.parse(receipt).digest)
  // A pass must leave siblings, children, aliases and the parent blocked.
  // Use a custom parent block so all navigations go to our local fixture.
  await click('details:has(#block-input) summary')
  await popup.fill('#block-input', 'access.test')
  await click('#block-form button')
  await has('#block-list', 'access.test')
  await has('#status', 'Browser protection active')
  await checkNavigation('www.access.test', true)
  const access = () => popup.evaluate(async () => {
    const { accessPass } = await chrome.storage.session.get('accessPass')
    const { receipt, allowDomains, blockDomains } = await chrome.storage.local.get(null)
    const dynamic = await chrome.declarativeNetRequest.getDynamicRules()
    const rules = await chrome.declarativeNetRequest.getSessionRules()
    const alarm = await chrome.alarms.get('aegis-access-pass')
    return { accessPass, receipt, allowDomains, blockDomains, dynamic, rules, alarm: alarm?.scheduledTime }
  })
  const before = await access()
  await click('#pass-jump')
  await popup.fill('#site', 'www.access.test')
  await has('#pass-scope', 'Only www.access.test')
  await has('#pass-scope', 'parent access.test stays blocked')
  await popup.locator('#pass-editor input[value="15"]').check()
  await popup.locator('.review').evaluate(node => node.scrollIntoView())
  await popup.screenshot({ path: 'output/playwright/extension-pass-review.png' })
  await popup.fill('#site', 'https://www.ACCESS.test/private?token=discard')
  await click('#pass-start')
  await has('#profile', '+ pass')
  await has('#pass-timer', ':')
  await has('#trace', 'temporary HTTP and HTTPS pass')
  const granted = await access()
  assert.equal(granted.accessPass.host, 'www.access.test')
  assert.equal(granted.accessPass.endsAt - granted.accessPass.startedAt, 15 * 60000)
  assert.equal(granted.alarm, granted.accessPass.endsAt)
  assert.equal(granted.receipt.kind, 'pass')
  assert.notEqual(granted.receipt.digest, before.receipt.digest)
  assert.deepEqual(granted.allowDomains, before.allowDomains)
  assert.deepEqual(granted.blockDomains, before.blockDomains)
  assert.deepEqual(granted.dynamic, before.dynamic)
  assert.equal(granted.rules.length, 1)
  assert.doesNotMatch(JSON.stringify(granted), /token=discard|private/)
  assert.doesNotMatch(await popup.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))), /www\.access\.test/)
  await checkNavigation('www.access.test', false)
  for (const host of ['access.test', 'other.access.test', 'child.www.access.test', 'www2.access.test']) {
    await checkNavigation(host, true)
  }
  await popup.reload()
  await has('#pass-timer', ':')
  assert.ok(await popup.isHidden('#pause'))
  assert.ok(await popup.isHidden('#undo'))
  assert.ok(await popup.isDisabled('#policy-file'))
  assert.ok(await popup.isDisabled('#weekly-save'))
  assert.ok(await popup.isHidden('#session'))
  await popup.screenshot({ path: 'output/playwright/extension-pass.png' })
  await click('#pass-end')
  await has('#pass-feedback', 'Pass ended')
  assert.equal((await access()).receipt.digest, before.receipt.digest)
  assert.deepEqual((await access()).rules, [])
  assert.equal((await access()).alarm, undefined)
  await checkNavigation('www.access.test', true)
  await popup.fill('#site', 'www.access.test')
  await click('#pass-start')
  await has('#pass-timer', ':')
  await checkNavigation('www.access.test', false)
  // Unload all UI code. Advance only the stored pass clock, then fire
  // Chrome's alarm so no popup timer can perform the cleanup for us.
  const popupUrl = popup.url()
  await popup.goto('about:blank')
  await worker.evaluate(async () => {
    const { accessPass } = await chrome.storage.session.get('accessPass')
    const endsAt = Date.now() - 100
    await chrome.storage.session.set({ accessPass: { ...accessPass, startedAt: endsAt - accessPass.minutes * 60000, endsAt } })
    await chrome.storage.local.set({ passEndsAt: endsAt })
    await chrome.alarms.create('aegis-access-pass', { when: Date.now() + 100 })
  })
  const expired = await worker.evaluate(async baseline => {
    for (let i = 0; i < 100; i++) {
      const { receipt, passEndsAt } = await chrome.storage.local.get(null)
      const { accessPass } = await chrome.storage.session.get('accessPass')
      if (!accessPass && passEndsAt === null && receipt.digest === baseline &&
          !(await chrome.declarativeNetRequest.getSessionRules()).length) return true
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return false
  }, before.receipt.digest)
  assert.ok(expired, 'The background alarm did not restore the policy with the popup closed')
  await checkNavigation('www.access.test', true)
  await popup.goto(popupUrl)
  await has('#status', 'Browser protection active')
  await popup.fill('#site', 'www.access.test')
  assert.equal((await access()).accessPass, undefined)
  assert.equal((await access()).receipt.digest, before.receipt.digest)
  await click('#require-block')
  await has('#pass-warning', 'Must stay blocked')
  assert.ok(await popup.isHidden('#pass-start'))
  assert.deepEqual(errors, [])
  console.log('Passed exact-host access passes, early end, expiry and request scope.')
  console.log('Passed popup preflight, exception, import, proof, undo, recurring schedule, pause, session extension, request blocking, expiry and restoration')
} finally {
  fixture.close()
  await context.close()
}
